-- KARVEX Shop: bills number INV-1, INV-2...; the customer's phone is kept; a balance bill needs name and phone.
begin;
select plan(14);

create temp table t as
select tests.create_user('bal-owner@test.local') as shop_owner, tests.create_user('bal-counter@counter.karvex.in') as counter,
       tests.create_user('bal-suite@test.local') as suite_owner;
grant all on t to public;
alter table t add column s jsonb, add column suite jsonb;
update t set s = tests.seed_business(shop_owner, 'Balance Medical'), suite = tests.seed_business(suite_owner, 'Balance Traders');
update public.businesses set product = 'shop' where id = (select (s ->> 'business')::uuid from t);
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;
update public.items set stock = 100, sale_price = 100 where id = (select (s ->> 'item')::uuid from t);

create function pg_temp.bill(p_who uuid, p_biz uuid, p_item uuid, p_name text, p_phone text, p_paid numeric) returns jsonb language plpgsql as $$
begin
  perform tests.login_as(p_who);
  return public.save_voucher(p_biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale', 'party_name', p_name,
    'party_phone', p_phone, 'date', current_date, 'paid_now', p_paid, 'pay_mode', 'Cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', 1, 'price', 100, 'discount', 0, 'gst_rate', 0))));
end $$;
grant execute on function pg_temp.bill(uuid, uuid, uuid, text, text, numeric) to public;

-- Numbers.
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Walk-in Customer', '', 100) ->> 'number' from t), 'INV-1', 'the first shop bill is INV-1');
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Walk-in Customer', '', 100) ->> 'number' from t), 'INV-2', 'the next is INV-2');
select tests.logout();
select is((select pg_temp.bill(suite_owner, (suite ->> 'business')::uuid, (suite ->> 'item')::uuid, 'Customer One', '', 100) ->> 'number' from t), 'INV-0001', 'a KARVEX business keeps INV-0001');
select tests.logout();

-- Balance bills.
select throws_ok(format($$select pg_temp.bill(%L, %L, %L, 'Ramesh', '', 0)$$, (select counter from t), (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'P0001', 'Enter the customer mobile number for a balance bill', 'a balance bill needs the customer''s phone');
select tests.logout();
select throws_ok(format($$select pg_temp.bill(%L, %L, %L, 'Walk-in Customer', '9876543210', 0)$$, (select counter from t), (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'P0001', 'Enter the customer name for a balance bill', 'and the customer''s name');
select tests.logout();
select throws_ok(format($$select pg_temp.bill(%L, %L, %L, 'Ramesh', '12345', 0)$$, (select counter from t), (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'P0001', 'Enter a 10-digit mobile number for the customer', 'a phone number must be 10 digits');
select tests.logout();
select throws_ok(format($$select pg_temp.bill(%L, %L, %L, 'Ramesh', '5876543210', 0)$$, (select counter from t), (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'P0001', 'Enter a 10-digit mobile number for the customer', 'and start with 6, 7, 8 or 9');
select tests.logout();
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Ramesh', '9876543210', 0) ->> 'number' from t), 'INV-3', 'a balance bill with name and phone is saved');
select tests.logout();
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Ramesh', '9123456780', 40) ->> 'number' from t), 'INV-4', 'a part payment is a balance bill too, and its phone is kept');
select tests.logout();

select tests.login_as(shop_owner) from t;
select is((select phone from public.parties where name = 'Ramesh' and business_id = (select (s ->> 'business')::uuid from t)), '9123456780', 'the customer keeps the latest phone number');
select is((select balance from public.bill_rows where number = 'INV-3' and business_id = (select (s ->> 'business')::uuid from t)), 100::numeric, 'the owner sees Rs 100 still to come on INV-3');
select is((select status from public.bill_rows where number = 'INV-3' and business_id = (select (s ->> 'business')::uuid from t)), 'Unpaid', 'which shows as Unpaid');
select tests.logout();

-- A fully paid bill needs no name or phone; a bad phone is refused even then.
select throws_ok(format($$select pg_temp.bill(%L, %L, %L, 'Walk-in Customer', '999', 100)$$, (select counter from t), (select s ->> 'business' from t), (select s ->> 'item' from t)),
  'P0001', 'Enter a 10-digit mobile number for the customer', 'a wrong phone is refused even on a paid bill');
select tests.logout();
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Walk-in Customer', '', 100) ->> 'number' from t), 'INV-5', 'a paid walk-in bill needs neither');
select tests.logout();

select * from finish();
rollback;
