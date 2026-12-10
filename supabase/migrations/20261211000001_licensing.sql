-- KARVEX — trial and paid licences, platform administration, per-account request limits
--
-- Licences belong to an account (auth user). A business can be changed only while one of its owners has
-- an active licence: a 72-hour free trial (once per verified account, started by the server when the first
-- business is created) or a paid Pro plan (2 or 3 calendar years, activated by a KARVEX administrator
-- after a manual UPI/bank payment). When no licence is active, every record stays readable, printable and
-- exportable, but nothing can be created, changed, cancelled or deleted.
--
-- Enforcement is in the database: a trigger on every business-record table checks the licence for any
-- write made by a signed-in user, whether through a save function or a direct API request. Licence,
-- payment and admin tables have no grants to customers at all; they are read and written only through
-- the functions below. Expiry is worked out from now() on every check, so no scheduled job is needed.

begin;

/* ------------------------------------------------------------------ */
/* 1. Tables                                                            */
/* ------------------------------------------------------------------ */

-- Who may use the admin functions. Added by hand in the SQL editor only (docs/DEPLOYMENT.md).
create table public.platform_admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  note     text not null default '' check (char_length(note) <= 200),
  added_at timestamptz not null default now()
);

-- Plans and their prices (INR, GST-inclusive as shown to customers). A null price is "not set yet":
-- the app then shows no price and no way to buy.
create table public.plans (
  code       text primary key check (code in ('trial', 'pro_2y', 'pro_3y')),
  name       text not null,
  years      smallint check (years in (2, 3)),
  price_inr  numeric(12, 2) check (price_inr is null or (price_inr > 0 and price_inr < 1e8)),
  updated_at timestamptz not null default now(),
  check ((code = 'trial') = (years is null))
);
insert into public.plans (code, name, years) values
  ('trial', 'Free Trial', null), ('pro_2y', 'Pro — 2 Years', 2), ('pro_3y', 'Pro — 3 Years', 3);

