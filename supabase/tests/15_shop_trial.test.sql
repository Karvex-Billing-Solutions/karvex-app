-- A shop gets a 7-day trial, KARVEX keeps 72 hours; a trial can be extended up to 30 days, never cut short.
begin;
select plan(8);

create temp table t as
select tests.create_user('trial-shop@test.local') as shop_owner, tests.create_user('trial-suite@test.local') as suite_owner;
grant all on t to public;

select tests.login_as(shop_owner) from t;
select lives_ok($$select public.create_business('Trial Medical', 'shop')$$, 'a shop owner creates a shop');
select tests.logout();
select tests.login_as(suite_owner) from t;
select lives_ok($$select public.create_business('Trial Traders', 'suite')$$, 'a KARVEX owner creates a business');
select tests.logout();

select is((select l.trial_ends_at - l.trial_started_at from public.account_licenses l where l.user_id = (select shop_owner from t)),
  interval '168 hours', 'the shop trial is 7 days');
select is((select l.trial_ends_at - l.trial_started_at from public.account_licenses l where l.user_id = (select suite_owner from t)),
  interval '72 hours', 'the KARVEX trial is still 72 hours');
select lives_ok(format($$update public.account_licenses set trial_ends_at = trial_started_at + interval '12 days' where user_id = %L$$, (select shop_owner from t)),
  'the platform owner can extend a trial');
select throws_ok(format($$update public.account_licenses set trial_ends_at = trial_started_at + interval '31 days' where user_id = %L$$, (select shop_owner from t)),
  '23514', null, 'a trial longer than 30 days is refused');
select throws_ok(format($$update public.account_licenses set trial_ends_at = trial_started_at + interval '24 hours' where user_id = %L$$, (select suite_owner from t)),
  '23514', null, 'a trial shorter than 72 hours is refused');
select tests.login_as(shop_owner) from t;
select throws_ok($$update public.account_licenses set trial_ends_at = trial_ends_at + interval '1 day'$$,
  '42501', null, 'a customer cannot extend their own trial');
select tests.logout();
select * from finish();
rollback;
