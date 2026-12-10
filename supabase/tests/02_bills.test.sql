-- Bills: exact GST arithmetic, invoice numbering, cancellation, request keys, stock and payments.
begin;
select plan(67);

create temp table t as select tests.create_user('owner@test.local') as owner;
grant all on t to public;
alter table t add column s jsonb, add column biz uuid, add column item uuid, add column customer uuid, add column supplier uuid;
update t set s = tests.seed_business(owner, 'Gamma Foods');
update t set biz = (s ->> 'business')::uuid, item = (s ->> 'item')::uuid, customer = (s ->> 'customer')::uuid, supplier = (s ->> 'supplier')::uuid;
select tests.login_as(owner) from t;

create temp table r (label text primary key, v jsonb);
grant all on r to public;

/* ---------- arithmetic ---------- */
insert into r select 'simple', public.save_voucher(biz, null, tests.sale(item, 3)) from t;
select results_eq(
  $$select subtotal, discount, taxable, gst, cgst, sgst, igst, round_off, total, number from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'simple')$$,
  $$values (300.00::numeric, 0.00::numeric, 300.00::numeric, 54.00::numeric, 27.00::numeric, 27.00::numeric, 0.00::numeric, 0.00::numeric, 354.00::numeric, 'INV-0001'::text)$$,
  '3 × ₹100 at 18% in the same state: ₹300 + CGST 27 + SGST 27 = ₹354');
select is((select stock from public.items where id = (select item from t)), 97.000::numeric, 'stock goes down by the quantity sold');
select is((select count(*) from public.stock_movements where voucher_id = (select (v ->> 'id')::uuid from r where label = 'simple') and change = -3 and balance_after = 97),
  1::bigint, 'the sale is recorded as a stock movement');

-- 1.333 × ₹99.99, 7.5% discount, 12% GST
insert into r select 'precise', public.save_voucher(biz, null, jsonb_build_object(
  'idempotency_key', gen_random_uuid(), 'kind', 'Sale', 'party_name', 'Customer One', 'date', '2026-06-16', 'place_of_supply', '27',
  'lines', jsonb_build_array(jsonb_build_object('item_id', item, 'qty', 1.333, 'price', 99.99, 'discount', 7.5, 'gst_rate', 12)),
  'total', 1, 'gst', 0)) from t;
select results_eq(
  $$select subtotal, discount, taxable, gst, round_off, total from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'precise')$$,
  $$values (133.29::numeric, 10.00::numeric, 123.29::numeric, 14.79::numeric, -0.08::numeric, 138.00::numeric)$$,
  'line amounts round to paise at each step and the total to the rupee; totals sent by the app are ignored');
select results_eq(
  $$select taxable, tax, amount from public.voucher_lines where voucher_id = (select (v ->> 'id')::uuid from r where label = 'precise')$$,
  $$values (123.29::numeric, 14.79::numeric, 138.08::numeric)$$,
  'per-line amounts are stored');

-- ₹0.10 at 5%: tax ₹0.005 rounds half away from zero to ₹0.01; CGST 0.01, SGST 0.00
insert into r select 'half', public.save_voucher(biz, null, tests.sale(item, 1, 0.10) || jsonb_build_object(
  'lines', jsonb_build_array(jsonb_build_object('item_id', item, 'qty', 1, 'price', 0.10, 'discount', 0, 'gst_rate', 5)))) from t;
select results_eq(
  $$select gst, cgst, sgst, total, round_off from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'half')$$,
  $$values (0.01::numeric, 0.01::numeric, 0.00::numeric, 0.00::numeric, -0.11::numeric)$$,
  'half a paisa rounds up; CGST + SGST always equals the GST');

insert into r select 'inter', public.save_voucher(biz, null, tests.sale(item, 1) || '{"place_of_supply": "29"}'::jsonb) from t;
select results_eq(
  $$select inter_state, igst, cgst, sgst from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'inter')$$,
  $$values (true, 18.00::numeric, 0.00::numeric, 0.00::numeric)$$,
  'a different place of supply charges IGST');

