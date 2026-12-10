-- Trial, paid plans, expiry enforcement, platform administration and request limits.
begin;
select plan(81);

create temp table t (k text primary key, id uuid);
grant all on t to public;
create temp table r (label text primary key, v jsonb);
grant all on r to public;

insert into t values ('owner', tests.create_user('owner@lic.test')), ('staff', tests.create_user('staff@lic.test')),
  ('other', tests.create_user('other@lic.test')), ('admin', tests.create_user('admin@karvex.test')),
  ('trialer', tests.create_user('trialer@lic.test'));
insert into r select 'seed', tests.seed_business((select id from t where k = 'owner'), 'Licence Traders');
insert into t select 'biz', (v ->> 'business')::uuid from r where label = 'seed';
insert into t select 'item', (v ->> 'item')::uuid from r where label = 'seed';
insert into t select 'customer', (v ->> 'customer')::uuid from r where label = 'seed';
insert into public.business_members (business_id, user_id, role)
select (select id from t where k = 'biz'), (select id from t where k = 'staff'), 'staff';
insert into r select 'other_seed', tests.seed_business((select id from t where k = 'other'), 'Other Co');
insert into t select 'other_biz', (v ->> 'business')::uuid from r where label = 'other_seed';
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where k = p $$;
grant execute on function pg_temp.id(text) to public;

/* ---------- trial ---------- */
select is((select trial_ends_at - trial_started_at from public.account_licenses where user_id = pg_temp.id('owner')),
  interval '72 hours', 'a new verified account gets a 72-hour trial when it creates its first business');
select is((select trial_started_at from public.account_licenses where user_id = pg_temp.id('owner')), now(),
  'the trial starts at the server''s time');
select tests.login_as(pg_temp.id('owner'));
select is((public.subscription_status() ->> 'state'), 'trial', 'the customer sees an active trial');
select is((public.subscription_status(pg_temp.id('biz')) ->> 'business_state'), 'trial', 'and that the business can be changed');
select tests.logout();

-- Move the trial back 10 hours, then create a second business: the trial must not restart.
update public.account_licenses set trial_started_at = now() - interval '10 hours', trial_ends_at = now() + interval '62 hours'
 where user_id = pg_temp.id('owner');
select tests.login_as(pg_temp.id('owner'));
select lives_ok($$select public.create_business('Second Shop')$$, 'a second business can be created');
select tests.logout();
select is((select trial_started_at from public.account_licenses where user_id = pg_temp.id('owner')), now() - interval '10 hours',
  'creating another business does not restart the trial');
select is((select count(*) from public.account_licenses where user_id = pg_temp.id('staff')), 0::bigint,
  'joining a business as staff does not start a trial');

insert into t values ('unverified', tests.create_unverified_user('unverified@lic.test'));
select tests.login_as(pg_temp.id('unverified'));
select throws_ok($$select public.create_business('Nope')$$, '42501', 'Confirm your email address first, using the link we sent you',
  'an unverified account cannot set up a business or start a trial');
select tests.logout();

