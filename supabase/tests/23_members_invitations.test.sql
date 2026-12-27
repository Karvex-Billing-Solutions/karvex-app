-- Members and invitations: who can invite, who can join, and what a removed person can still do.
begin;
select plan(50);

create temp table t as
  select tests.create_user('owner@m.local') as owner, tests.create_user('ravi@m.local') as ravi,
         tests.create_user('other@m.local') as other, tests.create_unverified_user('late@m.local') as late,
         tests.create_user('shop@m.local') as shop_owner;
grant all on t to public;
alter table t add column a jsonb, add column b jsonb, add column shop uuid, add column inv uuid;
update t set a = tests.seed_business(owner, 'Sahil Sea Foods');
update t set b = tests.seed_business(other, 'Other Traders');
select tests.login_as(shop_owner) from t;
update t set shop = public.create_business('City Medical', 'shop');
select tests.logout();
update public.businesses set team_enabled = true; -- the switch itself is tested in 25
select tests.login_as(shop_owner) from t;
create function pg_temp.biz() returns uuid language sql as $$ select (a ->> 'business')::uuid from t $$;
create function pg_temp.names() returns jsonb language sql as $$
  select coalesce(jsonb_agg(x ->> 'business_name'), '[]') from jsonb_array_elements(public.my_invitations()) x $$;
grant execute on function pg_temp.biz(), pg_temp.names() to public;

/* ---------- inviting ---------- */
select throws_ok($$select public.invite_member((select shop from t), 'x@m.local', 'staff')$$, 'P0001',
  'Invitations are available in KARVEX only', 'a KARVEX Shop owner cannot use invitations');
select tests.login_as(other) from t;
select throws_ok($$select public.invite_member(pg_temp.biz(), 'x@m.local', 'staff')$$, '42501', null, 'the owner of another company cannot invite');
select throws_ok($$select public.list_members(pg_temp.biz())$$, '42501', null, 'or list the members');
select tests.login_as(owner) from t;
select throws_ok($$select public.invite_member(pg_temp.biz(), 'x@m.local', 'owner')$$, 'P0001', 'Choose Staff or Accountant', 'nobody can be invited as owner');
select throws_ok($$select public.invite_member(pg_temp.biz(), 'x@m.local', 'counter')$$, 'P0001', 'Choose Staff or Accountant', 'or as a counter login');
select throws_ok($$select public.invite_member(pg_temp.biz(), 'not an email', 'staff')$$, 'P0001', 'Enter a valid email address', 'a bad email is refused');
select throws_ok($$select public.invite_member(pg_temp.biz(), 'OWNER@m.local', 'staff')$$, 'P0001', 'owner@m.local is already a member', 'the owner cannot invite themselves');
select lives_ok($$update t set inv = (public.invite_member(pg_temp.biz(), '  Ravi@M.local ', 'accountant') ->> 'id')::uuid$$, 'the owner invites a person');
select is((public.invite_member(pg_temp.biz(), 'ravi@m.local', 'staff') ->> 'id')::uuid, (select inv from t), 'inviting again renews the same invitation');
select is((select jsonb_agg(x - 'id' - 'expires_at' - 'declined_at') from jsonb_array_elements(public.list_members(pg_temp.biz()) -> 'invitations') x),
  '[{"email": "ravi@m.local", "role": "staff", "expired": false}]'::jsonb, 'the list shows one open invitation with the latest role');
select throws_ok('select * from public.invitations', '42501', null, 'the table itself cannot be read');
select throws_ok($$insert into public.invitations (business_id, email, role) values (pg_temp.biz(), 'z@m.local', 'staff')$$, '42501', null, 'or written');
select throws_ok($$insert into public.business_members (business_id, user_id, role) values (pg_temp.biz(), (select other from t), 'staff')$$,
  '42501', null, 'members cannot be added directly');

/* ---------- joining ---------- */
select tests.login_as(other) from t;
select is(pg_temp.names(), '[]'::jsonb, 'another person does not see the invitation');
select throws_ok($$select public.respond_invitation((select inv from t), true)$$, 'P0001',
  'This invitation is no longer valid. Ask the owner to invite you again.', 'and cannot accept it, even with its id');
select throws_ok($$select public.respond_invitation((select inv from t), false)$$, 'P0001', null, 'or decline it');
select tests.login_as(ravi) from t;
select is((select count(*) from public.vouchers) + (select count(*) from public.items), 0::bigint, 'before joining, the invited person sees no records');
select is(pg_temp.names(), '["Sahil Sea Foods"]'::jsonb, 'the invited person sees which company invited them');
select tests.logout();
update public.invitations set expires_at = now() where id = (select inv from t);
select tests.login_as(ravi) from t;
select is(pg_temp.names(), '[]'::jsonb, 'an expired invitation is not offered');
select throws_ok($$select public.respond_invitation((select inv from t), true)$$, 'P0001', null, 'and cannot be accepted');
select tests.login_as(owner) from t;
select is((public.list_members(pg_temp.biz()) -> 'invitations' -> 0 ->> 'expired'), 'true', 'the owner sees that it has expired');
select lives_ok($$select public.invite_member(pg_temp.biz(), 'ravi@m.local', 'staff')$$, 'and can renew it');
select tests.logout();
insert into auth.mfa_factors (user_id, status) select ravi, 'verified' from t;
select tests.login_as(ravi) from t;
select throws_ok($$select public.respond_invitation((select inv from t), true)$$, 'P0001', null, 'with two-step on, a password-only session cannot join');
select tests.login_as(ravi, 'aal2') from t;
select is(public.respond_invitation((select inv from t), true), pg_temp.biz(), 'the invited person joins');
select is(public.respond_invitation((select inv from t), true), pg_temp.biz(), 'a repeated request gives the same answer');
select is((select role from public.business_members where user_id = (select ravi from t)), 'staff', 'with the role they were invited as');
select lives_ok($$select public.save_voucher(pg_temp.biz(), null, tests.sale((select (a ->> 'item')::uuid from t), 1))$$,
  'staff can record a bill under the owner''s plan');
