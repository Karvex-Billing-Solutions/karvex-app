-- KARVEX Shop: a customer who took goods on balance pays later, in parts; the balance falls and then closes.
begin;
select plan(23);

create temp table t as
select tests.create_user('pay-owner@test.local') as owner, tests.create_user('pay-counter@counter.karvex.in') as counter,
       tests.create_user('pay-other@test.local') as other, tests.create_user('pay-suite@test.local') as suite_owner;
grant all on t to public;
alter table t add column s jsonb, add column o jsonb, add column suite jsonb;
update t set s = tests.seed_business(owner, 'Pay Medical'), o = tests.seed_business(other, 'Other Medical'), suite = tests.seed_business(suite_owner, 'Pay Traders');
update public.businesses set product = 'shop' where id in (select (s ->> 'business')::uuid from t union select (o ->> 'business')::uuid from t);
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;
update public.items set stock = 1000, sale_price = 100 where id = (select (s ->> 'item')::uuid from t);

create function pg_temp.bill(p_who uuid, p_biz uuid, p_item uuid, p_name text, p_phone text, p_qty numeric) returns jsonb language plpgsql as $$
begin
  perform tests.login_as(p_who);
  return public.save_voucher(p_biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Sale', 'party_name', p_name,
    'party_phone', p_phone, 'date', current_date, 'paid_now', 0, 'pay_mode', 'Cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', p_item, 'qty', p_qty, 'price', 100, 'discount', 0, 'gst_rate', 0))));
end $$;
grant execute on function pg_temp.bill(uuid, uuid, uuid, text, text, numeric) to public;

-- Rahul takes Rs 1000 on balance, at the counter.
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Rahul', '9876543210', 10) ->> 'number' from t), 'INV-1', 'Rahul takes Rs 1000 on balance');
select tests.logout();
create temp table pid as select id from public.parties where name = 'Rahul';
grant all on pid to public;

select tests.login_as(counter) from t;
select is((select jsonb_array_length(public.shop_balances((s ->> 'business')::uuid)) from t), 1, 'the counter sees one customer who owes');
select is((select (public.shop_balances((s ->> 'business')::uuid) -> 0 ->> 'balance')::numeric from t), 1000::numeric, 'owing Rs 1000');
select is((select public.shop_balances((s ->> 'business')::uuid) -> 0 ->> 'phone' from t), '9876543210', 'with his phone number');

-- He pays Rs 500: the balance is Rs 500.
select is((select (public.shop_receive_payment((s ->> 'business')::uuid, (select id from pid), 500, 'Cash', gen_random_uuid()) ->> 'balance')::numeric from t),
  500::numeric, 'after paying Rs 500 his balance is Rs 500');
select tests.logout();
select tests.login_as(owner) from t;
select is((select status from public.bill_rows where number = 'INV-1' and business_id = (select (s ->> 'business')::uuid from t)), 'Partial', 'the bill shows Partial');
select is((select balance from public.bill_rows where number = 'INV-1' and business_id = (select (s ->> 'business')::uuid from t)), 500::numeric, 'with Rs 500 still to come');
select tests.logout();

-- More than he owes is refused; so is a wrong mode or a zero amount.
select tests.login_as(counter) from t;
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 600, 'Cash', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'P0001', 'Only ₹500.00 is pending for this customer', 'he cannot pay more than he owes');
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 0, 'Cash', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'P0001', 'Amount must be greater than zero', 'a zero payment is refused');
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 10, 'Cheque', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'P0001', 'Choose how the customer paid', 'only cash, UPI or bank transfer');

-- Retrying the same request does not take the money twice.
create temp table k as select gen_random_uuid() as key;
grant all on k to public;
select is((select (public.shop_receive_payment((s ->> 'business')::uuid, (select id from pid), 100, 'UPI', (select key from k)) ->> 'balance')::numeric from t),
  400::numeric, 'a UPI payment of Rs 100 leaves Rs 400');
select is((select (public.shop_receive_payment((s ->> 'business')::uuid, (select id from pid), 100, 'UPI', (select key from k)) ->> 'balance')::numeric from t),
  400::numeric, 'the same request sent again is not counted twice');

-- Another bill later: the oldest is cleared first.
select tests.logout();
select is((select pg_temp.bill(counter, (s ->> 'business')::uuid, (s ->> 'item')::uuid, 'Rahul', '9876543210', 5) ->> 'number' from t), 'INV-2', 'Rahul takes Rs 500 more');
select tests.logout();
select tests.login_as(counter) from t;
select is((select (public.shop_balances((s ->> 'business')::uuid) -> 0 ->> 'balance')::numeric from t), 900::numeric, 'he now owes Rs 900 over two bills');
select is((public.shop_receive_payment((select (s ->> 'business')::uuid from t), (select id from pid), 450, 'Cash', gen_random_uuid()) ->> 'balance')::numeric, 450::numeric, 'he pays Rs 450');
select tests.logout();
select tests.login_as(owner) from t;
select is((select status from public.bill_rows where number = 'INV-1' and business_id = (select (s ->> 'business')::uuid from t)), 'Paid', 'the oldest bill is closed first');
select is((select balance from public.bill_rows where number = 'INV-2' and business_id = (select (s ->> 'business')::uuid from t)), 450::numeric, 'the newer one has Rs 450 left');
select tests.logout();

-- He pays the rest and his balance is closed.
select tests.login_as(counter) from t;
select is((select (public.shop_receive_payment((s ->> 'business')::uuid, (select id from pid), 450, 'Bank', gen_random_uuid()) ->> 'balance')::numeric from t), 0::numeric, 'he pays the rest: balance 0');
select is((select jsonb_array_length(public.shop_balances((s ->> 'business')::uuid)) from t), 0, 'he is no longer on the list');
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 10, 'Cash', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  'P0001', 'This customer has no balance to pay', 'nothing more can be taken from a settled customer');
select tests.logout();

-- Other businesses cannot see or touch it.
select tests.login_as(other) from t;
select throws_ok(format($$select public.shop_balances(%L)$$, (select s ->> 'business' from t)), '42501', null, 'another shop cannot see the balances');
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 10, 'Cash', gen_random_uuid())$$, (select s ->> 'business' from t), (select id from pid)),
  '42501', null, 'or take a payment');
select tests.logout();
select tests.login_as(suite_owner) from t;
select throws_ok(format($$select public.shop_receive_payment(%L, %L, 10, 'Cash', gen_random_uuid())$$, (select suite ->> 'business' from t), (select id from pid)),
  'P0001', 'Customer payments are only for a medicine shop', 'a KARVEX business does not use it');
select tests.logout();

select * from finish();
rollback;
