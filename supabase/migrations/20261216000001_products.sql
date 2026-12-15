-- KARVEX: two products on one database.
--   suite: KARVEX, the full billing app (sales, purchases, ledgers, GST reports).
--   shop:  KARVEX Shop, for small shops (simple billing, items, expenses, reports).
-- Every business belongs to one product, chosen by the website it was created on. Owners cannot change
-- it; the platform admin can. Each website shows only its own product's businesses. The admin panel
-- lists customers by product. Nothing existing changes: current businesses are all 'suite'.

begin;

/* 1. Product on each business ------------------------------------------------------------------ */

alter table public.businesses add column product text not null default 'suite'
  check (product in ('suite', 'shop'));

-- Owners may edit their business details, but not move it to another product. Admin functions run as
-- the database owner (security definer), so they pass this check.
create or replace function public.businesses_guard_product() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.product is distinct from old.product and current_user in ('authenticated', 'anon') then
    raise exception 'Only KARVEX support can move a business to another product' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.businesses_guard_product() from public;

create trigger businesses_guard_product before update of product on public.businesses
  for each row execute function public.businesses_guard_product();

/* 2. Creating a business on a product's website ------------------------------------------------ */

drop function public.create_business(text);

create function public.create_business(p_name text, p_product text default 'suite') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_name      text := btrim(coalesce(p_name, ''));
  v_product   text := coalesce(nullif(btrim(p_product), ''), 'suite');
  v_email     text;
  v_confirmed timestamptz;
  v_id        uuid;
begin
  if v_uid is null then raise exception 'Please sign in first' using errcode = '42501'; end if;
  if not public.mfa_satisfied() then raise exception 'Complete two-step verification first' using errcode = '42501'; end if;
  if v_product not in ('suite', 'shop') then raise exception 'Unknown KARVEX product'; end if;
  select lower(btrim(u.email)), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if v_confirmed is null then
    raise exception 'Confirm your email address first, using the link we sent you' using errcode = '42501';
  end if;
  if v_name = '' then raise exception 'Business name is required'; end if;
  if char_length(v_name) > 200 then raise exception 'Business name is too long'; end if;
  perform pg_advisory_xact_lock(hashtext('create_business:' || v_uid::text));
  if (select count(*) from public.business_members where user_id = v_uid and role = 'owner') >= 5 then
    raise exception 'You can own at most 5 businesses. Contact support to raise this limit.';
  end if;
  insert into public.businesses (name, created_by, product) values (v_name, v_uid, v_product) returning id into v_id;
  insert into public.business_members (business_id, user_id, role) values (v_id, v_uid, 'owner');

  -- First verified onboarding: one 72-hour trial per account and per email address, timed by the server.
  insert into public.account_licenses (user_id) values (v_uid) on conflict do nothing;
  if exists (select 1 from public.account_licenses where user_id = v_uid and trial_started_at is null and paid_until is null) then
    insert into public.trial_grants (email_norm, user_id) values (coalesce(v_email, v_uid::text), v_uid) on conflict do nothing;
    if found then
      update public.account_licenses set trial_started_at = now(), trial_ends_at = now() + interval '72 hours'
       where user_id = v_uid and trial_started_at is null;
    end if;
  end if;
  return v_id;
end $$;

revoke execute on function public.create_business(text, text) from public, anon;
grant execute on function public.create_business(text, text) to authenticated;

/* 3. Admin: customers by product ----------------------------------------------------------------- */

-- A customer's product: the product of a business they own (shop wins if they own both), otherwise the
-- website they signed up on (recorded at sign-up), otherwise suite.
create or replace function public._account_product(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select b.product from public.business_members m join public.businesses b on b.id = m.business_id
      where m.user_id = p_user and m.role = 'owner'
      order by (b.product = 'shop') desc limit 1),
    (select 'shop' from auth.users u where u.id = p_user and u.raw_user_meta_data ->> 'product' = 'shop'),
    'suite')
$$;

