-- The admin customer list shows company names and can be searched by them.
begin;
select plan(9);

create temp table t as
  select tests.create_user('one@names.local') as one, tests.create_user('two@names.local') as two,
         tests.create_user('empty@names.local') as nobiz, tests.create_user('admin@names.local') as admin;
grant all on t to public;
alter table t add column biz uuid;

select tests.login_as(one) from t;
update t set biz = public.create_business('Sharma Seafoods');
select public.create_business('100% Fresh Traders');
select tests.login_as(two) from t;
select public.create_business('Gupta Stores');
select throws_ok($$select public.admin_customers('Sharma')$$, '42501', null, 'a customer cannot search companies');
select tests.logout();
-- Two is staff at Sharma Seafoods, not its owner. Same transaction, same created_at: set the order.
insert into public.business_members (business_id, user_id, role) select biz, two, 'staff' from t;
update public.businesses set created_at = now() - interval '1 day' where id = (select biz from t);
insert into public.platform_admins (user_id, note) select admin, 'test' from t;

create function pg_temp.found(p text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(r ->> 'email' order by r ->> 'email'), '[]') from jsonb_array_elements(public.admin_customers(p) -> 'rows') r
$$;
grant execute on function pg_temp.found(text) to authenticated;
select tests.login_as(admin, 'aal2') from t;
select is(public.admin_customers('one@names') -> 'rows' -> 0 -> 'company_names',
  '["Sharma Seafoods", "100% Fresh Traders"]'::jsonb, 'the row lists every owned company, oldest first');
select is(public.admin_customers('empty@names') -> 'rows' -> 0 -> 'company_names', '[]'::jsonb,
  'an account without a company has an empty list');
select is(pg_temp.found('  sharma sea '), '["one@names.local"]'::jsonb,
  'part of a company name in any case finds its owner, not its staff');
select is((public.admin_customers('sharma') ->> 'count')::int, 1, 'and the count matches');
select is(pg_temp.found('0%'), '["one@names.local"]'::jsonb, 'a % in the search is plain text, not a wildcard');
select is(pg_temp.found('two@names'), '["two@names.local"]'::jsonb, 'searching by email still works');
select is(pg_temp.found((select one::text from t)), '["one@names.local"]'::jsonb, 'searching by user id still works');
select is(pg_temp.found('no such company'), '[]'::jsonb, 'no match gives an empty list');

select * from finish();
rollback;