-- One row per account that has ever had a licence.
create table public.account_licenses (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  trial_started_at timestamptz,
  trial_ends_at    timestamptz,
  plan             text references public.plans (code),
  paid_started_at  timestamptz,
  paid_until       timestamptz,
  suspended_at     timestamptz,
  suspended_reason text not null default '' check (char_length(suspended_reason) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((trial_started_at is null) = (trial_ends_at is null)),
  check (trial_ends_at is null or trial_ends_at = trial_started_at + interval '72 hours'),
  check ((paid_until is null) = (plan is null) and (paid_until is null) = (paid_started_at is null)),
  check (plan is null or plan <> 'trial')
);
create trigger account_licenses_updated_at before update on public.account_licenses
  for each row execute function public.set_updated_at();

-- Email addresses that have had a trial, so closing an account and signing up again does not give another.
-- No foreign key: kept when the account is removed.
create table public.trial_grants (
  email_norm text primary key,
  user_id    uuid not null,
  granted_at timestamptz not null default now()
);

-- KARVEX's own sales: one row per manual payment that activated or renewed a plan. Kept apart from the
-- customers' business records, and kept even if the account is removed.
create table public.subscription_payments (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null,
  plan                text not null references public.plans (code) check (plan in ('pro_2y', 'pro_3y')),
  amount_inr          numeric(12, 2) not null check (amount_inr > 0 and amount_inr < 1e8),
  payment_reference   text not null check (char_length(payment_reference) between 3 and 100),
  payment_date        date not null,
  starts_at           timestamptz not null,
  expires_at          timestamptz not null check (expires_at > starts_at),
  previous_paid_until timestamptz,
  activated_at        timestamptz not null default now(),
  activated_by        uuid not null,
  request_key         uuid not null unique,
  note                text not null default '' check (char_length(note) <= 300)
);
-- One payment reference (UPI UTR, bank reference) can activate a plan only once.
create unique index subscription_payments_reference_unique on public.subscription_payments (lower(payment_reference));
create index subscription_payments_user_idx on public.subscription_payments (user_id, activated_at desc);

-- Every administrative action, append-only.
create table public.admin_actions (
  id          bigint generated always as identity primary key,
  admin_id    uuid not null,
  action      text not null check (action in ('activate', 'suspend', 'restore', 'set_price')),
  target_user uuid,
  details     jsonb not null default '{}'::jsonb,
  at          timestamptz not null default now()
);
create index admin_actions_at_idx on public.admin_actions (at desc);
create index admin_actions_target_idx on public.admin_actions (target_user, at desc);
create trigger admin_actions_no_update before update or delete on public.admin_actions
  for each row execute function public.audit_log_is_append_only();
create trigger admin_actions_no_truncate before truncate on public.admin_actions
  for each statement execute function public.audit_log_is_append_only();

-- Per-account request limits (fixed window). Limits are rows, so they can be tuned without a release.
create table public.rate_limits (
  bucket         text primary key,
  max_hits       integer not null check (max_hits > 0),
  window_seconds integer not null check (window_seconds > 0)
);
insert into public.rate_limits values
  ('write', 300, 300),       -- saves of bills, payments, expenses, stock and credit notes: 1 a second sustained
  ('admin', 120, 300),       -- any admin function
  ('activate', 30, 3600);    -- plan activations

create table public.rate_counters (
  user_id      uuid not null,
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null,
  primary key (user_id, bucket)
);

alter table public.platform_admins       enable row level security;
alter table public.plans                 enable row level security;
alter table public.account_licenses      enable row level security;
alter table public.trial_grants          enable row level security;
alter table public.subscription_payments enable row level security;
alter table public.admin_actions         enable row level security;
alter table public.rate_limits           enable row level security;
alter table public.rate_counters         enable row level security;
-- No policies and no grants: customers and admins reach these only through the functions below.
revoke all on public.platform_admins, public.plans, public.account_licenses, public.trial_grants,
  public.subscription_payments, public.admin_actions, public.rate_limits, public.rate_counters
  from anon, authenticated;
revoke all on sequence public.admin_actions_id_seq from anon, authenticated;

/* ------------------------------------------------------------------ */
/* 2. Licence state                                                     */
/* ------------------------------------------------------------------ */

-- 'suspended', 'pro', 'trial', 'expired' (had a licence, now over) or 'none' (never had one).
create or replace function public.license_state(l public.account_licenses) returns text
language sql stable set search_path = '' as $$
  select case
    when l.user_id is null then 'none'
    when l.suspended_at is not null then 'suspended'
    when l.paid_until > now() then 'pro'
    when l.trial_ends_at > now() then 'trial'
    when l.paid_until is not null or l.trial_ends_at is not null then 'expired'
    else 'none'
  end
$$;

-- The best state among the business's owners ('pro'/'trial' mean records may be changed).
create or replace function public.business_license_state(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s from (
       select public.license_state(l) as s
         from public.business_members m join public.account_licenses l on l.user_id = m.user_id
        where m.business_id = b and m.role = 'owner'
     ) x order by case s when 'pro' then 1 when 'trial' then 2 when 'suspended' then 3 when 'expired' then 4 else 5 end
     limit 1),
    'none')
$$;

-- Trigger on business-record tables: a signed-in user may write only while the business is licensed.
-- Requests without a user (migrations, the service role) are not checked. Checked once per business per
-- transaction (a save touches many rows).
create or replace function public.require_license() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  v_state    text;
begin
  if auth.uid() is not null and coalesce(current_setting('karvex.licensed', true), '') <> v_business::text then
    v_state := public.business_license_state(v_business);
    if v_state = 'suspended' then
      raise exception 'This KARVEX account is suspended, so records cannot be changed. Contact support.'
        using errcode = 'KX402';
    elsif v_state not in ('pro', 'trial') then
      raise exception 'Your KARVEX plan has ended. Renew it to create or change records. You can still view, print and export everything.'
        using errcode = 'KX402';
    end if;
    perform set_config('karvex.licensed', v_business::text, true);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger items_license           before insert or update or delete on public.items           for each row execute function public.require_license();
