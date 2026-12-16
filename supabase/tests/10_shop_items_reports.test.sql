-- KARVEX Shop: item size/pieces/barcode/batch/expiry, barcode lookups, and the day-by-day shop report.
begin;
select plan(20);

create temp table t as
select tests.create_user('shop-owner@test.local') as owner,
       tests.create_user('shop-counter@counter.karvex.in') as counter,
       tests.create_user('shop-other@test.local') as other;
grant all on t to public;
alter table t add column s jsonb, add column other_biz uuid;
update t set s = tests.seed_business(owner, 'Report Medical'),
             other_biz = (tests.seed_business(other, 'Other Medical') ->> 'business')::uuid;
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;

insert into public.expenses (business_id, date, description, amount, mode)
select (s ->> 'business')::uuid, '2026-06-15', 'Rent', 500, 'Cash' from t;

-- Items.
select tests.login_as(owner) from t;
select lives_ok(format($$update public.items set size = '100 ml', pieces = 10, barcode = '200000000017', batch = 'B12',
                          expiry = current_date + 30 where id = %L$$, (select s ->> 'item' from t)),
  'the owner can set size, pieces, barcode, batch and expiry');
select throws_ok(format($$insert into public.items (business_id, name, unit, barcode) values (%L, 'Copy', 'Nos', '200000000017')$$,
  (select s ->> 'business' from t)), '23505', null, 'a barcode is unique within the business');
select lives_ok(format($$insert into public.items (business_id, name, unit) values (%L, 'No code 1', 'Nos'), (%L, 'No code 2', 'Nos')$$,
  (select s ->> 'business' from t), (select s ->> 'business' from t)), 'many items can have no barcode');
select throws_ok(format($$update public.items set barcode = 'bad code<' where id = %L$$, (select s ->> 'item' from t)),
  '23514', null, 'a barcode with odd characters is refused');
select throws_ok(format($$update public.items set pieces = 0 where id = %L$$, (select s ->> 'item' from t)),
  '23514', null, 'pieces must be at least 1');
select throws_ok(format($$update public.items set size = repeat('x', 31) where id = %L$$, (select s ->> 'item' from t)),
  '23514', null, 'size is limited to 30 characters');

select is((public.list_items((select (s ->> 'business')::uuid from t), '200000000017') ->> 'count')::int, 1,
  'list_items finds an item by its barcode');
select is((public.list_items((select (s ->> 'business')::uuid from t), '') -> 'rows' -> 2 ->> 'size'), '100 ml',
  'list_items returns the size');
select is((public.list_items((select (s ->> 'business')::uuid from t), '') ->> 'expiring_count')::int, 1,
  'an item expiring within 60 days is listed');
select is((public.list_items((select (s ->> 'business')::uuid from t), '') -> 'expiring' -> 0 ->> 'batch'), 'B12',
  'with its batch');

-- Sales: 2 at 100 paid in cash, 1 at 100 paid by UPI, both without GST; a cash expense of 500.
select public.save_voucher((s ->> 'business')::uuid, null,
  jsonb_set(tests.sale((s ->> 'item')::uuid, 2, 100, gen_random_uuid(), 200), '{lines,0,gst_rate}', '0')) from t;
select public.save_voucher((s ->> 'business')::uuid, null,
  jsonb_set(jsonb_set(tests.sale((s ->> 'item')::uuid, 1, 100, gen_random_uuid(), 100), '{lines,0,gst_rate}', '0'),
            '{pay_mode}', '"UPI"')) from t;

create temp table r as select public.shop_report((s ->> 'business')::uuid, '2026-06-01', '2026-06-30') as j from t;
grant all on r to public;
select is((select (j ->> 'bills')::int from r), 2, 'the report counts the bills');
select is((select (j ->> 'sales')::numeric from r), 300::numeric, 'and the sales');
select is((select (j ->> 'cash_in')::numeric from r), 200::numeric, 'cash received');
select is((select (j ->> 'upi_in')::numeric from r), 100::numeric, 'UPI received');
select is((select (j ->> 'cash_in_hand')::numeric from r), -300::numeric, 'cash in hand is cash in less cash expenses');
select is((select (j ->> 'profit')::numeric from r), -380::numeric, 'profit is sales less cost of goods less expenses');
select is((select jsonb_array_length(j -> 'days') from r), 1, 'one row per day with activity');
select throws_ok(format($$select public.shop_report(%L, '2025-01-01', '2026-06-30')$$, (select s ->> 'business' from t)),
  '22023', null, 'a period longer than a year is refused');
select tests.logout();

-- Others.
select tests.login_as(other) from t;
select is((public.shop_report((select (s ->> 'business')::uuid from t), '2026-06-01', '2026-06-30') ->> 'bills')::int, 0,
  'another business sees nothing in the report');
select tests.logout();

select tests.login_as(counter) from t;
select is((select e ->> 'barcode' from jsonb_array_elements(public.counter_items((select (s ->> 'business')::uuid from t))) e
            where e ->> 'name' = 'Widget'), '200000000017',
  'a billing counter gets barcodes to scan');
select tests.logout();

select * from finish();
rollback;