select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1.0001))$$, (select biz from t), (select item from t)),
  null, 'Quantity for Widget can have at most 3 decimal places', 'quantities are limited to 3 decimals');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1, 10.005))$$, (select biz from t), (select item from t)),
  null, 'Price for Widget can have at most 2 decimal places', 'prices are limited to 2 decimals');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 0))$$, (select biz from t), (select item from t)),
  null, 'Quantity for Widget must be more than 0', 'zero quantity is refused');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1, -5))$$, (select biz from t), (select item from t)),
  null, 'Price for Widget cannot be negative', 'negative prices are refused');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('item_id', %L, 'qty', 'abc', 'price', 1))))$$, (select biz from t), (select item from t), (select item from t)),
  null, 'Quantity is not a valid number', 'non-numbers are refused with a clear message');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) - 'idempotency_key')$$, (select biz from t), (select item from t)),
  null, 'This request has no request key. Refresh the page and try again.', 'saves without a request key are refused');

/* ---------- stored totals must match lines ---------- */
set constraints all immediate;
select tests.logout();
select throws_ok(format($$update public.vouchers set subtotal = subtotal + 1, taxable = taxable + 1, total = total + 1 where id = %L$$,
  (select v ->> 'id' from r where label = 'simple')), '23514', null, 'even the database owner cannot store totals that disagree with the lines');
select throws_ok(format($$update public.vouchers set total = total + 5 where id = %L$$,
  (select v ->> 'id' from r where label = 'simple')), '23514', null, 'a total that is not taxable + GST + round off is refused');
set constraints all deferred;
select tests.login_as(owner) from t;

/* ---------- invoice numbers ---------- */
select is((select v ->> 'number' from r where label = 'inter'), 'INV-0004', 'numbers run in order: INV-0001 … INV-0004');
select lives_ok(format($$select public.cancel_voucher(%L, %L, 'Wrong customer')$$, (select biz from t), (select v ->> 'id' from r where label = 'inter')),
  'a bill can be cancelled');
insert into r select 'after_cancel', public.save_voucher(biz, null, tests.sale(item, 1)) from t;
select is((select v ->> 'number' from r where label = 'after_cancel'), 'INV-0005', 'a cancelled number is never handed out again');
select is((select count(*) from public.vouchers where number = 'INV-0004'), 1::bigint, 'the cancelled bill stays on record');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || '{"number": "INV-0004"}'::jsonb)$$, (select biz from t), (select item from t)),
  '23505', 'Invoice number INV-0004 is already used in this financial year', 'a cancelled number cannot be typed in again');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || '{"number": "inv-0001"}'::jsonb)$$, (select biz from t), (select item from t)),
  '23505', null, 'numbers are unique regardless of letter case');

insert into r select 'next_fy', public.save_voucher(biz, null, tests.sale(item, 1) || '{"date": "2027-04-01"}'::jsonb) from t;
select is((select v ->> 'number' from r where label = 'next_fy'), 'INV-0001', 'a new financial year (from 1 April) starts a new series');
insert into r select 'prev_fy', public.save_voucher(biz, null, tests.sale(item, 1) || '{"date": "2027-03-31"}'::jsonb) from t;
select is((select v ->> 'number' from r where label = 'prev_fy'), 'INV-0006', '31 March still belongs to the earlier financial year');

select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || '{"number": "INV 99"}'::jsonb)$$, (select biz from t), (select item from t)),
  null, 'Invoice number can have at most 16 characters: letters, digits, "-" and "/"', 'spaces are not allowed in invoice numbers');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || '{"number": "ABCDEFGHIJ-123456"}'::jsonb)$$, (select biz from t), (select item from t)),
  null, 'Invoice number can have at most 16 characters: letters, digits, "-" and "/"', 'invoice numbers are at most 16 characters');