create trigger parties_license         before insert or update or delete on public.parties         for each row execute function public.require_license();
create trigger vouchers_license        before insert or update or delete on public.vouchers        for each row execute function public.require_license();
create trigger voucher_lines_license   before insert or update or delete on public.voucher_lines   for each row execute function public.require_license();
create trigger payments_license        before insert or update or delete on public.payments        for each row execute function public.require_license();
create trigger expenses_license        before insert or update or delete on public.expenses        for each row execute function public.require_license();
create trigger stock_movements_license before insert or update or delete on public.stock_movements for each row execute function public.require_license();

/* ------------------------------------------------------------------ */
/* 3. Request limits                                                    */
/* ------------------------------------------------------------------ */

create or replace function public.throttle(p_bucket text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_limit public.rate_limits;
  v_hits  integer;
begin
  if v_uid is null then return; end if;
  select * into v_limit from public.rate_limits where bucket = p_bucket;
  if not found then return; end if;
  insert into public.rate_counters as c (user_id, bucket, window_start, hits) values (v_uid, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update set
    hits = case when c.window_start <= now() - make_interval(secs => v_limit.window_seconds) then 1 else c.hits + 1 end,
    window_start = case when c.window_start <= now() - make_interval(secs => v_limit.window_seconds) then now() else c.window_start end
  returning hits into v_hits;
  if v_hits > v_limit.max_hits then
    raise exception 'Too many requests. Please wait a few minutes and try again.' using errcode = 'KX429';
  end if;
end $$;

-- Request keys now also count towards the per-account write limit (every save function starts here,
-- before it takes any other lock). Otherwise unchanged from 20261210000001.
create or replace function public._idem_begin(p_business uuid, p_key uuid, p_op text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_op     text;
  v_result jsonb;
begin
  if p_key is null then
    raise exception 'This request has no request key. Refresh the page and try again.' using errcode = '22023';
  end if;
  perform public.throttle('write');
  insert into public.idempotency_keys (business_id, key, op) values (p_business, p_key, p_op)
  on conflict do nothing;
  if found then
    if random() < 0.01 then
      delete from public.idempotency_keys where business_id = p_business and created_at < now() - interval '7 days';
    end if;
    return null;
  end if;
  select op, result into v_op, v_result from public.idempotency_keys where business_id = p_business and key = p_key;
  if v_op <> p_op or v_result is null then
    raise exception 'This request key was already used for something else. Refresh the page and try again.' using errcode = '22023';
  end if;
  return v_result;
end $$;

/* ------------------------------------------------------------------ */
/* 4. Trial: started by the server with the first business              */
/* ------------------------------------------------------------------ */

create or replace function public.create_business(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := auth.uid();
  v_name      text := btrim(coalesce(p_name, ''));
  v_email     text;
  v_confirmed timestamptz;
  v_id        uuid;
begin
  if v_uid is null then raise exception 'Please sign in first' using errcode = '42501'; end if;
  if not public.mfa_satisfied() then raise exception 'Complete two-step verification first' using errcode = '42501'; end if;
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
  insert into public.businesses (name, created_by) values (v_name, v_uid) returning id into v_id;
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

-- Accounts that already own a business when this migration runs get a 72-hour trial from now, so
-- nobody is locked out on release day. Activate paid plans for existing customers before it ends.
insert into public.account_licenses (user_id, trial_started_at, trial_ends_at)
select distinct m.user_id, now(), now() + interval '72 hours'
  from public.business_members m join auth.users u on u.id = m.user_id
 where m.role = 'owner'
on conflict do nothing;
insert into public.trial_grants (email_norm, user_id)
select coalesce(lower(btrim(u.email)), u.id::text), u.id
  from public.account_licenses l join auth.users u on u.id = l.user_id
on conflict do nothing;

/* ------------------------------------------------------------------ */
/* 5. What a customer sees                                              */
/* ------------------------------------------------------------------ */

-- The caller's own licence, the plans and prices, their own plan payments, and (for a business they
-- belong to) whether its records can be changed right now. Times come from the server.
create or replace function public.subscription_status(p_business uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  l     public.account_licenses;
begin
  if v_uid is null then return null; end if;
  select * into l from public.account_licenses where user_id = v_uid;
  return jsonb_build_object(
    'state', public.license_state(l),
    'plan', l.plan,
    'trial_started_at', l.trial_started_at,
    'trial_ends_at', l.trial_ends_at,
    'paid_started_at', l.paid_started_at,
    'paid_until', l.paid_until,
    'suspended', l.suspended_at is not null,
    'server_time', now(),
    'business_state', case when p_business is not null and public.is_member(p_business)
                           then public.business_license_state(p_business) end,
    'plans', (select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'years', years, 'price_inr', price_inr)
                               order by coalesce(years, 0)) from public.plans),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('plan', s.plan, 'amount_inr', s.amount_inr,
                            'payment_date', s.payment_date, 'starts_at', s.starts_at, 'expires_at', s.expires_at)
                            order by s.activated_at desc)
                          from public.subscription_payments s where s.user_id = v_uid), '[]'::jsonb)
  );
