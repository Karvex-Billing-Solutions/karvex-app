-- KARVEX Shop reports: the Balance column is the part of each day's bills not paid at the counter.
-- "Today" is the date in India, as the shop sees it (the server's own date can be a day behind).
begin;
select plan(10);

create temp table t as select tests.create_user('rep-bal-owner@test.local') as owner;
grant all on t to public;
alter table t add column s jsonb, add column cancel_id uuid;
update t set s = tests.seed_business(owner, 'Report Medical');
update public.businesses set product = 'shop' where id = (select (s ->> 'business')::uuid from t);
update public.items set stock = 1000, sale_price = 100 where id = (select (s ->> 'item')::uuid from t);

create function pg_temp.bill(p_biz uuid, p_item uuid, p_name text, p_phone text, p_qty numeric, p_paid numeric) returns jsonb language sql as $$
  select public.save_voucher(p_biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale', 'party_name', p_name,
    'party_phone', p_phone, 'date', (now() at time zone 'Asia/Kolkata')::date, 'paid_now', p_paid, 'pay_mode', 'Cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', p_qty, 'price', 100, 'discount', 0, 'gst_rate', 0))))
$$;
grant execute on function pg_temp.bill(uuid, uuid, text, text, numeric, numeric) to public;

select tests.login_as(owner) from t;
-- Rs 1000 all on balance, Rs 500 with Rs 300 paid, Rs 200 paid in full; a Rs 400 balance bill that is cancelled.
select pg_temp.bill((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Rahul', '9876543210', 10, 0) from t;
select pg_temp.bill((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Sita', '9876543211', 5, 300) from t;
select pg_temp.bill((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Walk-in Customer', null, 2, 200) from t;
update t set cancel_id = (pg_temp.bill((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Ravi', '9876543212', 4, 0) ->> 'id')::uuid;
select public.cancel_voucher((s ->> 'business')::uuid, cancel_id, 'Wrong bill') from t;

create temp table r as select public.shop_report((s ->> 'business')::uuid, (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date) as v from t;
grant all on r to public;
select is((select (v ->> 'sales')::numeric from r), 1700::numeric, 'sales of the three active bills');
select is((select (v ->> 'balance')::numeric from r), 1200::numeric, 'Rs 1000 + Rs 200 were left on balance');
select is((select (v -> 'days' -> 0 ->> 'balance')::numeric from r), 1200::numeric, 'and the day shows the same balance');
select is((select (v ->> 'cash_in')::numeric from r), 500::numeric, 'Rs 500 cash was received on the bills');
select is((select (v ->> 'balance_received')::numeric from r), 0::numeric, 'no balance has been paid yet');

-- Rahul pays Rs 400 later the same day: it is cash received; the balance given that day stays.
select public.shop_receive_payment((s ->> 'business')::uuid, (select id from public.parties where name = 'Rahul'), 400, 'Cash', gen_random_uuid()) from t;
select is((select (public.shop_report((s ->> 'business')::uuid, (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date) ->> 'cash_in')::numeric from t), 900::numeric,
  'a balance paid later counts as cash received');
select is((select (public.shop_report((s ->> 'business')::uuid, (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date) ->> 'balance')::numeric from t), 1200::numeric,
  'the balance given on the day does not change');
-- The report says how much of the money received was balance paid later, so cash can be read against sales.
create temp table r2 as select public.shop_report((s ->> 'business')::uuid, (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date) as v from t;
grant all on r2 to public;
select is((select (v ->> 'balance_received')::numeric from r2), 400::numeric, 'Rs 400 of what was received is balance paid later');
select is((select (v ->> 'balance_received_cash')::numeric from r2), 400::numeric, 'all of it in cash');
select is((select (v -> 'days' -> 0 ->> 'balance_received')::numeric from r2), 400::numeric, 'and the day shows it too');
select tests.logout();

select * from finish();
rollback;
