-- KARVEX Shop: who received each balance payment and what was left; which stock was added, when, at what price.
begin;
select plan(20);

create temp table t as
select tests.create_user('hist-owner@test.local') as owner, tests.create_user('hist-counter@counter.karvex.in') as counter,
       tests.create_user('hist-other@test.local') as other;
grant all on t to public;
alter table t add column s jsonb, add column o jsonb, add column oil uuid;
update t set s = tests.seed_business(owner, 'History Medical'), o = tests.seed_business(other, 'Other Medical');
update public.businesses set product = 'shop' where id in (select (s ->> 'business')::uuid from t union select (o ->> 'business')::uuid from t);
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;
update public.items set stock = 1000, sale_price = 100 where id = (select (s ->> 'item')::uuid from t);
create temp table k as select gen_random_uuid() as key;
grant all on k to public;

/* Stock added */
-- On 12 Dec 2025 the owner adds Coconut Oil 100 ml at Rs 400, 10 pieces.
select tests.login_as(owner) from t;
insert into public.items (business_id, name, unit, sale_price, size, stock, received_on)
select (s ->> 'business')::uuid, 'Coconut Oil', 'Pcs', 400, '100 ml', 10, '2025-12-12' from t;
select tests.logout();
update t set oil = (select id from public.items where name = 'Coconut Oil');

select tests.login_as(owner) from t;
select is((select (public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') -> 'rows' -> 0) - 'id' from t),
  '{"date": "2025-12-12", "name": "Coconut Oil", "size": "100 ml", "price": 400, "pieces": 10, "total": 4000, "addedBy": "Owner"}'::jsonb,
  'a new item shows the date, name, size, price, pieces and total');

-- On 20 Dec 2025, 5 more pieces at the same price; the same request sent twice is counted once.
select lives_ok(format($$select public.shop_receive_stock(%L, %L, 5, '2025-12-20', %L)$$, (select s ->> 'business' from t), (select oil from t), (select key from k)),
  'more pieces are received');
select lives_ok(format($$select public.shop_receive_stock(%L, %L, 5, '2025-12-20', %L)$$, (select s ->> 'business' from t), (select oil from t), (select key from k)),
  'the same request sent again');
select is((select jsonb_array_length(public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') -> 'rows') from t), 2,
  'two entries in December, not three');
select is((select public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') -> 'rows' -> 0 ->> 'date' from t), '2025-12-20', 'newest first');
select is((select (public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') -> 'rows' -> 0 ->> 'total')::numeric from t), 2000::numeric, '5 x Rs 400 = Rs 2000');
select is((select (public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') ->> 'total')::numeric from t), 6000::numeric, 'Rs 6000 of stock added in December');
select is((select (public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') ->> 'pieces')::numeric from t), 15::numeric, '15 pieces in all');
select is((select jsonb_array_length(public.shop_stock_report((s ->> 'business')::uuid, '2025-12-13', '2025-12-19') -> 'rows') from t), 0, 'a range with nothing added is empty');

-- A later price change does not rewrite what was added.
update public.items set sale_price = 450 where id = (select oil from t);
select is((select (public.shop_stock_report((s ->> 'business')::uuid, '2025-12-01', '2025-12-31') -> 'rows' -> 1 ->> 'price')::numeric from t), 400::numeric,
  'the price is kept as it was on the day');
select throws_ok(format($$select public.shop_stock_report(%L, '2025-12-31', '2025-12-01')$$, (select s ->> 'business' from t)), 'P0001', 'Choose a valid date range', 'a reversed range is refused');
select tests.logout();

select tests.login_as(counter) from t;
select throws_ok(format($$select public.shop_stock_report(%L, '2025-12-01', '2025-12-31')$$, (select s ->> 'business' from t)), '42501', null, 'a billing counter does not see stock');
select tests.logout();
select tests.login_as(other) from t;
select throws_ok(format($$select public.shop_stock_report(%L, '2025-12-01', '2025-12-31')$$, (select s ->> 'business' from t)), '42501', null, 'nor does another shop');
select tests.logout();

/* Balance payments */
select tests.login_as(counter) from t;
select is((public.save_voucher((select (s ->> 'business')::uuid from t), null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale',
  'party_name', 'Rahul', 'party_phone', '9876543210', 'date', current_date, 'paid_now', 0, 'pay_mode', 'Cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', (select (s ->> 'item')::uuid from t), 'qty', 10, 'price', 100, 'discount', 0, 'gst_rate', 0)))) ->> 'number'),
  'INV-1', 'Rahul takes Rs 1000 on balance');
create temp table pid as select (public.shop_balances((select (s ->> 'business')::uuid from t)) -> 0 ->> 'partyId')::uuid as id;
select lives_ok(format($$select public.shop_receive_payment(%L, %L, 400, 'Cash', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'the counter receives Rs 400');
select tests.logout();
select tests.login_as(owner) from t;
select lives_ok(format($$select public.shop_receive_payment(%L, %L, 600, 'UPI', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'the owner receives the other Rs 600');
select is((select (public.shop_balance_history((s ->> 'business')::uuid) ->> 'count')::int from t), 2, 'two payments in the history');
select is((select r - 'id' - 'at' - 'date' from t, jsonb_array_elements(public.shop_balance_history((s ->> 'business')::uuid) -> 'rows') r where (r ->> 'amount')::numeric = 400),
  '{"name": "Rahul", "phone": "9876543210", "amount": 400, "mode": "Cash", "balanceAfter": 600, "receivedBy": "hist-counter"}'::jsonb,
  'Rs 400 in cash, received by the counter, Rs 600 still pending');
select is((select r - 'id' - 'at' - 'date' from t, jsonb_array_elements(public.shop_balance_history((s ->> 'business')::uuid) -> 'rows') r where (r ->> 'amount')::numeric = 600),
  '{"name": "Rahul", "phone": "9876543210", "amount": 600, "mode": "UPI", "balanceAfter": 0, "receivedBy": "Owner"}'::jsonb,
  'Rs 600 by UPI, received by the owner, balance cleared');
select tests.logout();
select tests.login_as(other) from t;
select throws_ok(format($$select public.shop_balance_history(%L)$$, (select s ->> 'business' from t)), '42501', null, 'another shop cannot see the payments');
select tests.logout();

select * from finish();
rollback;
