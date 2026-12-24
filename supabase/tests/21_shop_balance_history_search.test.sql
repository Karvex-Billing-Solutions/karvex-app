-- KARVEX Shop: search the balance payments received by name or phone, with the total of what matched.
begin;
select plan(8);

create temp table t as select tests.create_user('srch-owner@test.local') as owner;
grant all on t to public;
alter table t add column s jsonb;
update t set s = tests.seed_business(owner, 'Search Medical');
update public.businesses set product = 'shop' where id = (select (s ->> 'business')::uuid from t);
update public.items set stock = 1000, sale_price = 100 where id = (select (s ->> 'item')::uuid from t);

create function pg_temp.owe(p_biz uuid, p_item uuid, p_name text, p_phone text, p_qty numeric) returns void language sql as $$
  select public.save_voucher(p_biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale', 'party_name', p_name,
    'party_phone', p_phone, 'date', current_date, 'paid_now', 0, 'pay_mode', 'Cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', p_qty, 'price', 100, 'discount', 0, 'gst_rate', 0))));
  select null::void
$$;
create function pg_temp.pay(p_biz uuid, p_name text, p_amount numeric) returns void language sql as $$
  select public.shop_receive_payment(p_biz, (select id from public.parties where business_id = p_biz and name = p_name), p_amount, 'Cash', gen_random_uuid());
  select null::void
$$;
grant execute on function pg_temp.owe(uuid, uuid, text, text, numeric), pg_temp.pay(uuid, text, numeric) to public;

select tests.login_as(owner) from t;
-- Rahul owes Rs 1000 and pays 300, then 200. Sita owes Rs 500 and pays 500.
select pg_temp.owe((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Rahul Sharma', '9876543210', 10) from t;
select pg_temp.owe((s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Sita', '9123456780', 5) from t;
select pg_temp.pay((s ->> 'business')::uuid, 'Rahul Sharma', 300) from t;
select pg_temp.pay((s ->> 'business')::uuid, 'Rahul Sharma', 200) from t;
select pg_temp.pay((s ->> 'business')::uuid, 'Sita', 500) from t;

create function pg_temp.h(p_search text, p_limit int default 50) returns jsonb language sql as $$
  select public.shop_balance_history((select (s ->> 'business')::uuid from t), p_limit, 0, p_search)
$$;
grant execute on function pg_temp.h(text, int) to public;

select is(pg_temp.h('') - 'rows', '{"count": 3, "total": 1000}'::jsonb, 'without a search: every payment, Rs 1000 in all');
select is(pg_temp.h('rahul') - 'rows', '{"count": 2, "total": 500}'::jsonb, 'a name, any case: Rahul paid twice, Rs 500 in all');
select is(pg_temp.h('sharma') - 'rows', '{"count": 2, "total": 500}'::jsonb, 'part of the name matches too');
select is(pg_temp.h('43210') - 'rows', '{"count": 2, "total": 500}'::jsonb, 'part of the phone number');
select is(pg_temp.h('+91 91234 56780') - 'rows', '{"count": 1, "total": 500}'::jsonb, 'the phone number with +91 and spaces');
select is(pg_temp.h('nobody') - 'rows', '{"count": 0, "total": 0}'::jsonb, 'no match: nothing');
select is(jsonb_array_length(pg_temp.h('rahul', 1) -> 'rows'), 1, 'a page shows only its rows...');
select is((pg_temp.h('rahul', 1) ->> 'total')::numeric, 500::numeric, '...but the total covers every match');
select tests.logout();

select * from finish();
rollback;
