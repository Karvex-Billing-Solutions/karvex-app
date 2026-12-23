-- KARVEX Shop gets its own plans: 1 month, 1 year, 2 years and 3 years, priced in the database.
--   * plans gain `months` (how long a plan runs) and `product` (which website sells it). The trial is shared.
--   * subscription_status shows a customer only their own product's plans (plus the trial).
--   * admin_activate_plan works in months, and refuses a plan of the other product.
--   * admin_set_price accepts any paid plan; admin_plans lists every paid plan for the admin panel.
-- KARVEX's own plans (pro_2y, pro_3y) and every existing licence and payment are unchanged.

begin;

/* 1. Plans: length in months, and the product that sells them ----------------------------------- */

do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.plans'::regclass and contype = 'c' loop
    execute format('alter table public.plans drop constraint %I', c);
  end loop;
  select conname into c from pg_constraint
   where conrelid = 'public.subscription_payments'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%pro_2y%';
  if c is null then raise exception 'subscription_payments plan check not found'; end if;
  execute format('alter table public.subscription_payments drop constraint %I', c);
end $$;

alter table public.plans
  add column months  smallint,
  add column product text not null default 'suite';
update public.plans set months = years * 12 where years is not null;

alter table public.plans
  add constraint plans_code_check    check (code ~ '^[a-z0-9_]{2,30}$'),
  add constraint plans_years_check   check (years is null or years between 1 and 3),
  add constraint plans_months_check  check ((code = 'trial') = (months is null) and (months is null or months between 1 and 36)),
  add constraint plans_product_check check (product in ('suite', 'shop')),
  add constraint plans_price_check   check (price_inr is null or (price_inr > 0 and price_inr < 1e8));
alter table public.subscription_payments add constraint subscription_payments_plan_check check (plan <> 'trial');

insert into public.plans (code, name, years, months, product, price_inr) values
  ('shop_1m', 'Shop — 1 Month', null, 1, 'shop', 299),
  ('shop_1y', 'Shop — 1 Year', 1, 12, 'shop', 2999),
  ('shop_2y', 'Shop — 2 Years', 2, 24, 'shop', 5499),
  ('shop_3y', 'Shop — 3 Years', 3, 36, 'shop', 7499);

-- Plan end date: whole calendar months in Indian time. A plan that starts on the 31st ends on the last
-- day of a shorter month; a time of day is kept.
create or replace function public.plan_end_months(p_start timestamptz, p_months integer) returns timestamptz
language sql immutable set search_path = '' as $$
  select ((p_start at time zone 'Asia/Kolkata') + make_interval(months => p_months)) at time zone 'Asia/Kolkata'
$$;

/* 2. What a customer sees: only their own product's plans ----------------------------------------- */

create or replace function public.subscription_status(p_business uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  l         public.account_licenses;
  v_product text;
begin
  if v_uid is null then return null; end if;
  select * into l from public.account_licenses where user_id = v_uid;
  v_product := coalesce(
    (select b.product from public.businesses b where p_business is not null and b.id = p_business and public.is_member(p_business)),
    public._account_product(v_uid));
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
    'product', v_product,
    'plans', (select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'years', years, 'months', months,
                                                  'price_inr', price_inr)
                               order by coalesce(months, 0))
                from public.plans where code = 'trial' or product = v_product),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('plan', s.plan, 'amount_inr', s.amount_inr,
                            'payment_date', s.payment_date, 'starts_at', s.starts_at, 'expires_at', s.expires_at)
                            order by s.activated_at desc)
                          from public.subscription_payments s where s.user_id = v_uid), '[]'::jsonb)
  );
end $$;

/* 3. Administration --------------------------------------------------------------------------------- */

-- Every paid plan of both products, for the admin panel's price and activation forms.
create or replace function public.admin_plans() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name, 'months', months, 'product', product,
                                                       'price_inr', price_inr) order by product, months)
                     from public.plans where months is not null), '[]'::jsonb);
end $$;

-- As in 20261211000001, but the period is counted in months, and the plan must belong to the customer's
-- product (a KARVEX Shop customer gets a Shop plan).
create or replace function public.admin_activate_plan(p_user uuid, p_plan text, p_amount numeric, p_reference text,
                                                      p_payment_date date, p_key uuid, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin   uuid := public._require_admin();
  v_months  integer;
  v_product text;
  v_lic     public.account_licenses;
  v_prev    public.subscription_payments;
  v_start   timestamptz;
  v_end     timestamptz;
  v_ref     text := btrim(coalesce(p_reference, ''));
  v_note    text := btrim(coalesce(p_note, ''));
  v_id      uuid;
begin
  perform public.throttle('activate');
  if p_key is null then raise exception 'This request has no request key. Refresh the page and try again.' using errcode = '22023'; end if;
  select months, product into v_months, v_product from public.plans where code = p_plan and months is not null;
  if v_months is null then raise exception 'Choose a plan'; end if;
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
  if v_product <> public._account_product(p_user) then
    raise exception 'This is a % plan. Choose one of this customer''s % plans.',
      case v_product when 'shop' then 'KARVEX Shop' else 'KARVEX' end,
      case v_product when 'shop' then 'KARVEX' else 'KARVEX Shop' end;
  end if;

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
  v_end := public.plan_end_months(v_start, v_months);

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

create or replace function public.admin_set_price(p_plan text, p_price numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public._require_admin();
  v_old   numeric;
begin
  select price_inr into v_old from public.plans where code = p_plan and months is not null for update;
  if not found then raise exception 'Choose a plan'; end if;
  if p_price is not null and (p_price <= 0 or p_price <> round(p_price, 2) or p_price >= 1e8) then
    raise exception 'Enter a valid price, or leave it empty to hide it';
  end if;
  update public.plans set price_inr = p_price, updated_at = now() where code = p_plan;
  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, 'set_price', null, jsonb_build_object('plan', p_plan, 'old_price_inr', v_old, 'price_inr', p_price));
end $$;

/* 4. Grants ----------------------------------------------------------------------------------------- */

revoke execute on function public.plan_end_months(timestamptz, integer), public.admin_plans() from public, anon, authenticated;
grant execute on function public.plan_end_months(timestamptz, integer), public.admin_plans() to authenticated;

commit;
