-- KARVEX Shop plans: 1 month, 1 year, 2 years, 3 years; each product sees and gets only its own plans.
begin;
select plan(20);

create temp table t as
select tests.create_user('plan-shop@test.local') as shop, tests.create_user('plan-suite@test.local') as suite,
       tests.create_user('plan-admin@karvex.test') as admin, tests.create_user('plan-counter@counter.karvex.in') as counter;
grant all on t to public;
alter table t add column s jsonb, add column g jsonb;
update t set s = tests.seed_business(shop, 'Plan Medical'), g = tests.seed_business(suite, 'Plan Traders');
update public.businesses set product = 'shop' where id = (select (s ->> 'business')::uuid from t);
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;
insert into public.platform_admins (user_id) select admin from t;

/* What customers see */
select tests.login_as(shop) from t;
select is((select array_agg(x.code order by x.months nulls first) from t,
             jsonb_to_recordset(public.subscription_status((t.s ->> 'business')::uuid) -> 'plans') as x(code text, months int)),
  array['trial', 'shop_1m', 'shop_1y', 'shop_2y', 'shop_3y'], 'a shop owner sees the trial and the four shop plans');
select is((select array_agg(x.price_inr order by x.months) from t,
             jsonb_to_recordset(public.subscription_status((t.s ->> 'business')::uuid) -> 'plans') as x(price_inr numeric, months int)
            where x.months is not null),
  array[299, 2999, 5499, 7499]::numeric[], 'at Rs 299, 2999, 5499 and 7499');
select is(public.subscription_status() ->> 'product', 'shop', 'without a business, the owner''s own product is used');
select tests.logout();

select tests.login_as(counter) from t;
select is((select jsonb_array_length(public.subscription_status((s ->> 'business')::uuid) -> 'plans') from t), 5,
  'a counter login of the shop sees the shop plans too');
select tests.logout();

select tests.login_as(suite) from t;
select is((select array_agg(x.code order by x.months nulls first) from jsonb_to_recordset(public.subscription_status() -> 'plans') as x(code text, months int)),
  array['trial', 'pro_2y', 'pro_3y'], 'a KARVEX owner still sees only the KARVEX plans');
select is((select array_agg(x.code order by x.months nulls first) from t,
             jsonb_to_recordset(public.subscription_status((t.s ->> 'business')::uuid) -> 'plans') as x(code text, months int)),
  array['trial', 'pro_2y', 'pro_3y'], 'naming a business they do not belong to changes nothing');
select throws_ok($$select public.admin_plans()$$, '42501', null, 'customers cannot list the admin plans');
select tests.logout();

/* Administration */
select tests.login_as(admin, 'aal2') from t;
select is(jsonb_array_length(public.admin_plans()), 6, 'the admin sees all six paid plans');

create temp table r (label text primary key, v jsonb);
grant all on r to public;
insert into r select 'm1', public.admin_activate_plan(shop, 'shop_1m', 299, 'UTR-M1', current_date, gen_random_uuid()) from t;
select is((select (v ->> 'starts_at')::timestamptz from r where label = 'm1'), now(), 'the monthly plan starts now');
select is((select (v ->> 'expires_at')::timestamptz from r where label = 'm1'), public.plan_end_months(now(), 1), 'and runs one calendar month');
insert into r select 'y1', public.admin_activate_plan(shop, 'shop_1y', 2999, 'UTR-Y1', current_date, gen_random_uuid()) from t;
select is((select (v ->> 'starts_at')::timestamptz from r where label = 'y1'), public.plan_end_months(now(), 1),
  'a renewal follows on from the month already paid');
select is((select (v ->> 'expires_at')::timestamptz from r where label = 'y1'), public.plan_end_months(public.plan_end_months(now(), 1), 12),
  'and adds twelve months');
select is((select public.admin_customer(shop) ->> 'plan' from t), 'shop_1y', 'the customer is on the 1-year shop plan');

select throws_ok(format($$select public.admin_activate_plan(%L, 'pro_2y', 4999, 'UTR-X1', current_date, gen_random_uuid())$$, (select shop from t)),
  null, 'This is a KARVEX plan. Choose one of this customer''s KARVEX Shop plans.', 'a shop customer cannot get a KARVEX plan');
select throws_ok(format($$select public.admin_activate_plan(%L, 'shop_3y', 7499, 'UTR-X2', current_date, gen_random_uuid())$$, (select suite from t)),
  null, 'This is a KARVEX Shop plan. Choose one of this customer''s KARVEX plans.', 'a KARVEX customer cannot get a shop plan');
select throws_ok(format($$select public.admin_activate_plan(%L, 'trial', 1, 'UTR-X3', current_date, gen_random_uuid())$$, (select shop from t)),
  null, 'Choose a plan', 'the trial cannot be sold');
select lives_ok($$select public.admin_set_price('shop_1m', 349)$$, 'the admin can change a shop price');
select tests.logout();

select tests.login_as(shop) from t;
select is((select x.price_inr from t, jsonb_to_recordset(public.subscription_status((t.s ->> 'business')::uuid) -> 'plans') as x(code text, price_inr numeric)
            where x.code = 'shop_1m'), 349::numeric, 'the shop owner sees the new price');
select is(public.subscription_status() ->> 'state', 'pro', 'and an active paid plan');
select tests.logout();

/* Calendar months */
select is(public.plan_end_months('2026-01-31 10:00+05:30', 1), '2026-02-28 10:00+05:30'::timestamptz, '31 Jan + 1 month ends on 28 Feb');

select * from finish();
rollback;
