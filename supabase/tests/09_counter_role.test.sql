-- Counter logins: billing only. They see sales bills and item prices/stock, never purchase prices,
-- costs, purchase bills, expenses or reports, and can only create new sales at the shop's prices.
begin;
select plan(27);

create temp table t as
select tests.create_user('cnt-owner@test.local') as owner,
       tests.create_user('cnt-counter@counter.karvex.in') as counter,
       tests.create_user('cnt-admin@test.local') as admin;
grant all on t to public;
alter table t add column s jsonb, add column sale_id uuid, add column purchase_id uuid;
update t set s = tests.seed_business(owner, 'Counter Medical');
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;
insert into public.expenses (business_id, date, description, amount, mode)
select (s ->> 'business')::uuid, '2026-06-15', 'Rent', 500, 'Cash' from t;

-- The owner makes one sale and one purchase.
select tests.login_as(owner) from t;
update t set sale_id = (public.save_voucher((s ->> 'business')::uuid, null, tests.sale((s ->> 'item')::uuid, 1)) ->> 'id')::uuid;
update t set purchase_id = (public.save_voucher((s ->> 'business')::uuid, null, jsonb_build_object(
  'idempotency_key', gen_random_uuid(), 'kind', 'Purchase', 'party_name', 'Supplier One', 'date', '2026-06-15',
  'place_of_supply', '27', 'paid_now', 0, 'pay_mode', 'Cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', (s ->> 'item')::uuid, 'qty', 5, 'price', 60, 'discount', 0, 'gst_rate', 18))
)) ->> 'id')::uuid;
select is((public.list_counter_logins((select (s ->> 'business')::uuid from t)) -> 0 ->> 'username'), 'cnt-counter',
  'the owner sees the counter login by its username');

-- What the counter can read.
select tests.login_as(counter) from t;
select is((select count(*) from public.businesses), 1::bigint, 'the counter reads its business details');
select is((select count(*) from public.business_members where user_id = (select counter from t)), 1::bigint, 'and its own membership');
select is((select count(*) from public.items), 0::bigint, 'the counter cannot read the items table (purchase prices)');
select is((select count(*) from public.voucher_lines), 0::bigint, 'nor bill lines (costs)');
select is((select count(*) from public.expenses), 0::bigint, 'nor expenses');
select is((select count(*) from public.payments), 0::bigint, 'nor payments');
select is((select count(*) from public.stock_movements), 0::bigint, 'nor stock movements');
select is((select count(*) from public.parties), 0::bigint, 'nor parties');
select is((select count(*) from public.vouchers where kind = 'Sale'), 1::bigint, 'the counter sees sales bills');
select is((select count(*) from public.vouchers where kind = 'Purchase'), 0::bigint, 'but not purchase bills');
select ok(not exists (select 1 from jsonb_array_elements(public.counter_items((select (s ->> 'business')::uuid from t))) i
                       where i ? 'purchase_price'), 'counter_items has no purchase price');
select is((public.counter_items((select (s ->> 'business')::uuid from t)) -> 0 ->> 'sale_price')::numeric, 100::numeric,
  'counter_items gives the sale price');
select ok(public.counter_get_bill((select (s ->> 'business')::uuid from t), (select sale_id from t)) -> 'lines' -> 0 ? 'name',
  'counter_get_bill returns the bill lines for printing');
select ok(not (public.counter_get_bill((select (s ->> 'business')::uuid from t), (select sale_id from t)) -> 'lines' -> 0 ? 'cost'),
  'without their cost');
select is(public.counter_get_bill((select (s ->> 'business')::uuid from t), (select purchase_id from t)), null,
  'counter_get_bill refuses purchase bills');
select is((public.pnl((select (s ->> 'business')::uuid from t), '2026-01-01', '2026-12-31') ->> 'cogs')::numeric, 0::numeric,
  'the profit report shows the counter no cost of goods');

-- What the counter can do.
select lives_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'the counter can create a sale at the shop price');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1, 80))$$, (select s ->> 'business' from t), (select s ->> 'item' from t)),
  '42501', null, 'but not at a lower price');
select lives_ok(format($$select public.save_voucher(%L, null, jsonb_set(jsonb_set(tests.sale(%L, 1), '{lines,0,discount}', '10'), '{paid_now}', '0'))$$,
  (select s ->> 'business' from t), (select s ->> 'item' from t)), 'and may give a discount (since 20261218000005)');
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 2))$$, (select s ->> 'business' from t), (select sale_id from t), (select s ->> 'item' from t)),
  '42501', null, 'the counter cannot edit a bill');
select throws_ok(format($$select public.save_voucher(%L, null, jsonb_set(tests.sale(%L, 1, 60), '{kind}', '"Purchase"'))$$,
  (select s ->> 'business' from t), (select s ->> 'item' from t)), '42501', null, 'nor enter a purchase');
select throws_ok(format($$select public.cancel_voucher(%L, %L, 'oops')$$, (select s ->> 'business' from t), (select sale_id from t)),
  '42501', null, 'nor delete a bill');
update public.items set sale_price = 1 where business_id = (select (s ->> 'business')::uuid from t);
select tests.logout();
select is((select sale_price from public.items where id = (select (s ->> 'item')::uuid from t)), 100::numeric, 'nor change item prices');
select tests.login_as(counter) from t;
select throws_ok(format($$select public.list_counter_logins(%L)$$, (select s ->> 'business' from t)), '42501', null,
  'the counter cannot see the list of counter logins');

-- The admin panel does not list counter accounts as customers.
select tests.logout();
insert into public.platform_admins (user_id, note) select admin, 'test' from t;
select tests.login_as(admin, 'aal2') from t;
select is((select count(*) from jsonb_array_elements(public.admin_customers('cnt-', 'all', 50, 0, 'all') -> 'rows') r
            where r ->> 'email' like 'cnt-counter%'), 0::bigint, 'counter accounts are not listed as customers');
select is((select count(*) from jsonb_array_elements(public.admin_customers('cnt-', 'all', 50, 0, 'all') -> 'rows') r
            where r ->> 'email' = 'cnt-owner@test.local'), 1::bigint, 'the owner still is');

select * from finish();
rollback;
