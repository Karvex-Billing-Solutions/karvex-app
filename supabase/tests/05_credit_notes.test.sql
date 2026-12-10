-- Credit notes against sales invoices, and party statements read page by page.
begin;
select plan(49);

create temp table t (k text primary key, id uuid);
grant all on t to public;
create temp table r (label text primary key, v jsonb);
grant all on r to public;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from t where k = p $$;
grant execute on function pg_temp.id(text) to public;
create function pg_temp.v(p text) returns jsonb language sql as $$ select v from r where label = p $$;
grant execute on function pg_temp.v(text) to public;
-- A credit note payload: lines given as [[invoice_line, qty, price-or-null], ...].
create function pg_temp.cn(p_voucher text, p_restock boolean, p_lines jsonb, p_date text default '2026-06-20', p_key uuid default gen_random_uuid())
returns jsonb language sql as $$
  select jsonb_build_object('idempotency_key', p_key, 'voucher_id', p_voucher, 'date', p_date, 'reason', 'Goods returned',
    'restock', p_restock, 'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('invoice_line', e -> 0, 'qty', e -> 1,
      'price', case when jsonb_typeof(e -> 2) = 'number' then e -> 2 end))) from jsonb_array_elements(p_lines) e))
$$;
grant execute on function pg_temp.cn(text, boolean, jsonb, text, uuid) to public;

insert into t values ('owner', tests.create_user('cn-owner@test.local')), ('accountant', tests.create_user('cn-acct@test.local')),
  ('other', tests.create_user('cn-other@test.local'));
insert into r select 'seed', tests.seed_business(pg_temp.id('owner'), 'Credit Co');
insert into t select 'biz', (pg_temp.v('seed') ->> 'business')::uuid;
insert into t select 'item', (pg_temp.v('seed') ->> 'item')::uuid;
insert into t select 'customer', (pg_temp.v('seed') ->> 'customer')::uuid;
insert into public.business_members (business_id, user_id, role) values (pg_temp.id('biz'), pg_temp.id('accountant'), 'accountant');
select tests.seed_business(pg_temp.id('other'), 'Other Co');

/* ---------- a return of goods ---------- */
select tests.login_as(pg_temp.id('owner'));
-- 5 × ₹100 at 18%, same state: taxable 500, GST 90, total 590. Stock 100 → 95. Cost ₹60 a unit.
insert into r select 'inv', public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 5));
insert into t select 'inv', (pg_temp.v('inv') ->> 'id')::uuid;
insert into r select 'cn1', public.save_credit_note(pg_temp.id('biz'), pg_temp.cn(pg_temp.id('inv')::text, true, '[[1, 2, null]]', '2026-06-20',
  '00000000-0000-0000-0000-0000000000c1'));
select is(pg_temp.v('cn1') ->> 'number', 'CN-0001', 'credit notes are numbered CN-0001, CN-0002, … per financial year');
select results_eq(format($$select taxable, cgst, sgst, igst, gst, total from public.credit_notes where id = %L$$, pg_temp.v('cn1') ->> 'id'),
  $$values (200.00::numeric, 18.00::numeric, 18.00::numeric, 0.00::numeric, 36.00::numeric, 236.00::numeric)$$,
  '2 returned at the invoice rate: taxable 200, CGST 18, SGST 18, total 236');
select is((select stock from public.items where id = pg_temp.id('item')), 97.000::numeric, 'returned goods go back into stock');
select is((select count(*) from public.stock_movements where kind = 'Credit note' and change = 2 and reason = 'CN-0001'), 1::bigint,
  'the return is a stock movement');
select results_eq(format($$select total, credited, paid, balance, status from public.bill_rows where id = %L$$, pg_temp.id('inv')),
  $$values (590.00::numeric, 236.00::numeric, 0::numeric, 354.00::numeric, 'Unpaid'::text)$$,
  'the invoice is unchanged; only its balance due falls by the credit note');
select is((select balance from public.party_balance_rows where id = pg_temp.id('customer')), 354.00::numeric, 'the customer owes 590 − 236');

-- Same request again: same note, nothing applied twice.
insert into r select 'cn1b', public.save_credit_note(pg_temp.id('biz'), pg_temp.cn(pg_temp.id('inv')::text, true, '[[1, 2, null]]', '2026-06-20',
  '00000000-0000-0000-0000-0000000000c1'));
select is(pg_temp.v('cn1b') ->> 'id', pg_temp.v('cn1') ->> 'id', 'a retried request returns the same credit note');
select is((select stock from public.items where id = pg_temp.id('item')), 97.000::numeric, 'and does not return stock twice');

/* ---------- the issued invoice is preserved ---------- */
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 4))$$, pg_temp.id('biz'), pg_temp.id('inv'), pg_temp.id('item')),
  '23514', null, 'an invoice with a credit note cannot be edited');
select throws_ok(format($$select public.cancel_voucher(%L, %L, 'x')$$, pg_temp.id('biz'), pg_temp.id('inv')),
  '23514', null, 'or cancelled');
