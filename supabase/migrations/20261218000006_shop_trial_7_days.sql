-- KARVEX Shop (medicine shops) gets a 7-day free trial; KARVEX keeps 72 hours.
-- 1. The trial length rule allows 72 hours (KARVEX) or 7 days (Shop).
alter table public.account_licenses drop constraint account_licenses_check1;
alter table public.account_licenses add constraint account_licenses_trial_length_check
  check (trial_ends_at is null or trial_ends_at = trial_started_at + interval '72 hours'
                               or trial_ends_at = trial_started_at + interval '168 hours');

-- 2. create_business grants 7 days when the business is a shop.
do $$
declare
  d text;
  old_grant text := 'trial_ends_at = now() + interval ''72 hours''';
begin
  d := pg_get_functiondef('public.create_business(text, text)'::regprocedure);
  if position(old_grant in d) = 0 then raise exception 'create_business trial grant not found'; end if;
  d := replace(d, old_grant, 'trial_ends_at = now() + case when v_product = ''shop'' then interval ''168 hours'' else interval ''72 hours'' end');
  execute d;
end $$;

-- 3. Shop owners who are still on their trial (not paid) get the 7 days counted from when it started.
update public.account_licenses l set trial_ends_at = l.trial_started_at + interval '168 hours'
 where l.trial_started_at is not null and l.paid_until is null
   and l.trial_ends_at = l.trial_started_at + interval '72 hours'
   and public._account_product(l.user_id) = 'shop';
