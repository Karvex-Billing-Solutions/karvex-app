-- Server-side lists and reports: bill status, ledger balances, profit & loss, GST, isolation.
begin;
select plan(30);

create temp table t as select tests.create_user('rep-owner@test.local') as owner, tests.create_user('rep-other@test.local') as other;
grant all on t to public;
alter table t add column s jsonb, add column biz uuid, add column item uuid, add column customer uuid, add column supplier uuid;
update t set s = tests.seed_business(owner, 'Delta Mart');
update t set biz = (s ->> 'business')::uuid, item = (s ->> 'item')::uuid, customer = (s ->> 'customer')::uuid, supplier = (s ->> 'supplier')::uuid;
update public.parties set opening_balance = 500 where id = (select customer from t);
select tests.seed_business(other, 'Other Co') from t;

create temp table r (label text primary key, v jsonb);
grant all on r to public;
select tests.login_as(owner) from t;

-- Purchase 5 × ₹60 + 18% = ₹354
select public.save_voucher(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'Purchase', 'party_name', 'Supplier One',
  'number', 'S-1', 'date', '2026-06-05', 'place_of_supply', '27',
  'lines', jsonb_build_array(jsonb_build_object('item_id', item, 'qty', 5, 'price', 60, 'discount', 0, 'gst_rate', 18)))) from t;