select throws_ok(format($$update public.credit_notes set total = 1 where id = %L$$, pg_temp.v('cn1') ->> 'id'), '42501', null,
  'credit notes cannot be changed directly');
select throws_ok(format($$delete from public.credit_notes where id = %L$$, pg_temp.v('cn1') ->> 'id'), '42501', null,
  'or deleted');

/* ---------- limits ---------- */
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 4, null]]'))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'Credit for Widget would be more than invoiced (taxable ₹500.00 charged)', 'cannot credit more than was charged on a line');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 1, 150]]'))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'Rate for Widget cannot be more than the invoice rate (₹100.00)', 'the rate cannot exceed the invoice rate');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[9, 1, null]]'))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'An item on this credit note is not on the invoice', 'only lines of the invoice can be credited');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 1, null]]', '2026-06-01'))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'The credit note cannot be dated before invoice INV-0001', 'a credit note cannot predate its invoice');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 1, null]]', %L))$$, pg_temp.id('biz'), pg_temp.id('inv'),
  (current_date + 5)::text), null, 'The credit note cannot be dated in the future', 'or be dated in the future');
select throws_ok(format($$select public.save_credit_note(%L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'voucher_id', %L,
  'date', '2026-06-20', 'reason', ' ', 'restock', true, 'lines', '[{"invoice_line": 1, "qty": 1}]'::jsonb))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'Enter the reason for the credit note', 'a reason is required');

/* ---------- a price reduction, no goods returned ---------- */
-- ₹10 off on 3 units: taxable 30, GST 5.40, exact 35.40 → 35 (round-off −0.40). Stock unchanged.
insert into r select 'cn2', public.save_credit_note(pg_temp.id('biz'), pg_temp.cn(pg_temp.id('inv')::text, false, '[[1, 3, 10]]'));
select results_eq(format($$select number, taxable, gst, round_off, total from public.credit_notes where id = %L$$, pg_temp.v('cn2') ->> 'id'),
  $$values ('CN-0002'::text, 30.00::numeric, 5.40::numeric, -0.40::numeric, 35.00::numeric)$$, 'a price reduction is credited at the reduced amount');
select is((select stock from public.items where id = pg_temp.id('item')), 97.000::numeric, 'a price reduction does not change stock');
-- Returned quantity limit: 2 returned + 4 more > 5 sold (value is still within the charged 500 − 230 = 270).
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 4, 50]]'))$$, pg_temp.id('biz'), pg_temp.id('inv')),
  null, 'Returned quantity of Widget would be more than sold (5.000 Nos)', 'returned quantity cannot exceed quantity sold');

/* ---------- payments, reports and the ledger ---------- */
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In',
  'party_id', %L, 'date', '2026-06-21', 'amount', 320, 'mode', 'UPI', 'voucher_id', %L))$$, pg_temp.id('biz'), pg_temp.id('customer'), pg_temp.id('inv')),
  null, 'Only ₹319.00 is due on INV-0001', 'payments against the invoice are limited to what is left after credit notes');
select lives_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In',
  'party_id', %L, 'date', '2026-06-21', 'amount', 319, 'mode', 'UPI', 'voucher_id', %L))$$, pg_temp.id('biz'), pg_temp.id('customer'), pg_temp.id('inv')),
  'the remaining 319 can be received');
select is((select status from public.bill_rows where id = pg_temp.id('inv')), 'Paid', 'the invoice is then settled');
select results_eq(format($$select (j ->> 'revenue')::numeric, (j ->> 'cogs')::numeric, (j ->> 'gstOut')::numeric, (j ->> 'salesTotal')::numeric
  from (select public.pnl(%L, '2026-04-01', '2027-03-31') as j) x$$, pg_temp.id('biz')),
  $$values (270.00::numeric, 180.00::numeric, 48.60::numeric, 319.00::numeric)$$,
  'P&L: revenue 500 − 200 − 30, cost of goods 300 − 2 returned × 60, output GST 90 − 36 − 5.40');
select results_eq(format($$select (e ->> 'rate')::numeric, (e ->> 'taxable')::numeric, (e ->> 'cgst')::numeric, (e ->> 'sgst')::numeric
  from jsonb_array_elements(public.gst_summary(%L, 'Sale', '2026-04-01', '2027-03-31')) e$$, pg_temp.id('biz')),
  $$values (18.00::numeric, 270.00::numeric, 24.30::numeric, 24.30::numeric)$$, 'GST summary nets credit notes by rate');
select is((select sum((e ->> 'revenue')::numeric) from jsonb_array_elements(public.pnl_series(pg_temp.id('biz'), '2026-04-01', '2027-03-31', 'month')) e),
  270.00::numeric, 'the monthly chart agrees with the P&L');
select is((public.party_statement(pg_temp.id('biz'), pg_temp.id('customer')) ->> 'closing')::numeric, 0.00::numeric,
  'the ledger closes at 590 − 236 − 35 − 319 = 0');
select is((select count(*) from jsonb_array_elements(public.party_statement(pg_temp.id('biz'), pg_temp.id('customer')) -> 'rows') e
  where e ->> 'type' = 'Credit note'), 2::bigint, 'credit notes appear in the customer''s ledger');

