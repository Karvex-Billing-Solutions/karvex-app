-- Access control: signed-out visitors, other businesses, roles, MFA, privilege escalation.
begin;
select plan(55);

-- Two independent businesses, plus a staff member and an accountant on business A.
create temp table ids as
select tests.create_user('owner-a@test.local') as owner_a,
       tests.create_user('owner-b@test.local') as owner_b,
       tests.create_user('staff-a@test.local') as staff_a,
       tests.create_user('acct-a@test.local') as acct_a,
       tests.create_user('stranger@test.local') as stranger;
grant select on ids to public;
alter table ids add column a jsonb, add column b jsonb;
update ids set a = tests.seed_business(owner_a, 'Alpha Traders'), b = tests.seed_business(owner_b, 'Beta Stores');
insert into public.business_members (business_id, user_id, role)
select (a ->> 'business')::uuid, staff_a, 'staff' from ids union all
select (a ->> 'business')::uuid, acct_a, 'accountant' from ids;

-- A bill in each business, so there is something to try to reach.
select tests.login_as(owner_a) from ids;
select public.save_voucher((select (a ->> 'business')::uuid from ids), null, tests.sale((select (a ->> 'item')::uuid from ids), 1));
select tests.login_as(owner_b) from ids;
select public.save_voucher((select (b ->> 'business')::uuid from ids), null, tests.sale((select (b ->> 'item')::uuid from ids), 1));
select tests.logout();

/* ---------- signed-out visitors ---------- */
select tests.login_anon();
select throws_ok('select * from public.businesses', '42501', null, 'anon cannot read businesses');
select throws_ok('select * from public.vouchers', '42501', null, 'anon cannot read bills');
select throws_ok('select * from public.audit_log', '42501', null, 'anon cannot read the audit log');
select throws_ok($$select public.create_business('x')$$, '42501', null, 'anon cannot create a business');
select throws_ok($$select public.save_voucher(gen_random_uuid(), null, '{}'::jsonb)$$, '42501', null, 'anon cannot save bills');
select tests.logout();

/* ---------- reading another business ---------- */
select tests.login_as(owner_a) from ids;
select is((select count(*) from public.businesses), 1::bigint, 'owner A sees only business A');
select is((select count(*) from public.vouchers), 1::bigint, 'owner A sees only their own bill');
select is((select count(*) from public.vouchers where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'bills of B are invisible to A');
select is((select count(*) from public.voucher_lines where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'bill lines of B are invisible to A');
select is((select count(*) from public.items where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'items of B are invisible to A');
select is((select count(*) from public.parties where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'parties of B are invisible to A');
select is((select count(*) from public.payments where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'payments of B are invisible to A');
select is((select count(*) from public.stock_movements where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'stock history of B is invisible to A');
select is((select count(*) from public.audit_log where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'audit log of B is invisible to A');
select is((select count(*) from public.business_members where business_id = (select (b ->> 'business')::uuid from ids)), 0::bigint, 'members of B are invisible to A');

/* ---------- writing into another business ---------- */
select throws_ok(format($$insert into public.items (business_id, name) values (%L, 'Planted')$$, (select b ->> 'business' from ids)),
  '42501', null, 'A cannot insert an item into B');
select throws_ok(format($$insert into public.parties (business_id, name, type) values (%L, 'Planted', 'Customer')$$, (select b ->> 'business' from ids)),
  '42501', null, 'A cannot insert a party into B');
select is_empty(format($$update public.items set name = 'Hacked' where id = %L returning id$$, (select b ->> 'item' from ids)),
  'A cannot update an item of B');
select is_empty(format($$delete from public.parties where id = %L returning id$$, (select b ->> 'customer' from ids)),
  'A cannot delete a party of B');
select is_empty(format($$update public.businesses set name = 'Hacked' where id = %L returning id$$, (select b ->> 'business' from ids)),
  'A cannot rename business B');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, (select b ->> 'business' from ids), (select b ->> 'item' from ids)),
  '42501', null, 'A cannot create a bill in B');
select throws_ok(format($$select public.cancel_voucher(%L, (select id from public.vouchers limit 1), 'x')$$, (select b ->> 'business' from ids)),
  '42501', null, 'A cannot cancel a bill in B');
select throws_ok(format($$select public.adjust_stock(%L, %L, 5, 'x', gen_random_uuid())$$, (select b ->> 'business' from ids), (select b ->> 'item' from ids)),
  '42501', null, 'A cannot adjust stock in B');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'date', '2026-06-15', 'amount', 10, 'mode', 'Cash'))$$,
  (select b ->> 'business' from ids), (select b ->> 'customer' from ids)), '42501', null, 'A cannot record a payment in B');

-- Cross-business references: a bill in A naming B's item is refused.
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, (select a ->> 'business' from ids), (select b ->> 'item' from ids)),
  null, 'An item on this bill no longer exists in Inventory', 'A cannot put B''s item on A''s bill');
select throws_ok(format($$select public.save_payment(%L, null, jsonb_build_object('idempotency_key', gen_random_uuid(), 'kind', 'In', 'party_id', %L, 'date', '2026-06-15', 'amount', 10, 'mode', 'Cash'))$$,
  (select a ->> 'business' from ids), (select b ->> 'customer' from ids)), null, 'Select a customer', 'A cannot pay against B''s customer');

/* ---------- privilege escalation ---------- */
select throws_ok(format($$insert into public.business_members (business_id, user_id, role) values (%L, %L, 'owner')$$,
  (select b ->> 'business' from ids), (select owner_a from ids)), '42501', null, 'A cannot add themselves to B');
select throws_ok(format($$update public.business_members set role = 'owner' where business_id = %L$$, (select a ->> 'business' from ids)),
  '42501', null, 'members cannot change roles directly');
