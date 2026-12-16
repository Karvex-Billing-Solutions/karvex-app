-- Counter logins (KARVEX Shop): a billing-only member added by the owner.
-- Enforced here, not only in the app. A counter member:
--   * reads the business details and its SALE bills, nothing else (no items table, bill lines with costs,
--     purchase bills, payments, expenses, stock movements, parties, credit notes or audit log);
--   * sees items only through counter_items(): name, unit, sale price and stock, never the purchase price;
--   * prints a bill through counter_get_bill(), which leaves out line costs;
--   * can only create NEW sales bills, at the shop's own prices with no discount (save_voucher);
--   * cannot edit or delete bills, or change items, parties, payments or expenses.
-- Counter accounts are created by the owner through the counter-logins Edge Function (service role,
-- never in the browser) and are not listed as customers in the admin panel.

-- 1. The role.
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.business_members'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%role%';
  if c is null then raise exception 'business_members role check not found'; end if;
  execute format('alter table public.business_members drop constraint %I', c);
end $$;
alter table public.business_members add constraint business_members_role_check
  check (role in ('owner', 'staff', 'accountant', 'counter'));

-- 2. Membership helpers. my_business_ids() feeds every read policy, so leaving counter members out of it
--    hides all business data from them; the narrow counter policies below add back what they need.
create or replace function public.my_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and m.role <> 'counter' and public.mfa_satisfied()
$$;

create or replace function public.my_counter_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and m.role = 'counter' and public.mfa_satisfied()
$$;

create or replace function public.is_counter(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members m
                  where m.business_id = b and m.user_id = (select auth.uid()) and m.role = 'counter')
     and public.mfa_satisfied()
$$;

revoke execute on function public.my_counter_business_ids(), public.is_counter(uuid) from public, anon;
grant execute on function public.my_counter_business_ids(), public.is_counter(uuid) to authenticated;

-- 3. What a counter member may read directly.
create policy businesses_select_counter on public.businesses for select to authenticated
  using (id in (select public.my_counter_business_ids()));
create policy members_select_self on public.business_members for select to authenticated
  using (user_id = (select auth.uid()));
create policy vouchers_select_counter on public.vouchers for select to authenticated
  using (kind = 'Sale' and business_id in (select public.my_counter_business_ids()));

-- 4. Items for the billing screen, without purchase prices.
create or replace function public.counter_items(p_business uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'unit', i.unit, 'sale_price', i.sale_price,
                                               'stock', i.stock) order by lower(i.name), i.id), '[]'::jsonb)
    from public.items i
   where i.business_id = p_business and public.is_member(p_business)
$$;

-- 5. A sales bill for printing, without line costs.
create or replace function public.counter_get_bill(p_business uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not public.is_member(p_business) then raise exception 'Bill not found' using errcode = '42501'; end if;
  v := public.get_bill(p_business, p_id);  -- runs as the function owner, so it reads past the counter's limits
  if v is null or v ->> 'kind' <> 'Sale' then return null; end if;
  return v || jsonb_build_object('lines', coalesce((select jsonb_agg(l - 'cost') from jsonb_array_elements(v -> 'lines') l), '[]'::jsonb));
end $$;

revoke execute on function public.counter_items(uuid), public.counter_get_bill(uuid, uuid) from public, anon;
grant execute on function public.counter_items(uuid), public.counter_get_bill(uuid, uuid) to authenticated;

-- 6. Saving bills: counter members may create new sales only, at the item's sale price and without discount.
do $$
declare
  d text;
  guard text := E'  if not public.can_write(p_business) then\n    raise exception ''You do not have permission to change this business'' using errcode = ''42501'';\n  end if;';
begin
  d := pg_get_functiondef('public.save_voucher(uuid, uuid, jsonb)'::regprocedure);
  if position(guard in d) = 0 then raise exception 'save_voucher permission check not found'; end if;
  d := replace(d, guard, E'  if not public.can_write(p_business) then\n'
    || E'    if not (public.is_counter(p_business) and p ->> ''kind'' = ''Sale'' and p_id is null) then\n'
    || E'      raise exception ''You do not have permission to change this business'' using errcode = ''42501'';\n'
    || E'    end if;\n'
    || E'    -- Counter: the shop''s own prices, no discounts.\n'
    || E'    for v_line in select x from jsonb_array_elements(coalesce(p -> ''lines'', ''[]''::jsonb)) x loop\n'
    || E'      select * into v_item from public.items i\n'
    || E'       where i.business_id = p_business and i.id = nullif(v_line ->> ''item_id'', '''')::uuid;\n'
    || E'      if not found then raise exception ''This item is no longer available''; end if;\n'
    || E'      if coalesce(public._num(v_line ->> ''discount'', ''Discount''), 0) <> 0 then\n'
    || E'        raise exception ''The counter cannot give discounts. Ask the owner.'' using errcode = ''42501'';\n'
    || E'      end if;\n'
    || E'      if public._num(v_line ->> ''price'', ''Price'') is distinct from v_item.sale_price then\n'
    || E'        raise exception ''% must be billed at the shop price (%)'', v_item.name, v_item.sale_price using errcode = ''42501'';\n'
    || E'      end if;\n'
    || E'    end loop;\n'
    || E'  end if;');
  execute d;
end $$;

-- 7. The owner's list of counter logins (for Settings). Usernames are the part of the internal
--    sign-in address before "@".
create or replace function public.list_counter_logins(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.member_role(p_business) is distinct from 'owner' then
    raise exception 'Only the owner can manage counter logins' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'username', split_part(u.email, '@', 1),
                                        'created_at', m.created_at, 'last_sign_in_at', u.last_sign_in_at)
                     order by m.created_at)
      from public.business_members m join auth.users u on u.id = m.user_id
     where m.business_id = p_business and m.role = 'counter'), '[]'::jsonb);
end $$;
revoke execute on function public.list_counter_logins(uuid) from public, anon;
grant execute on function public.list_counter_logins(uuid) to authenticated;

-- 8. Counter accounts are staff of a customer, not customers: keep them out of the admin panel.
create or replace function public._is_counter_account(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members m where m.user_id = p_user and m.role = 'counter')
      or coalesce((select u.raw_app_meta_data ->> 'kind' from auth.users u where u.id = p_user), '') = 'counter'
$$;
revoke execute on function public._is_counter_account(uuid) from public, anon, authenticated;

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  with a as (
    select public._account_product(u.id) as product, public.license_state(l) as s
      from auth.users u left join public.account_licenses l on l.user_id = u.id
     where not public._is_counter_account(u.id)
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

create or replace function public.admin_customers(p_search text default '', p_state text default 'all',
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
     where not public._is_counter_account(u.id)
       and (coalesce(btrim(p_search), '') = '' or u.email ilike public.like_pattern(btrim(p_search))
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