select is((select count(*) from public.items), 1::bigint, 'they see this company''s records only');
select throws_ok($$select public.invite_member(pg_temp.biz(), 'y@m.local', 'staff')$$, '42501', null, 'staff cannot invite');
select throws_ok($$select public.list_members(pg_temp.biz())$$, '42501', null, 'staff cannot open the member list');
select throws_ok($$select public.set_member_role(pg_temp.biz(), (select ravi from t), 'accountant')$$, '42501', null, 'staff cannot change roles');
select throws_ok($$select public.remove_member(pg_temp.biz(), (select owner from t))$$, '42501', null, 'staff cannot remove the owner');

select tests.login_as(owner) from t;
select public.invite_member(pg_temp.biz(), 'late@m.local', 'staff');
select tests.login_as(late) from t;
select is(pg_temp.names(), '[]'::jsonb, 'an unconfirmed email address gets no invitation');
select tests.logout();
update auth.users set email_confirmed_at = now() where id = (select late from t);
select tests.login_as(late) from t;
select is(public.respond_invitation((public.my_invitations() -> 0 ->> 'id')::uuid, false), null, 'once confirmed, they can decline');
select is(pg_temp.names(), '[]'::jsonb, 'and are not asked again');

/* ---------- managing ---------- */
select tests.login_as(owner) from t;
select is((select jsonb_agg(x ->> 'email') from jsonb_array_elements(public.list_members(pg_temp.biz()) -> 'members') x),
  '["owner@m.local", "ravi@m.local"]'::jsonb, 'the owner sees the members');
select throws_ok($$select public.set_member_role(pg_temp.biz(), (select owner from t), 'staff')$$, 'P0001', null, 'the owner cannot be demoted');
select throws_ok($$select public.remove_member(pg_temp.biz(), (select owner from t))$$, 'P0001', null, 'or removed');
select throws_ok($$select public.set_member_role(pg_temp.biz(), (select ravi from t), 'owner')$$, 'P0001', null, 'nobody can be made owner');
select lives_ok($$select public.set_member_role(pg_temp.biz(), (select ravi from t), 'accountant')$$, 'staff can become accountant');
select tests.login_as(ravi, 'aal2') from t;
select throws_ok($$select public.save_voucher(pg_temp.biz(), null, tests.sale((select (a ->> 'item')::uuid from t), 1))$$, '42501', null,
  'and can no longer record bills');
select tests.login_as(owner) from t;
select public.invite_member(pg_temp.biz(), 'gone@m.local', 'staff');
select lives_ok($$select public.cancel_invitation(pg_temp.biz(), (x ->> 'id')::uuid)
  from jsonb_array_elements(public.list_members(pg_temp.biz()) -> 'invitations') x where x ->> 'email' = 'gone@m.local'$$, 'the owner cancels an invitation');
select is((select jsonb_agg(x ->> 'email') from jsonb_array_elements(public.list_members(pg_temp.biz()) -> 'invitations') x),
  '["late@m.local"]'::jsonb, 'and it leaves the list; only the person who declined is still shown');

/* ---------- limits ---------- */
select public.invite_member(pg_temp.biz(), 'p' || n || '@m.local', 'staff') from generate_series(1, 3) n;
select throws_ok($$select public.invite_member(pg_temp.biz(), 'p4@m.local', 'staff')$$, 'P0001',
  'A company can have at most 5 people, including open invitations. Remove someone first.', 'at most 5 people, counting open invitations');

/* ---------- after the plan ends ---------- */
select tests.logout();
update public.account_licenses set trial_started_at = now() - interval '7 days', trial_ends_at = now() where user_id = (select owner from t);
select tests.login_as(owner) from t;
select throws_ok($$select public.invite_member(pg_temp.biz(), 'p1@m.local', 'staff')$$, 'KX402', 'Your KARVEX plan has ended. Renew it to invite people.',
  'inviting needs an active plan');
select lives_ok($$select public.remove_member(pg_temp.biz(), (select ravi from t))$$, 'removing a member works after the plan has ended');
select lives_ok($$select public.remove_member(pg_temp.biz(), (select ravi from t))$$, 'and a retry is harmless');
select tests.login_as(ravi, 'aal2') from t;
select is((select count(*) from public.vouchers) + (select count(*) from public.items) + (select count(*) from public.businesses), 0::bigint,
  'the removed person sees nothing at once');
select throws_ok($$select public.respond_invitation((select inv from t), true)$$, 'P0001', null, 'and cannot use the old invitation again');
select tests.logout();
select is((select count(*) from public.vouchers where business_id = pg_temp.biz() and created_by = (select ravi from t)), 1::bigint, 'the bill they entered stays');

select * from finish();
rollback;