end $$;

/* ------------------------------------------------------------------ */
/* 6. Platform administration                                           */
/* ------------------------------------------------------------------ */

-- 'none' (not an admin), 'mfa_required' (admin, but this session has not passed two-step verification) or 'ok'.
create or replace function public.platform_admin_status() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.platform_admins where user_id = (select auth.uid())) then 'none'
    when coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then 'mfa_required'
    else 'ok'
  end
$$;

create or replace function public._require_admin() returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  case public.platform_admin_status()
    when 'ok' then null;
    when 'mfa_required' then
      raise exception 'Complete two-step verification to use the admin panel' using errcode = '42501';
    else
      raise exception 'You do not have permission to do this' using errcode = '42501';
  end case;
  perform public.throttle('admin');
  return auth.uid();
end $$;

create or replace function public._admin_customer_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', u.id, 'email', u.email, 'created_at', u.created_at, 'email_confirmed_at', u.email_confirmed_at,
    'state', public.license_state(l), 'plan', l.plan, 'trial_started_at', l.trial_started_at,
    'trial_ends_at', l.trial_ends_at, 'paid_started_at', l.paid_started_at, 'paid_until', l.paid_until,
    'suspended_at', l.suspended_at, 'suspended_reason', coalesce(l.suspended_reason, ''),
    'businesses', (select count(*) from public.business_members m where m.user_id = u.id and m.role = 'owner')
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
  select jsonb_build_object(
    'customers', (select count(*) from auth.users),
    'trial', count(*) filter (where s = 'trial'),
    'pro', count(*) filter (where s = 'pro'),
    'expired', count(*) filter (where s = 'expired'),
    'suspended', count(*) filter (where s = 'suspended'),
    'server_time', now()
  ) into v
  from (select public.license_state(l) as s from public.account_licenses l) x;
  return v;
end $$;

create or replace function public.admin_customers(p_search text default '', p_state text default 'all',
                                                  p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  with f as (
    select u.*, public.license_state(l) as state
      from auth.users u left join public.account_licenses l on l.user_id = u.id
     where (coalesce(btrim(p_search), '') = '' or u.email ilike public.like_pattern(btrim(p_search))
            or u.id::text = btrim(p_search))
  ), g as (
    select * from f where coalesce(p_state, 'all') = 'all' or state = p_state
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

-- One customer's account, licence, plan payments and admin history. Business names only: never their
-- invoices, ledgers or reports.
create or replace function public.admin_customer(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  select public._admin_customer_row(u.id) || jsonb_build_object(
    'last_sign_in_at', u.last_sign_in_at,
    'mfa_enabled', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
    'business_names', coalesce((select jsonb_agg(jsonb_build_object('name', b.name, 'created_at', b.created_at) order by b.created_at)
                                  from public.business_members m join public.businesses b on b.id = m.business_id
                                 where m.user_id = u.id and m.role = 'owner'), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(s) - 'user_id' order by s.activated_at desc)
                            from public.subscription_payments s where s.user_id = u.id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'action', a.action, 'details', a.details,
                                                             'admin_email', ae.email) order by a.at desc)
                           from public.admin_actions a left join auth.users ae on ae.id = a.admin_id
                          where a.target_user = u.id), '[]'::jsonb)
  ) into v
  from auth.users u where u.id = p_user;
  if v is null then raise exception 'Customer not found'; end if;
  return v;