-- A deleted account signing up again with the same email does not get a second trial.
insert into t values ('gone', tests.create_user('again@lic.test'));
select tests.login_as(pg_temp.id('gone'));
select public.create_business('First Life');
select tests.logout();
delete from auth.users where id = pg_temp.id('gone');
insert into t values ('again', tests.create_user('Again@Lic.test'));
select tests.login_as(pg_temp.id('again'));
insert into r select 'again_biz', to_jsonb(public.create_business('Second Life'));
select is(public.subscription_status() ->> 'state', 'none', 'the same email address never gets a second trial');
select throws_ok(format($$insert into public.items (business_id, name) values (%L, 'x')$$, (select v #>> '{}' from r where label = 'again_biz')),
  'KX402', null, 'and without a licence nothing can be created');
select tests.logout();

/* ---------- customers cannot touch licences ---------- */
select tests.login_as(pg_temp.id('owner'));
select throws_ok($$update public.account_licenses set paid_until = now() + interval '10 years'$$, '42501', null,
  'a customer cannot change their licence dates');
select throws_ok($$insert into public.account_licenses (user_id) values (auth.uid())$$, '42501', null, 'or create a licence');
select throws_ok($$select * from public.account_licenses$$, '42501', null, 'or read the licence table directly');
select throws_ok(format($$insert into public.subscription_payments (user_id, plan, amount_inr, payment_reference, payment_date, starts_at, expires_at, activated_by, request_key)
  values (%L, 'pro_3y', 1, 'FAKE', current_date, now(), now() + interval '3 years', %L, gen_random_uuid())$$, pg_temp.id('owner'), pg_temp.id('owner')),
  '42501', null, 'or record a plan payment');
select throws_ok($$insert into public.platform_admins (user_id) values (auth.uid())$$, '42501', null, 'or make themselves an administrator');
select throws_ok($$update public.plans set price_inr = 1$$, '42501', null, 'or change prices');
select throws_ok($$delete from public.admin_actions$$, '42501', null, 'or touch the admin history');
select throws_ok(format($$select public.admin_activate_plan(%L, 'pro_3y', 1, 'SELF-1', current_date, gen_random_uuid())$$, pg_temp.id('owner')),
  '42501', 'You do not have permission to do this', 'a customer cannot activate their own paid plan');
select throws_ok($$select public.admin_overview()$$, '42501', null, 'or open the admin overview');
select throws_ok($$select public.admin_customers('')$$, '42501', null, 'or list customers');
select throws_ok(format($$select public.admin_set_suspended(%L, false, 'x')$$, pg_temp.id('owner')), '42501', null, 'or lift a suspension');
select throws_ok($$select public.license_state(null::public.account_licenses)$$, '42501', null, 'internal licence helpers are not callable');
select is(public.platform_admin_status(), 'none', 'the customer is not an administrator');

/* ---------- trial users can use everything ---------- */
insert into r select 'sale1', public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 2));
insert into r select 'sale2', public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 1));
select ok((select v ->> 'number' from r where label = 'sale1') is not null, 'trial: invoices can be created');
select lives_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In',
  'party_id', %L, 'date', '2026-06-16', 'amount', 50, 'mode', 'UPI'))$$, pg_temp.id('biz'), pg_temp.id('customer')), 'trial: payments can be recorded');
select lives_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-16',
  'category', 'Rent', 'description', 'Shop', 'amount', 100, 'mode', 'Cash'))$$, pg_temp.id('biz')), 'trial: expenses can be recorded');
select lives_ok(format($$select public.adjust_stock(%L, %L, 5, 'Found', gen_random_uuid())$$, pg_temp.id('biz'), pg_temp.id('item')),
  'trial: stock can be adjusted');
select lives_ok(format($$select public.save_credit_note(%L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'voucher_id', %L,
  'date', '2026-06-20', 'reason', 'Damaged', 'restock', true, 'lines', jsonb_build_array(jsonb_build_object('invoice_line', 1, 'qty', 1))))$$,
  pg_temp.id('biz'), (select v ->> 'id' from r where label = 'sale1')), 'trial: credit notes can be issued');
select tests.logout();

/* ---------- expiry ---------- */
update public.account_licenses set trial_started_at = now() - interval '73 hours', trial_ends_at = now() - interval '1 hour'
 where user_id = pg_temp.id('owner');
create temp table before_exp as select (select count(*) from public.vouchers where business_id = pg_temp.id('biz')) as bills,
  (select stock from public.items where id = pg_temp.id('item')) as stock;
grant select on before_exp to public;

select tests.login_as(pg_temp.id('owner'));
select is(public.subscription_status(pg_temp.id('biz')) ->> 'state', 'expired', 'after 72 hours the trial has ended (server time)');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('biz'), pg_temp.id('item')),
  'KX402', null, 'expired: no new invoices');
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 1))$$, pg_temp.id('biz'), (select v ->> 'id' from r where label = 'sale2'), pg_temp.id('item')),
  'KX402', null, 'expired: invoices cannot be edited');
select throws_ok(format($$select public.cancel_voucher(%L, %L, 'x')$$, pg_temp.id('biz'), (select v ->> 'id' from r where label = 'sale2')),
  'KX402', null, 'expired: invoices cannot be cancelled');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In',
  'party_id', %L, 'date', '2026-06-16', 'amount', 1, 'mode', 'UPI'))$$, pg_temp.id('biz'), pg_temp.id('customer')), 'KX402', null, 'expired: no new payments');
select throws_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-16',
  'category', 'Rent', 'description', 'Shop', 'amount', 1, 'mode', 'Cash'))$$, pg_temp.id('biz')), 'KX402', null, 'expired: no new expenses');
select throws_ok(format($$select public.adjust_stock(%L, %L, 1, 'x', gen_random_uuid())$$, pg_temp.id('biz'), pg_temp.id('item')),
  'KX402', null, 'expired: no stock changes');
select throws_ok(format($$select public.save_credit_note(%L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'voucher_id', %L,
  'date', '2026-06-20', 'reason', 'x', 'restock', true, 'lines', jsonb_build_array(jsonb_build_object('invoice_line', 1, 'qty', 1))))$$,
  pg_temp.id('biz'), (select v ->> 'id' from r where label = 'sale1')), 'KX402', null, 'expired: no credit notes');
