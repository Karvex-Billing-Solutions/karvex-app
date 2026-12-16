-- The counter-logins server function (service_role) can read and add what it needs.
begin;
select plan(4);
select ok(has_table_privilege('service_role', 'public.business_members', 'select'), 'service_role reads memberships (owner check)');
select ok(has_table_privilege('service_role', 'public.business_members', 'insert'), 'service_role adds the counter member');
select ok(has_table_privilege('service_role', 'public.businesses', 'select'), 'service_role reads the business product');
select ok(not has_table_privilege('anon', 'public.business_members', 'select'), 'anon still reads no memberships');
select * from finish();
rollback;