end $$;

-- Pro plan end date: whole calendar years in Indian time. A plan that starts on 29 February ends on
-- 28 February (the date does not exist in the end year); a time of day is kept.
create or replace function public.plan_end(p_start timestamptz, p_years integer) returns timestamptz
language sql immutable set search_path = '' as $$
  select ((p_start at time zone 'Asia/Kolkata') + make_interval(years => p_years)) at time zone 'Asia/Kolkata'
$$;

-- Records a manual payment and activates or renews a Pro plan, in one transaction.
--  * Renewal before expiry: the new period follows on from the current paid expiry.
--  * After expiry, or upgrading during the trial: the period starts now (unused trial time is not added).
--  * The same request key returns the first result without extending again; a payment reference can be
--    used only once.
-- Suspension is separate: activating does not lift a suspension.
create or replace function public.admin_activate_plan(p_user uuid, p_plan text, p_amount numeric, p_reference text,
                                                      p_payment_date date, p_key uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public._require_admin();
  v_years integer;
  v_lic   public.account_licenses;
  v_prev  public.subscription_payments;
  v_start timestamptz;
  v_end   timestamptz;
  v_ref   text := btrim(coalesce(p_reference, ''));
  v_note  text := btrim(coalesce(p_note, ''));
  v_id    uuid;
begin
  perform public.throttle('activate');
  if p_key is null then raise exception 'This request has no request key. Refresh the page and try again.' using errcode = '22023'; end if;
  select years into v_years from public.plans where code = p_plan and years is not null;
  if v_years is null then raise exception 'Choose the 2-year or 3-year plan'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount >= 1e8 then
    raise exception 'Enter the amount received';
  end if;
  if char_length(v_ref) < 3 or char_length(v_ref) > 100 then raise exception 'Enter the payment reference (UTR or bank reference)'; end if;
  if p_payment_date is null or p_payment_date > (now() at time zone 'Asia/Kolkata')::date
     or p_payment_date < (now() at time zone 'Asia/Kolkata')::date - 366 then
    raise exception 'Enter the date the payment was received';
  end if;
  if char_length(v_note) > 300 then raise exception 'Note is too long'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Customer not found'; end if;

  -- One activation at a time per customer; a repeated request waits here, then finds its own result.
  insert into public.account_licenses (user_id) values (p_user) on conflict do nothing;
  select * into v_lic from public.account_licenses where user_id = p_user for update;

  select * into v_prev from public.subscription_payments where request_key = p_key;
  if found then
    if v_prev.user_id <> p_user then raise exception 'This request key was already used for another customer' using errcode = '22023'; end if;
    return jsonb_build_object('id', v_prev.id, 'starts_at', v_prev.starts_at, 'expires_at', v_prev.expires_at, 'replayed', true);
  end if;
  if exists (select 1 from public.subscription_payments where lower(payment_reference) = lower(v_ref)) then
    raise exception 'Payment reference % is already recorded', v_ref using errcode = '23505';
  end if;

  v_start := case when v_lic.paid_until > now() then v_lic.paid_until else now() end;
  v_end := public.plan_end(v_start, v_years);

  insert into public.subscription_payments (user_id, plan, amount_inr, payment_reference, payment_date, starts_at,
                                            expires_at, previous_paid_until, activated_by, request_key, note)
  values (p_user, p_plan, p_amount, v_ref, p_payment_date, v_start, v_end, v_lic.paid_until, v_admin, p_key, v_note)
  returning id into v_id;

  update public.account_licenses
     set plan = p_plan, paid_until = v_end,
         paid_started_at = case when v_lic.paid_until > now() then v_lic.paid_started_at else v_start end
   where user_id = p_user;

  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, 'activate', p_user, jsonb_build_object('payment_id', v_id, 'plan', p_plan, 'amount_inr', p_amount,
          'payment_reference', v_ref, 'payment_date', p_payment_date, 'starts_at', v_start, 'expires_at', v_end,
          'previous_paid_until', v_lic.paid_until, 'note', v_note));
  return jsonb_build_object('id', v_id, 'starts_at', v_start, 'expires_at', v_end, 'replayed', false);