-- Sale A: 2 × ₹100 = ₹236, ₹50 paid on the bill, due 20 June (overdue)
insert into r select 'A', public.save_voucher(biz, null, tests.sale(item, 2, 100, gen_random_uuid(), 50) || '{"date": "2026-06-10", "due_date": "2026-06-20"}') from t;
-- Sale B: ₹118, paid in full
insert into r select 'B', public.save_voucher(biz, null, tests.sale(item, 1, 100, gen_random_uuid(), 118) || '{"date": "2026-06-12"}') from t;
-- Sale C: cancelled
insert into r select 'C', public.save_voucher(biz, null, tests.sale(item, 1, 100, gen_random_uuid(), 118) || '{"date": "2026-06-13"}') from t;
select public.cancel_voucher(biz, (select (v ->> 'id')::uuid from r where label = 'C'), 'Test') from t;
-- ₹30 received on account; rent ₹1,000; a cancelled expense of ₹200
select public.save_payment(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', customer, 'date', '2026-06-14', 'amount', 30, 'mode', 'UPI')) from t;
select public.save_expense(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15', 'category', 'Rent', 'description', 'Shop rent', 'amount', 1000, 'mode', 'Bank')) from t;
insert into r select 'E2', jsonb_build_object('id', public.save_expense(biz, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-16', 'category', 'Misc', 'description', 'Mistake', 'amount', 200, 'mode', 'Cash'))) from t;
select public.cancel_expense(biz, (select (v ->> 'id')::uuid from r where label = 'E2'), 'Typo') from t;

/* ---------- bills ---------- */
insert into r select 'sales', public.list_bills(biz, 'Sale') from t;
select is((select (v ->> 'count')::int from r where label = 'sales'), 3, 'the sales list includes the cancelled bill');
select is((select (v ->> 'active_count')::int from r where label = 'sales'), 2, 'two bills are active');
select is((select v -> 'totals' ->> 'total' from r where label = 'sales')::numeric, 354.00, 'cancelled bills are left out of the total');
select is((select v -> 'totals' ->> 'paid' from r where label = 'sales')::numeric, 168.00, 'amount received across active bills');
select is((select v -> 'totals' ->> 'due' from r where label = 'sales')::numeric, 186.00, 'amount still due');
select is((select string_agg(x ->> 'number' || ':' || (x ->> 'status'), ',' order by x ->> 'number') from r, jsonb_array_elements(v -> 'rows') x where label = 'sales'),
  'INV-0001:Overdue,INV-0002:Paid,INV-0003:Cancelled', 'each bill has the right status');
select is((public.list_bills((select biz from t), 'Sale', '', 'Overdue') ->> 'count')::int, 1, 'filtering by status');
select is((public.list_bills((select biz from t), 'Sale', 'inv-0002') ->> 'count')::int, 1, 'searching by number, any case');
select is((public.list_bills((select biz from t), 'Sale', '%') ->> 'count')::int, 0, '"%" is searched for literally');
select is(jsonb_array_length(public.list_bills((select biz from t), 'Sale', '', 'All', null, null, 2, 0) -> 'rows'), 2, 'pages hold the requested number of rows');
select is(public.list_bills((select biz from t), 'Sale', '', 'All', null, null, 2, 2) -> 'rows' -> 0 ->> 'number', 'INV-0001', 'the second page continues where the first ended');
select is((public.get_bill((select biz from t), (select (v ->> 'id')::uuid from r where label = 'A')) -> 'auto_payment' ->> 'amount')::numeric, 50.00,
  'a bill''s details include what was paid on it');
select is(jsonb_array_length(public.open_bills((select biz from t), (select customer from t))), 1, 'only the overdue bill is still open for payments');

/* ---------- ledger ---------- */
select is((select (x ->> 'balance')::numeric from jsonb_array_elements(public.list_parties((select biz from t), 'Customer') -> 'rows') x),
  656.00::numeric, 'customer balance = opening 500 + billed 354 − received 198');
select is((public.balances_summary((select biz from t)) ->> 'receivable')::numeric, 656.00, 'total to receive');
select is((public.balances_summary((select biz from t)) ->> 'payable')::numeric, 354.00, 'total to pay');
insert into r select 'stmt', public.party_statement(biz, customer) from t;
select is((select jsonb_array_length(v -> 'rows') from r where label = 'stmt'), 5, 'statement lists 2 bills and 3 payments, without the cancelled bill');
select is((select (v -> 'rows' -> -1 ->> 'balance')::numeric from r where label = 'stmt'), 656.00, 'running balance ends at the party balance');

/* ---------- profit & loss and GST ---------- */
insert into r select 'pnl', public.pnl(biz, '2026-06-01', '2026-06-30') from t;
select results_eq(
  $$select (v ->> 'revenue')::numeric, (v ->> 'cogs')::numeric, (v ->> 'grossProfit')::numeric, (v ->> 'operatingExpenses')::numeric,
           (v ->> 'netProfit')::numeric, (v ->> 'gstOut')::numeric, (v ->> 'gstIn')::numeric, (v ->> 'salesCount')::int from r where label = 'pnl'$$,
  $$values (300.00::numeric, 180.00::numeric, 120.00::numeric, 1000.00::numeric, -880.00::numeric, 54.00::numeric, 54.00::numeric, 2)$$,
  'P&L: revenue 300 − cost of goods 180 − expenses 1,000 = −880; GST 54 out, 54 in');
select is((public.pnl((select biz from t), '2026-07-01', '2026-07-31') ->> 'revenue')::numeric, 0::numeric, 'nothing outside the date range is counted');
select results_eq(
  $$select (x ->> 'rate')::numeric, (x ->> 'taxable')::numeric, (x ->> 'cgst')::numeric, (x ->> 'sgst')::numeric, (x ->> 'igst')::numeric
      from jsonb_array_elements(public.gst_summary((select biz from t), 'Sale', '2026-06-01', '2026-06-30')) x$$,
  $$values (18.00::numeric, 300.00::numeric, 27.00::numeric, 27.00::numeric, 0.00::numeric)$$,
  'GST summary by rate');
select is((public.pnl_series((select biz from t), '2026-01-01', '2026-12-31', 'month') -> 0 ->> 'revenue')::numeric, 300.00, 'monthly chart data');

/* ---------- payments, expenses, items ---------- */
select is((public.list_payments((select biz from t), 'In') ->> 'total')::numeric, 198.00, 'received: 50 + 118 + 30 (the cancelled bill''s payment excluded)');
select is((public.list_expenses((select biz from t)) ->> 'total')::numeric, 1000.00, 'cancelled expenses are left out');
select is((public.list_items((select biz from t)) ->> 'all_count')::int, 1, 'items list');
select is((public.dashboard_summary((select biz from t)) ->> 'overdueAmount')::numeric, 186.00, 'dashboard overdue amount');

/* ---------- running "paid" figure ---------- */
select public.cancel_payment(biz, (select id from public.payments where voucher_id = (select (v ->> 'id')::uuid from r where label = 'A') and auto), 'x') from t;
select is((select paid from public.vouchers where id = (select (v ->> 'id')::uuid from r where label = 'A')), 0.00::numeric, 'cancelling a payment updates the bill''s paid amount');
select is((select count(*) from public.audit_log where table_name = 'vouchers' and action = 'UPDATE' and record_id = (select (v ->> 'id')::uuid from r where label = 'A')),
  0::bigint, 'that derived figure does not clutter the audit log');

/* ---------- isolation ---------- */
select tests.login_as(other) from t;
select is((public.list_bills((select biz from t), 'Sale') ->> 'count')::int, 0, 'another business''s user gets nothing from the bill list');
select is(public.party_statement((select biz from t), (select customer from t)) -> 'rows', '[]'::jsonb, 'or from a statement');

select tests.logout();
select * from finish();
rollback;