-- Direct API requests (PostgREST table writes) are refused the same way.
select throws_ok(format($$insert into public.items (business_id, name) values (%L, 'Direct')$$, pg_temp.id('biz')), 'KX402', null,
  'expired: items cannot be added through the API directly');
select throws_ok(format($$update public.items set sale_price = 1 where id = %L$$, pg_temp.id('item')), 'KX402', null,
  'expired: items cannot be changed through the API directly');
select throws_ok(format($$delete from public.parties where id = %L$$, pg_temp.id('customer')), 'KX402', null,
  'expired: parties cannot be deleted through the API directly');
-- Viewing, exporting and printing still work.
select is((public.list_bills(pg_temp.id('biz'), 'Sale') ->> 'count')::int, 2, 'expired: invoices can still be listed');
select is((public.get_bill(pg_temp.id('biz'), (select (v ->> 'id')::uuid from r where label = 'sale1')) ->> 'number'),
  (select v ->> 'number' from r where label = 'sale1'), 'expired: an invoice can still be opened for printing');
select ok((select count(*) from public.vouchers) > 0 and (select count(*) from public.voucher_lines) > 0
  and (select count(*) from public.payments) > 0, 'expired: tables can still be read for export');
select ok((public.party_statement(pg_temp.id('biz'), pg_temp.id('customer')) ->> 'count')::int > 0, 'expired: the ledger can still be read');
select lives_ok($$insert into public.profiles (name) values ('Owner')$$, 'expired: the profile can still be updated');
select tests.logout();
select tests.login_as(pg_temp.id('staff'));
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('biz'), pg_temp.id('item')),
  'KX402', null, 'expired: staff of the business are stopped too');
select tests.logout();
select is((select count(*) from public.vouchers where business_id = pg_temp.id('biz')), (select bills from before_exp),
  'expired: nothing was deleted or added');

/* ---------- platform administrators ---------- */
insert into public.platform_admins (user_id, note) values (pg_temp.id('admin'), 'Owner of KARVEX');
select tests.login_as(pg_temp.id('admin'));
select is(public.platform_admin_status(), 'mfa_required', 'an administrator without two-step verification is recognised...');
select throws_ok($$select public.admin_overview()$$, '42501', 'Complete two-step verification to use the admin panel', '...but cannot use the admin functions');
select tests.logout();
select tests.login_as(pg_temp.id('admin'), 'aal2');
select is(public.platform_admin_status(), 'ok', 'after two-step verification the administrator may act');
select is((public.admin_customers('owner@lic') ->> 'count')::int, 1, 'customers can be searched by email');
select is((public.admin_customer(pg_temp.id('owner')) ->> 'state'), 'expired', 'customer details show the effective state');
select is((select count(*) from public.vouchers), 0::bigint, 'the administrator cannot read customers'' invoices');
select is((public.list_bills(pg_temp.id('biz'), 'Sale') ->> 'count')::int, 0, 'or list them through the reports');

-- Late activation (after expiry): starts now.
insert into r select 'act1', public.admin_activate_plan(pg_temp.id('owner'), 'pro_2y', 4999, 'UTR-1001', current_date, '00000000-0000-0000-0000-000000000001');
select is((select (v ->> 'starts_at')::timestamptz from r where label = 'act1'), now(), 'activation after expiry starts now');
select is((select (v ->> 'expires_at')::timestamptz from r where label = 'act1'), public.plan_end(now(), 2), 'and lasts two calendar years');
-- The same request again: no second extension.
insert into r select 'act1b', public.admin_activate_plan(pg_temp.id('owner'), 'pro_2y', 4999, 'UTR-1001', current_date, '00000000-0000-0000-0000-000000000001');
select is((select v ->> 'replayed' from r where label = 'act1b'), 'true', 'a repeated activation request returns the first result');
select throws_ok(format($$select public.admin_activate_plan(%L, 'pro_2y', 4999, 'utr-1001', current_date, gen_random_uuid())$$, pg_temp.id('owner')),
  '23505', null, 'a payment reference cannot activate a plan twice');
-- Early renewal: follows on from the current expiry.
insert into r select 'act2', public.admin_activate_plan(pg_temp.id('owner'), 'pro_3y', 6999, 'UTR-1002', current_date, gen_random_uuid());
select is((select (v ->> 'starts_at')::timestamptz from r where label = 'act2'), public.plan_end(now(), 2), 'early renewal starts at the current expiry');
select is((public.admin_customer(pg_temp.id('owner')) ->> 'paid_until')::timestamptz, public.plan_end(public.plan_end(now(), 2), 3),
  'and adds three calendar years to it');