end $$;

create or replace function public.admin_set_suspended(p_user uuid, p_suspend boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin  uuid := public._require_admin();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_lic    public.account_licenses;
begin
  if v_reason = '' then raise exception 'Enter a reason'; end if;
  if char_length(v_reason) > 300 then raise exception 'Reason is too long (300 characters at most)'; end if;
  if p_user = v_admin then raise exception 'You cannot suspend your own account'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'Customer not found'; end if;
  insert into public.account_licenses (user_id) values (p_user) on conflict do nothing;
  select * into v_lic from public.account_licenses where user_id = p_user for update;
  if p_suspend = (v_lic.suspended_at is not null) then return; end if; -- already so: a retry changes nothing
  update public.account_licenses
     set suspended_at = case when p_suspend then now() end, suspended_reason = case when p_suspend then v_reason else '' end
   where user_id = p_user;
  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, case when p_suspend then 'suspend' else 'restore' end, p_user, jsonb_build_object('reason', v_reason));
end $$;

create or replace function public.admin_set_price(p_plan text, p_price numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public._require_admin();
  v_old   numeric;
begin
  select price_inr into v_old from public.plans where code = p_plan and years is not null for update;
  if not found then raise exception 'Choose the 2-year or 3-year plan'; end if;
  if p_price is not null and (p_price <= 0 or p_price <> round(p_price, 2) or p_price >= 1e8) then
    raise exception 'Enter a valid price, or leave it empty to hide it';
  end if;
  update public.plans set price_inr = p_price, updated_at = now() where code = p_plan;
  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, 'set_price', null, jsonb_build_object('plan', p_plan, 'old_price_inr', v_old, 'price_inr', p_price));
end $$;

create or replace function public.admin_action_log(p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'rows', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'action', a.action, 'details', a.details,
                                                  'admin_email', ae.email, 'customer_email', ce.email, 'target_user', a.target_user)
                               order by a.at desc, a.id desc), '[]'::jsonb),
    'count', (select count(*) from public.admin_actions)
  ) into v
  from (select * from public.admin_actions order by at desc, id desc
         limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)) a
  left join auth.users ae on ae.id = a.admin_id
  left join auth.users ce on ce.id = a.target_user;
  return v;
end $$;

/* ------------------------------------------------------------------ */
/* 7. Grants                                                            */
/* ------------------------------------------------------------------ */

revoke execute on function public.license_state(public.account_licenses), public.business_license_state(uuid),
  public.require_license(), public.throttle(text), public._require_admin(), public._admin_customer_row(uuid),
  public.plan_end(timestamptz, integer), public.subscription_status(uuid), public.platform_admin_status(),
  public.admin_overview(), public.admin_customers(text, text, integer, integer), public.admin_customer(uuid),
  public.admin_activate_plan(uuid, text, numeric, text, date, uuid, text), public.admin_set_suspended(uuid, boolean, text),
  public.admin_set_price(text, numeric), public.admin_action_log(integer, integer)
from public, anon, authenticated;

grant execute on function public.plan_end(timestamptz, integer), public.subscription_status(uuid), public.platform_admin_status(),
  public.admin_overview(), public.admin_customers(text, text, integer, integer), public.admin_customer(uuid),
  public.admin_activate_plan(uuid, text, numeric, text, date, uuid, text), public.admin_set_suspended(uuid, boolean, text),
  public.admin_set_price(text, numeric), public.admin_action_log(integer, integer)
to authenticated;

commit;
