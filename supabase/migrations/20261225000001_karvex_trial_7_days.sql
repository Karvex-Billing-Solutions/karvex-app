-- KARVEX gets the same 7-day free trial as KARVEX Shop (it was 72 hours).
-- The trial length rule (at least 72 hours, at most 30 days) stays: older 72-hour trials remain valid.

begin;

-- 1. create_business grants 7 days for every product.
do $$
declare
  d text;
  old_grant text := 'trial_ends_at = now() + case when v_product = ''shop'' then interval ''168 hours'' else interval ''72 hours'' end';
begin
  d := pg_get_functiondef('public.create_business(text, text)'::regprocedure);
  if position(old_grant in d) = 0 then raise exception 'create_business trial grant not found'; end if;
  d := replace(d, old_grant, 'trial_ends_at = now() + interval ''168 hours''');
  execute d;
end $$;

-- 2. KARVEX owners whose 72-hour trial is still running (not paid) get 7 days counted from when it started.
update public.account_licenses l set trial_ends_at = l.trial_started_at + interval '168 hours'
 where l.trial_started_at is not null and l.paid_until is null
   and l.trial_ends_at = l.trial_started_at + interval '72 hours'
   and l.trial_ends_at > now();

commit;