select throws_ok(format($$update public.businesses set created_by = %L where id = %L$$, (select owner_b from ids), (select a ->> 'business' from ids)),
  '42501', null, 'owner cannot rewrite who created the business');
select throws_ok(format($$update public.items set stock = 999 where id = %L$$, (select a ->> 'item' from ids)),
  '42501', null, 'stock cannot be written directly, even in your own business');
select throws_ok(format($$update public.items set business_id = %L where id = %L$$, (select b ->> 'business' from ids), (select a ->> 'item' from ids)),
  '42501', null, 'items cannot be moved to another business');
select throws_ok(format($$update public.parties set business_id = %L where id = %L$$, (select b ->> 'business' from ids), (select a ->> 'customer' from ids)),
  '42501', null, 'parties cannot be moved to another business');
select throws_ok($$update public.vouchers set total = 1$$, '42501', null, 'bills cannot be edited directly');
select throws_ok($$delete from public.vouchers$$, '42501', null, 'bills cannot be deleted');
select throws_ok($$insert into public.payments (business_id, kind, party_id, party_name, date, amount, mode) values (gen_random_uuid(), 'In', gen_random_uuid(), 'x', now(), 1, 'Cash')$$,
  '42501', null, 'payments cannot be inserted directly');
select throws_ok($$insert into public.expenses (business_id, date, description, amount, mode) values (gen_random_uuid(), now(), 'x', 1, 'Cash')$$,
  '42501', null, 'expenses cannot be inserted directly');
select throws_ok($$delete from public.audit_log$$, '42501', null, 'the audit log cannot be deleted from');
select throws_ok($$select * from public.idempotency_keys$$, '42501', null, 'request keys are not readable');
select throws_ok($$select * from public.voucher_counters$$, '42501', null, 'invoice counters are not readable');
select throws_ok($$select public._idem_begin(gen_random_uuid(), gen_random_uuid(), 'x')$$, '42501', null, 'internal helper functions cannot be called');
select throws_ok($$select public.audit_row()$$, '42501', null, 'trigger functions cannot be called');

/* ---------- roles inside a business ---------- */
select tests.login_as(acct_a) from ids;
select is((select count(*) from public.vouchers), 1::bigint, 'accountant can read the business');
select is((select count(*) > 0 from public.audit_log), true, 'accountant can read the audit log');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, (select a ->> 'business' from ids), (select a ->> 'item' from ids)),
  '42501', null, 'accountant cannot create bills');
select throws_ok(format($$insert into public.items (business_id, name) values (%L, 'x')$$, (select a ->> 'business' from ids)),
  '42501', null, 'accountant cannot add items');

select tests.login_as(staff_a) from ids;
select is((select count(*) from public.audit_log), 0::bigint, 'staff cannot read the audit log');
select is_empty(format($$update public.businesses set name = 'Staff rename' where id = %L returning id$$, (select a ->> 'business' from ids)),
  'staff cannot change business details');

select tests.login_as(stranger) from ids;
select is((select count(*) from public.businesses), 0::bigint, 'a user with no business sees nothing');

/* ---------- two-step verification ---------- */
select tests.logout();
insert into auth.mfa_factors (user_id, status) select owner_a, 'verified' from ids;
select tests.login_as(owner_a, 'aal1') from ids;
select is((select count(*) from public.vouchers), 0::bigint, 'with MFA enrolled, a password-only session sees no records');
select throws_ok(format($$select public.save_voucher(%L, null, tests.sale(%L, 1))$$, (select a ->> 'business' from ids), (select a ->> 'item' from ids)),
  '42501', null, 'with MFA enrolled, a password-only session cannot save bills');
select tests.login_as(owner_a, 'aal2') from ids;
select is((select count(*) from public.vouchers), 1::bigint, 'after the second step, records are visible again');

/* ---------- whole-schema sweeps (catch anything a future migration forgets to lock down) ---------- */
select is((select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity),
  null, 'every table has Row-Level Security enabled');
select is((select string_agg(relname, ', ') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')
  and (has_table_privilege('anon', oid, 'select') or has_table_privilege('anon', oid, 'insert') or has_table_privilege('anon', oid, 'update')
       or has_table_privilege('anon', oid, 'delete'))), null, 'signed-out visitors can read or write no table');
select is((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute')),
  0::bigint, 'signed-out visitors can call no function');
select is((select array_agg(proname::text order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
  and has_function_privilege('authenticated', oid, 'execute')),
  array['adjust_stock', 'admin_action_log', 'admin_activate_plan', 'admin_customer', 'admin_customers', 'admin_overview', 'admin_plans',
        'admin_set_price', 'admin_set_product', 'admin_set_suspended', 'admin_set_team', 'can_write', 'cancel_credit_note', 'cancel_expense',
        'cancel_invitation', 'cancel_payment', 'cancel_voucher', 'counter_get_bill', 'counter_items', 'create_business', 'invite_member',
        'is_counter', 'is_member', 'list_counter_logins', 'list_members', 'member_role', 'mfa_satisfied', 'my_audit_business_ids',
        'my_business_ids', 'my_counter_business_ids', 'my_invitations', 'my_owned_business_ids', 'my_writable_business_ids',
        'platform_admin_status', 'remove_member', 'respond_invitation', 'save_credit_note', 'save_expense', 'save_payment', 'save_voucher',
        'set_member_role', 'shop_balance_history', 'shop_balances', 'shop_receive_payment', 'shop_receive_stock', 'shop_stock_report',
        'subscription_status'],
  'signed-in users can call only the reviewed SECURITY DEFINER functions');

select tests.logout();
select * from finish();
rollback;
