-- The admin's team switch: off by default, changed only by an admin, and enforced for owners and invited people.
begin;
select plan(19);
create temp table t as select tests.create_user('owner@s.local') as owner, tests.create_user('ravi@s.local') as ravi,
  tests.create_user('asha@s.local') as asha, tests.create_user('shop@s.local') as shop_owner, tests.create_user('admin@s.local') as admin;
grant all on t to public;
alter table t add column biz uuid, add column shop uuid;
insert into public.platform_admins (user_id, note) select admin, 'test' from t;
select tests.login_as(shop_owner) from t;
update t set shop = public.create_business('City Medical', 'shop');
select tests.login_as(owner) from t;
update t set biz = public.create_business('Sahil Sea Foods');

select is((select team_enabled from public.businesses), false, 'a new company has it off, and the owner can see that');
select throws_ok($$select public.invite_member((select biz from t), 'ravi@s.local', 'staff')$$, 'P0001',
  'Inviting people is not turned on for your company. Contact KARVEX support.', 'the owner cannot invite while it is off');
select throws_ok($$update public.businesses set team_enabled = true$$, '42501', null, 'the owner cannot switch it on directly');
select throws_ok($$select public.admin_set_team((select biz from t), true)$$, '42501', null, 'or with the admin function');
select tests.login_as(admin, 'aal1') from t;
select throws_ok($$select public.admin_set_team((select biz from t), true)$$, '42501', null, 'an admin without the second step cannot either');

select tests.login_as(admin, 'aal2') from t;
select is(public.admin_customer((select owner from t)) -> 'business_names' -> 0 ->> 'team_enabled', 'false', 'the admin sees it is off');
select lives_ok($$select public.admin_set_team((public.admin_customer((select owner from t)) -> 'business_names' -> 0 ->> 'id')::uuid, true)$$, 'the admin switches it on');
select lives_ok($$select public.admin_set_team((select biz from t), true)$$, 'a retry is harmless');
select throws_ok($$select public.admin_set_team((select shop from t), true)$$, 'P0001', null, 'not for KARVEX Shop companies');
select tests.login_as(owner) from t;
select public.invite_member(biz, 'ravi@s.local', 'staff') from t;
select lives_ok($$select public.invite_member((select biz from t), 'asha@s.local', 'staff')$$, 'now the owner can invite');
select tests.login_as(ravi) from t;
select public.respond_invitation((public.my_invitations() -> 0 ->> 'id')::uuid, true);
select tests.login_as(asha) from t;
create temp table i as select (public.my_invitations() -> 0 ->> 'id')::uuid as id;

select tests.login_as(admin, 'aal2') from t;
select public.admin_set_team((select biz from t), false);
select tests.login_as(asha) from t;
select is(public.my_invitations(), '[]'::jsonb, 'switched off: an open invitation is not offered');
select throws_ok($$select public.respond_invitation((select id from i), true)$$, 'P0001',
  'This company cannot add people right now. Ask its owner to contact KARVEX support.', 'and cannot be accepted');
select tests.login_as(ravi) from t;
select lives_ok($$insert into public.items (business_id, name) values ((select biz from t), 'Prawns')$$, 'an existing member keeps working');
select tests.login_as(owner) from t;
select throws_ok($$select public.invite_member((select biz from t), 'x@s.local', 'staff')$$, 'P0001', null, 'the owner cannot invite again');
select lives_ok($$select public.set_member_role((select biz from t), (select ravi from t), 'accountant')$$, 'but can still change a role');
select lives_ok($$select public.remove_member((select biz from t), (select ravi from t))$$, 'and remove a member');
select tests.login_as(admin, 'aal2') from t;
select public.admin_set_team((select biz from t), true);
select tests.login_as(asha) from t;
select is(jsonb_array_length(public.my_invitations()), 1, 'switched on again: the open invitation is back');
select tests.logout();
select is((select array_agg(action order by id) from public.admin_actions where target_user = (select owner from t)),
  array['team_on', 'team_off', 'team_on'], 'each change is in the admin history once');
select is((select details ->> 'company' from public.admin_actions order by id limit 1), 'Sahil Sea Foods', 'with the company name');
select * from finish();
rollback;