select lives_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1) || '{"number": "KX/26-27/0100"}'::jsonb)$$, (select biz from t), (select item from t)),
  'a typed number with "/" and "-" is accepted');
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 1) || '{"number": "INV-9999"}'::jsonb)$$,
  (select biz from t), (select v ->> 'id' from r where label = 'simple'), (select item from t)),
  null, 'An invoice number cannot be changed after the invoice is saved', 'a saved invoice keeps its number');
select throws_ok($$update public.businesses set sale_prefix = 'INVOICE-NUMBER-' where true$$, '23514', null, 'prefixes longer than 10 characters are refused');

/* ---------- request keys (retries and double clicks) ---------- */
insert into r select 'key', jsonb_build_object('k', gen_random_uuid());
insert into r select 'first', public.save_voucher(biz, null, tests.sale(item, 1, 100, (select (v ->> 'k')::uuid from r where label = 'key'))) from t;
insert into r select 'retry', public.save_voucher(biz, null, tests.sale(item, 1, 100, (select (v ->> 'k')::uuid from r where label = 'key'))) from t;
select is((select v from r where label = 'retry'), (select v from r where label = 'first'), 'a repeated request returns the first result');
select is((select count(*) from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'first')), 1::bigint, 'and saves only one bill');
select is((select count(*) from public.stock_movements where voucher_id = (select (v ->> 'id')::uuid from r where label = 'first')), 1::bigint, 'and moves stock only once');
select throws_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', %L, 'date', '2026-06-15', 'description', 'x', 'amount', 1, 'mode', 'Cash'))$$,
  (select biz from t), (select v ->> 'k' from r where label = 'key')),
  null, 'This request key was already used for something else. Refresh the page and try again.', 'a key cannot be reused for a different action');

/* ---------- failed saves change nothing ---------- */
select tests.logout();
create temp table before_fail as
select (select stock from public.items where id = (select item from t)) as stock,
       (select count(*) from public.vouchers) as bills,
       (select last_seq from public.voucher_counters where business_id = (select biz from t) and kind = 'Sale' and fy = 2026) as seq;
grant select on before_fail to public;
select tests.login_as(owner) from t;
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 5000))$$, (select biz from t), (select item from t)),
  '23514', null, 'selling more than in stock is refused');
select is((select stock from public.items where id = (select item from t)), (select stock from before_fail), 'stock is unchanged after a refused bill');
select is((select count(*) from public.vouchers), (select bills from before_fail), 'no bill is left behind');
select tests.logout();
select is((select last_seq from public.voucher_counters where business_id = (select biz from t) and kind = 'Sale' and fy = 2026),
  (select seq from before_fail), 'the invoice counter is unchanged, so no number is skipped');
select tests.login_as(owner) from t;

/* ---------- edits ---------- */
select lives_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 2))$$, (select biz from t), (select v ->> 'id' from r where label = 'simple'), (select item from t)),
  'a bill can be edited');
select is((select count(*) from public.stock_movements where voucher_id = (select (v ->> 'id')::uuid from r where label = 'simple') and kind = 'Sale edited' and change = 1),
  1::bigint, 'reducing 3 → 2 puts 1 back in stock, recorded as an edit');
select is((select total from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'simple')), 236.00::numeric, 'the edited total is recalculated');

/* ---------- payments ---------- */
insert into r select 'paid_bill', public.save_voucher(biz, null, tests.sale(item, 1, 100, gen_random_uuid(), 50)) from t;
select is((select amount from public.payments where voucher_id = (select (v ->> 'id')::uuid from r where label = 'paid_bill') and auto), 50.00::numeric,
  'amount paid on the bill is recorded as a payment');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'voucher_id', %L, 'date', '2026-06-15', 'amount', 69, 'mode', 'UPI'))$$,
  (select biz from t), (select customer from t), (select v ->> 'id' from r where label = 'paid_bill')),
  null, 'Only ₹68.00 is due on INV-0008', 'paying more than is due on a bill is refused');
