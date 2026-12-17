-- KARVEX Shop: one product at several prices, the received date, receiving stock, and counter discounts.
begin;
select plan(14);

create temp table t as
select tests.create_user('rows-owner@test.local') as owner,
       tests.create_user('rows-counter@counter.karvex.in') as counter,
       tests.create_user('rows-suite@test.local') as suite_owner;
grant all on t to public;
alter table t add column s jsonb, add column suite jsonb, add column first uuid, add column second uuid;
update t set s = tests.seed_business(owner, 'Rows Medical'), suite = tests.seed_business(suite_owner, 'Rows Traders');
update public.businesses set product = 'shop' where id = (select (s ->> 'business')::uuid from t);
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;

select tests.login_as(owner) from t;
insert into public.items (business_id, name, unit, sale_price, size, stock, received_on)
select (s ->> 'business')::uuid, 'Castor Oil', 'Pcs', 55, '100 ml', 6, '2026-12-01' from t;
update t set first = (select id from public.items where name = 'Castor Oil' and sale_price = 55);
select lives_ok(format($$insert into public.items (business_id, name, unit, sale_price, size, stock, received_on)
  values (%L, 'Castor Oil', 'Pcs', 60, '100 ml', 24, '2026-12-15')$$, (select s ->> 'business' from t)),
  'a shop can stock the same product again at a new price');
update t set second = (select id from public.items where name = 'Castor Oil' and sale_price = 60);
select is((select count(*)::int from public.items where name = 'Castor Oil'), 2, 'as its own row');
select throws_ok(format($$insert into public.items (business_id, name, unit, sale_price, size) values (%L, 'castor oil ', 'Pcs', 55, '100 ML')$$,
  (select s ->> 'business' from t)), '23505', null, 'but not twice at the same size and price');
select lives_ok(format($$insert into public.items (business_id, name, unit, sale_price, size) values (%L, 'Castor Oil', 'Pcs', 55, '200 ml')$$,
  (select s ->> 'business' from t)), 'a different size is another row');
select throws_ok(format($$update public.items set sale_price = 55 where id = %L$$, (select second from t)),
  '23505', null, 'changing a price onto an existing row is refused');
select throws_ok(format($$update public.items set variant = 'x' where id = %L$$, (select first from t)),
  '42501', null, 'the app cannot set the variant itself');

-- Receiving more at the same price.
select is((public.shop_receive_stock((select (s ->> 'business')::uuid from t), (select first from t), 10, '2026-12-16', gen_random_uuid()) ->> 'stock')::numeric,
  16::numeric, 'stock received is added to the row');
select is((select received_on from public.items where id = (select first from t)), '2026-12-16'::date, 'and the received date moves on');
select is((public.shop_receive_stock((select (s ->> 'business')::uuid from t), (select first from t), 1, '2026-12-02', gen_random_uuid()) ->> 'stock')::numeric,
  17::numeric, 'an older delivery entered late still adds stock');
select is((select received_on from public.items where id = (select first from t)), '2026-12-16'::date, 'without moving the date back');
select throws_ok(format($$select public.shop_receive_stock(%L, %L, 0, current_date, gen_random_uuid())$$, (select s ->> 'business' from t), (select first from t)),
  'P0001', 'Enter the number of pieces received', 'zero pieces are refused');
select tests.logout();

-- KARVEX (not shop) items stay unique by name.
select tests.login_as(suite_owner) from t;
select throws_ok(format($$insert into public.items (business_id, name, unit, sale_price) values (%L, %L, 'Nos', 999)$$,
  (select suite ->> 'business' from t), (select i.name from public.items i where i.id = (select (suite ->> 'item')::uuid from t))),
  '23505', null, 'a KARVEX business still cannot repeat an item name');
select tests.logout();

-- The counter may now give a discount; the price must still be the shop price.
select tests.login_as(counter) from t;
select lives_ok(format($$select public.save_voucher(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale',
  'party_name', 'Walk-in customer', 'date', current_date, 'paid_now', 99, 'pay_mode', 'UPI',
  'lines', jsonb_build_array(jsonb_build_object('item_id', %L, 'qty', 2, 'price', 55, 'discount', 10, 'gst_rate', 0))))$$,
  (select s ->> 'business' from t), (select first from t)), 'the counter can bill with a discount');
select throws_ok(format($$select public.save_voucher(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale',
  'party_name', 'Walk-in customer', 'date', current_date, 'paid_now', 50, 'pay_mode', 'Cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', %L, 'qty', 1, 'price', 50, 'discount', 0, 'gst_rate', 0))))$$,
  (select s ->> 'business' from t), (select first from t)), '42501', null, 'but not at another price');
select tests.logout();

select * from finish();
rollback;