select is(jsonb_array_length(public.admin_customer(pg_temp.id('owner')) -> 'payments'), 2, 'two payments are recorded, not three');
-- Upgrade during the trial: starts now; unused trial time is not added.
insert into r select 'trial_seed', tests.seed_business(pg_temp.id('trialer'), 'Trial Co');
select tests.login_as(pg_temp.id('admin'), 'aal2');
insert into r select 'act3', public.admin_activate_plan(pg_temp.id('trialer'), 'pro_3y', 6999, 'UTR-2001', current_date, gen_random_uuid());
select is((select (v ->> 'starts_at')::timestamptz from r where label = 'act3'), now(), 'upgrading during the trial starts the paid plan now');
select lives_ok($$select public.admin_set_price('pro_2y', 4999)$$, 'the administrator can set a price');
select throws_ok($$select public.admin_set_price('trial', 1)$$, null, 'Choose the 2-year or 3-year plan', 'the trial has no price');
select lives_ok(format($$select public.admin_set_suspended(%L, true, 'Chargeback')$$, pg_temp.id('owner')), 'an account can be suspended');
select tests.logout();

select tests.login_as(pg_temp.id('owner'));
select is(public.subscription_status() ->> 'state', 'suspended', 'the customer sees the suspension');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('biz'), pg_temp.id('item')),
  'KX402', 'This KARVEX account is suspended, so records cannot be changed. Contact support.', 'a suspended account cannot change records');
select is((select price_inr from jsonb_to_recordset(public.subscription_status() -> 'plans') as x(code text, price_inr numeric) where code = 'pro_2y'),
  4999::numeric, 'customers see the configured price');
select tests.logout();
select tests.login_as(pg_temp.id('admin'), 'aal2');
select public.admin_set_suspended(pg_temp.id('owner'), false, 'Resolved');
select tests.logout();

select tests.login_as(pg_temp.id('owner'));
select is(public.subscription_status() ->> 'state', 'pro', 'after activation and restore the plan is Pro');
select lives_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('biz'), pg_temp.id('item')),
  'paid: invoices can be created again');
select is((select count(*) from public.vouchers where business_id = pg_temp.id('biz')), (select bills from before_exp) + 1,
  'and every earlier record is still there');
-- Cross-tenant: another business stays out of reach.
select is(public.subscription_status(pg_temp.id('other_biz')) ->> 'business_state', null, 'licence state of another business is not shown');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('other_biz'), pg_temp.id('item')),
  '42501', null, 'records of another business still cannot be changed');
select tests.logout();

-- Every administrative change is logged, and the log cannot be changed.
select is((select array_agg(action order by id) from public.admin_actions where target_user = pg_temp.id('owner')),
  array['activate', 'activate', 'suspend', 'restore'], 'activations, suspension and restore are logged in order');
select is((select count(*) from public.admin_actions where action = 'set_price'), 1::bigint, 'price changes are logged');
select throws_ok($$update public.admin_actions set details = '{}'$$, null, null, 'the admin log cannot be edited');

/* ---------- calendar years ---------- */
select is(public.plan_end('2024-02-29 10:00+05:30', 2), '2026-02-28 10:00+05:30'::timestamptz, '29 Feb + 2 years ends on 28 Feb');
select is(public.plan_end('2024-02-29 10:00+05:30', 3), '2027-02-28 10:00+05:30'::timestamptz, '29 Feb + 3 years ends on 28 Feb');
select is(public.plan_end('2025-03-01 00:30+05:30', 3), '2028-03-01 00:30+05:30'::timestamptz, 'a leap day inside the period is not skipped or added');
select is(public.plan_end('2026-12-31 23:59:59+05:30', 2), '2028-12-31 23:59:59+05:30'::timestamptz, 'year ends are kept');
select is(public.plan_end('2026-02-28 19:00+00', 2), '2028-03-01 00:30+05:30'::timestamptz,
  'dates are counted in Indian time (1 Mar IST stays 1 Mar)');

/* ---------- request limits ---------- */
update public.rate_limits set max_hits = 2 where bucket = 'write';
delete from public.rate_counters;
select tests.login_as(pg_temp.id('owner'));
select public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 1));
select public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 1));
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, pg_temp.id('biz'), pg_temp.id('item')),
  'KX429', null, 'too many saves in a short time are refused');
select tests.logout();

select * from finish();
rollback;