/* ---------- cancelling a credit note ---------- */
select throws_ok(format($$select public.cancel_credit_note(%L, %L, '')$$, pg_temp.id('biz'), pg_temp.v('cn1') ->> 'id'), null,
  'Enter a reason for cancelling', 'cancelling needs a reason');
select lives_ok(format($$select public.cancel_credit_note(%L, %L, 'Issued by mistake')$$, pg_temp.id('biz'), pg_temp.v('cn1') ->> 'id'),
  'a credit note can be cancelled');
select is((select stock from public.items where id = pg_temp.id('item')), 95.000::numeric, 'cancelling takes the returned stock out again');
select is((select credited from public.vouchers where id = pg_temp.id('inv')), 35.00::numeric, 'and restores the invoice''s balance');
select throws_ok(format($$select public.save_voucher(%L, %L, tests.sale(%L, 4))$$, pg_temp.id('biz'), pg_temp.id('inv'), pg_temp.id('item')),
  '23514', null, 'the invoice stays locked while another credit note is active');
select public.cancel_credit_note(pg_temp.id('biz'), (pg_temp.v('cn2') ->> 'id')::uuid, 'Wrong amount');
select lives_ok(format($$select public.cancel_voucher(%L, %L, 'Order cancelled')$$, pg_temp.id('biz'), pg_temp.id('inv')),
  'with no active credit notes the invoice can be cancelled again');
insert into r select 'inv2', public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 1));
insert into r select 'cn3', public.save_credit_note(pg_temp.id('biz'), pg_temp.cn(pg_temp.v('inv2') ->> 'id', true, '[[1, 1, null]]'));
select is(pg_temp.v('cn3') ->> 'number', 'CN-0003', 'numbers of cancelled credit notes are not reused');
select is((select count(*) from public.credit_notes where status = 'Cancelled'), 2::bigint, 'cancelled credit notes stay on record');
select is((public.list_credit_notes(pg_temp.id('biz')) ->> 'count')::int, 3, 'all credit notes are listed');
select is(public.get_credit_note(pg_temp.id('biz'), (pg_temp.v('cn3') ->> 'id')::uuid) ->> 'invoice_number',
  pg_temp.v('inv2') ->> 'number', 'a credit note shows the invoice it is against');
select tests.logout();

/* ---------- who may issue them ---------- */
select tests.login_as(pg_temp.id('accountant'));
select is((public.list_credit_notes(pg_temp.id('biz')) ->> 'count')::int, 3, 'an accountant can see credit notes');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 1, null]]'))$$, pg_temp.id('biz'), pg_temp.v('inv2') ->> 'id'),
  '42501', null, 'but cannot issue them');
select tests.logout();
select tests.login_as(pg_temp.id('other'));
select is((select count(*) from public.credit_notes), 0::bigint, 'another business cannot see these credit notes');
select throws_ok(format($$select public.save_credit_note(%L, pg_temp.cn(%L, true, '[[1, 1, null]]'))$$, pg_temp.id('biz'), pg_temp.v('inv2') ->> 'id'),
  '42501', null, 'or issue one against this business''s invoice');
select tests.logout();

/* ---------- statement pages ---------- */
-- A customer with an opening balance of 1000 and five invoices of 118 (1 × ₹100 + 18%).
insert into public.parties (business_id, name, type, opening_balance) values (pg_temp.id('biz'), 'Paged Customer', 'Customer', 1000)
returning id as paged \gset
insert into t values ('paged', :'paged');
select tests.login_as(pg_temp.id('owner'));
select public.save_voucher(pg_temp.id('biz'), null, tests.sale(pg_temp.id('item'), 1) || jsonb_build_object('party_name', 'Paged Customer',
  'date', d::text)) from generate_series(date '2026-07-01', date '2026-07-05', interval '1 day') d;
insert into r select 'p1', public.party_statement(pg_temp.id('biz'), pg_temp.id('paged'), 2, 0);
insert into r select 'p2', public.party_statement(pg_temp.id('biz'), pg_temp.id('paged'), 2, 2);
insert into r select 'p3', public.party_statement(pg_temp.id('biz'), pg_temp.id('paged'), 2, 4);
select is((pg_temp.v('p2') ->> 'count')::int, 5, 'every page reports the full number of rows');
select is(jsonb_array_length(pg_temp.v('p2') -> 'rows'), 2, 'a page has at most the requested rows');
select is((pg_temp.v('p1') ->> 'page_opening')::numeric, 1000.00::numeric, 'the first page opens at the opening balance');
select is((pg_temp.v('p2') ->> 'page_opening')::numeric, 1236.00::numeric, 'a later page opens at the balance after the earlier pages');
select is(((pg_temp.v('p3') -> 'rows' -> 0) ->> 'balance')::numeric, 1590.00::numeric, 'running balances continue across pages');
select is((pg_temp.v('p1') ->> 'closing')::numeric, 1590.00::numeric, 'every page reports the closing balance of the whole statement');
select tests.logout();

select * from finish();
rollback;
