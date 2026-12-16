-- Billing counters can add expenses and see only their own; they cannot edit or delete any.
begin;
select plan(8);

create temp table t as
select tests.create_user('cexp-owner@test.local') as owner,
       tests.create_user('cexp-counter@counter.karvex.in') as counter,
       tests.create_user('cexp-other@test.local') as other;
grant all on t to public;
alter table t add column s jsonb, add column own_exp uuid, add column counter_exp uuid;
update t set s = tests.seed_business(owner, 'Expense Medical');
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;

select tests.login_as(owner) from t;
update t set own_exp = public.save_expense((s ->> 'business')::uuid, null, jsonb_build_object(
  'idempotency_key', gen_random_uuid(), 'date', '2026-06-15', 'category', 'Rent', 'description', 'Shop rent', 'amount', 5000, 'mode', 'Bank'));
select tests.logout();

select tests.login_as(counter) from t;
select lives_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15',
  'category', 'Misc', 'description', 'Tea', 'amount', 40, 'mode', 'Cash'))$$, (select s ->> 'business' from t)), 'the counter can add an expense');
update t set counter_exp = (select id from public.expenses where description = 'Tea');
select is((select count(*)::int from public.expenses where business_id = (select (s ->> 'business')::uuid from t)), 1,
  'the counter sees only its own expense');
select is((public.list_expenses((select (s ->> 'business')::uuid from t)) ->> 'all_total')::numeric, 40::numeric,
  'and list totals include only its own');
select throws_ok(format($$select public.save_expense(%L, %L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15',
  'category', 'Misc', 'description', 'Tea', 'amount', 4, 'mode', 'Cash'))$$, (select s ->> 'business' from t), (select counter_exp from t)),
  '42501', null, 'it cannot edit its expense');
select throws_ok(format($$select public.save_expense(%L, %L, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15',
  'category', 'Rent', 'description', 'Rent', 'amount', 1, 'mode', 'Cash'))$$, (select s ->> 'business' from t), (select own_exp from t)),
  '42501', null, 'nor the owner''s');
select throws_ok(format($$select public.cancel_expense(%L, %L, 'oops')$$, (select s ->> 'business' from t), (select counter_exp from t)),
  '42501', null, 'nor delete one');
select tests.logout();

select tests.login_as(owner) from t;
select is((select count(*)::int from public.expenses where business_id = (select (s ->> 'business')::uuid from t)), 2,
  'the owner sees both expenses');
select tests.logout();

select tests.login_as(other) from t;
select throws_ok(format($$select public.save_expense(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'date', '2026-06-15',
  'category', 'Misc', 'description', 'X', 'amount', 1, 'mode', 'Cash'))$$, (select s ->> 'business' from t)),
  '42501', null, 'another account cannot add expenses to the shop');
select tests.logout();

select * from finish();
rollback;