insert into r select 'pay2', jsonb_build_object('id', public.save_payment(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', customer,
  'voucher_id', (select v ->> 'id' from r where label = 'paid_bill'), 'date', '2026-06-15', 'amount', 20, 'mode', 'UPI'))) from t;
select is((select sum(amount) from public.payments where voucher_id = (select (v ->> 'id')::uuid from r where label = 'paid_bill') and status = 'Active'),
  70.00::numeric, 'part payments add up');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'date', '2026-06-15', 'amount', 0.001, 'mode', 'UPI'))$$,
  (select biz from t), (select customer from t)), null, 'Amount can have at most 2 decimal places', 'payments are limited to 2 decimals');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'date', '2026-06-15', 'amount', 10, 'mode', 'Cash'))$$,
  (select biz from t), (select supplier from t)), null, 'Select a customer', 'a payment in must come from a customer');

/* ---------- cancellation ---------- */
select lives_ok(format($$select public.cancel_voucher(%L, %L, 'Duplicate')$$, (select biz from t), (select v ->> 'id' from r where label = 'paid_bill')),
  'a part-paid bill can be cancelled');
select results_eq(format($$select status, cancel_reason, cancelled_at is not null from public.vouchers where id = %L$$, (select v ->> 'id' from r where label = 'paid_bill')),
  $$values ('Cancelled'::text, 'Duplicate'::text, true)$$, 'cancellation is recorded with reason and time');
select is((select status from public.payments where voucher_id = (select (v ->> 'id')::uuid from r where label = 'paid_bill') and auto), 'Cancelled',
  'the amount paid on the bill itself is cancelled with it');
select results_eq(format($$select status, voucher_id from public.payments where id = %L$$, (select v ->> 'id' from r where label = 'pay2')),
  $$values ('Active'::text, null::uuid)$$, 'a separate payment stays on the customer''s account');
select is((select count(*) from public.stock_movements where voucher_id = (select (v ->> 'id')::uuid from r where label = 'paid_bill') and kind = 'Sale cancelled' and change = 1),
  1::bigint, 'stock comes back, recorded as a cancellation');
select lives_ok(format($$select public.cancel_voucher(%L, %L, 'again')$$, (select biz from t), (select v ->> 'id' from r where label = 'paid_bill')),
  'cancelling twice is harmless');
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 1))$$, (select biz from t), (select v ->> 'id' from r where label = 'paid_bill'), (select item from t)),
  null, 'Cancelled bills cannot be changed', 'a cancelled bill cannot be edited');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'voucher_id', %L, 'date', '2026-06-15', 'amount', 1, 'mode', 'UPI'))$$,
  (select biz from t), (select customer from t), (select v ->> 'id' from r where label = 'paid_bill')),
  null, 'Bill INV-0008 is cancelled', 'payments cannot be recorded against a cancelled bill');
select lives_ok(format($$select public.cancel_payment(%L, %L, 'Bounced cheque')$$, (select biz from t), (select v ->> 'id' from r where label = 'pay2')),
  'a payment can be cancelled');
select throws_ok(format($$select public.save_payment(%L, %L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'date', '2026-06-15', 'amount', 5, 'mode', 'Cash'))$$,
  (select biz from t), (select v ->> 'id' from r where label = 'pay2'), (select customer from t)),
  null, 'Cancelled payments cannot be changed', 'a cancelled payment cannot be edited');

-- A purchase whose stock has already been sold cannot be cancelled.
insert into r select 'purchase', public.save_voucher(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Purchase',
  'party_name', 'Supplier One', 'number', 'SUP/778', 'date', '2026-06-20', 'place_of_supply', '27',
  'lines', jsonb_build_array(jsonb_build_object('item_id', item, 'qty', 5, 'price', 60, 'discount', 0, 'gst_rate', 18)))) from t;
select public.save_voucher(biz, null, tests.sale(item, (select stock from public.items where id = item))) from t;
select throws_ok(format($$select public.cancel_voucher(%L, %L, 'x')$$, (select biz from t), (select v ->> 'id' from r where label = 'purchase')),
  '23514', null, 'a purchase whose goods were sold cannot be cancelled');
