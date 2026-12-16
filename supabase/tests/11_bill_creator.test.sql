-- The bills list says who made each bill, so a shop owner can see what was billed at the counter.
begin;
select plan(4);

create temp table t as
select tests.create_user('maker-owner@test.local') as owner,
       tests.create_user('maker-counter@counter.karvex.in') as counter;
grant all on t to public;
alter table t add column s jsonb;
update t set s = tests.seed_business(owner, 'Maker Medical');
insert into public.business_members (business_id, user_id, role) select (s ->> 'business')::uuid, counter, 'counter' from t;

select tests.login_as(owner) from t;
select public.save_voucher((s ->> 'business')::uuid, null, tests.sale((s ->> 'item')::uuid, 1)) from t;
select tests.logout();
select tests.login_as(counter) from t;
select public.save_voucher((s ->> 'business')::uuid, null, tests.sale((s ->> 'item')::uuid, 2)) from t;
select tests.logout();

select tests.login_as(owner) from t;
create temp table r as
select e from t, jsonb_array_elements(public.list_bills((s ->> 'business')::uuid, 'Sale') -> 'rows') e;
grant all on r to public;
select is((select count(*)::int from r), 2, 'the owner sees both bills');
select is((select count(*)::int from r where (e ->> 'created_by')::uuid = (select owner from t)), 1, 'one made by the owner');
select is((select count(*)::int from r where (e ->> 'created_by')::uuid = (select counter from t)), 1, 'one made at the counter');
select tests.logout();

-- The counter still sees sales bills (with who made them) and nothing more.
select tests.login_as(counter) from t;
select is((public.list_bills((select (s ->> 'business')::uuid from t), 'Sale') ->> 'count')::int, 2, 'the counter sees the sales bills');
select tests.logout();

select * from finish();
rollback;