create or replace function public._admin_customer_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', u.id, 'email', u.email, 'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at,
    'state', public.license_state(l), 'plan', l.plan, 'trial_started_at', l.trial_started_at,
    'trial_ends_at', l.trial_ends_at, 'paid_started_at', l.paid_started_at, 'paid_until', l.paid_until,
    'suspended_at', l.suspended_at, 'suspended_reason', coalesce(l.suspended_reason, ''),
    'businesses', (select count(*) from public.business_members m where m.user_id = u.id and m.role = 'owner'),
    'product', public._account_product(u.id)
  )
  from auth.users u left join public.account_licenses l on l.user_id = u.id
  where u.id = p_user
$$;

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  with a as (
    select public._account_product(u.id) as product, public.license_state(l) as s
      from auth.users u left join public.account_licenses l on l.user_id = u.id
  ), p as (
    select product, jsonb_build_object(
      'customers', count(*), 'trial', count(*) filter (where s = 'trial'), 'pro', count(*) filter (where s = 'pro'),
      'expired', count(*) filter (where s = 'expired'), 'suspended', count(*) filter (where s = 'suspended')) as n
      from a group by product
  )
  select jsonb_build_object(
    'customers', (select count(*) from a),
    'trial', (select count(*) from a where s = 'trial'),
    'pro', (select count(*) from a where s = 'pro'),
    'expired', (select count(*) from a where s = 'expired'),
    'suspended', (select count(*) from a where s = 'suspended'),
    'by_product', coalesce((select jsonb_object_agg(product, n) from p), '{}'::jsonb),
    'server_time', now()
  ) into v;
  return v;
end $$;

drop function public.admin_customers(text, text, integer, integer);

create function public.admin_customers(p_search text default '', p_state text default 'all',
                                       p_limit integer default 50, p_offset integer default 0,
                                       p_product text default 'all') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  with f as (
    select u.*, public.license_state(l) as state, public._account_product(u.id) as product
      from auth.users u left join public.account_licenses l on l.user_id = u.id
     where (coalesce(btrim(p_search), '') = '' or u.email ilike public.like_pattern(btrim(p_search))
            or u.id::text = btrim(p_search))
  ), g as (
    select * from f
     where (coalesce(p_state, 'all') = 'all' or state = p_state)
       and (coalesce(p_product, 'all') = 'all' or product = p_product)
  ), page as (
    select * from g order by created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(public._admin_customer_row(p.id) order by p.created_at desc, p.id)
                        from page p), '[]'::jsonb),
    'count', (select count(*) from g)
  ) into v;
  return v;
end $$;

-- Move a customer (all businesses they own) to the other product, e.g. after signing up on the wrong site.
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.admin_actions'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%action%';
  if c is null then raise exception 'admin_actions action check not found'; end if;
  execute format('alter table public.admin_actions drop constraint %I', c);
end $$;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('activate', 'suspend', 'restore', 'set_price', 'set_product'));

create or replace function public.admin_set_product(p_user uuid, p_product text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public._require_admin();
  v_old   text;
begin
  if p_product not in ('suite', 'shop') then raise exception 'Choose KARVEX or KARVEX Shop'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Customer not found'; end if;
  v_old := public._account_product(p_user);
  if v_old = p_product then return; end if; -- already so: a retry changes nothing
  update public.businesses b set product = p_product
   where exists (select 1 from public.business_members m where m.business_id = b.id and m.user_id = p_user and m.role = 'owner');
  -- An account without a business yet: remember the choice for when it creates one.
  update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('product', p_product)
   where id = p_user;
  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, 'set_product', p_user, jsonb_build_object('from', v_old, 'to', p_product));
end $$;

revoke execute on function public._account_product(uuid), public.admin_overview(),
  public.admin_customers(text, text, integer, integer, text), public.admin_set_product(uuid, text)
from public, anon, authenticated;
grant execute on function public.admin_overview(), public.admin_customers(text, text, integer, integer, text),
  public.admin_set_product(uuid, text)
to authenticated;

commit;