select throws_ok(format($$select public.save_voucher(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Purchase',
  'party_name', 'Supplier One', 'number', 'sup/778', 'date', '2026-06-21', 'place_of_supply', '27',
  'lines', jsonb_build_array(jsonb_build_object('item_id', %L, 'qty', 1, 'price', 60, 'discount', 0, 'gst_rate', 18))))$$, (select biz from t), (select item from t)),
  '23505', null, 'the same supplier bill number cannot be entered twice in a year');

/* ---------- expenses ---------- */
insert into r select 'exp', jsonb_build_object('id', public.save_expense(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(),
  'date', '2026-06-15', 'category', 'Rent', 'description', 'June rent', 'amount', 15000, 'mode', 'Bank'))) from t;
select lives_ok(format($$select public.cancel_expense(%L, %L, 'Entered twice')$$, (select biz from t), (select v ->> 'id' from r where label = 'exp')),
  'an expense can be cancelled');
select is((select status from public.expenses where id = (select (v ->> 'id')::uuid from r where label = 'exp')), 'Cancelled', 'and stays on record');
select throws_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15', 'description', 'x', 'amount', -1, 'mode', 'Cash'))$$,
  (select biz from t)), null, 'Amount must be greater than zero', 'negative expenses are refused');

/* ---------- stock adjustments ---------- */
insert into r select 'adj', public.adjust_stock(biz, item, 4.5, 'Counted on shelf', (select gen_random_uuid())) from t;
select is((select (v ->> 'stock')::numeric from r where label = 'adj'), (select stock from public.items where id = (select item from t)), 'adjustment returns the new stock');
select is((select count(*) from public.stock_movements where kind = 'Adjustment' and reason = 'Counted on shelf' and change = 4.5 and created_by = (select owner from t)),
  1::bigint, 'adjustment is recorded with quantity, reason and user');
select throws_ok(format($$select public.adjust_stock(%L, %L, -1000, 'Lost', gen_random_uuid())$$, (select biz from t), (select item from t)),
  '23514', null, 'stock cannot be adjusted below zero');
select throws_ok(format($$select public.adjust_stock(%L, %L, 1, '  ', gen_random_uuid())$$, (select biz from t), (select item from t)),
  null, 'Enter a reason for the adjustment', 'an adjustment needs a reason');

/* ---------- numbering past 9999 ---------- */
-- lpad(10000, 4) is "1000": with INV-1000 taken this used to loop forever.
select tests.logout();
update public.vouchers set number = 'INV-1000' where id = (select (v ->> 'id')::uuid from r where label = 'precise');
update public.voucher_counters set last_seq = 9998 where business_id = (select biz from t) and kind = 'Sale' and fy = 2026;
select tests.login_as(owner) from t;
set local statement_timeout = '10s';
insert into r select 'n9999', public.save_voucher(biz, null, tests.sale(item, 1)) from t;
insert into r select 'n10000', public.save_voucher(biz, null, tests.sale(item, 1)) from t;
reset statement_timeout;
select is((select v ->> 'number' from r where label = 'n9999'), 'INV-9999', 'invoice 9999 keeps the 4-digit padding');
select is((select v ->> 'number' from r where label = 'n10000'), 'INV-10000', 'invoice 10000 is written in full and does not hang');
select is((select count(*) from public.vouchers where number = 'INV-10000'), 1::bigint, 'and is saved once');

/* ---------- items created with opening stock ---------- */
insert into public.items (business_id, name, stock) select biz, 'Opening Thing', 12 from t;
select is((select count(*) from public.stock_movements m join public.items i on i.id = m.item_id where i.name = 'Opening Thing' and m.kind = 'Opening' and m.change = 12),
  1::bigint, 'opening stock is recorded as the first movement');

select tests.logout();
select * from finish();
rollback;
