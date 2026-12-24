-- Trials can be extended by the platform owner. The rule was "exactly 72 hours or exactly 7 days";
-- it becomes "at least 72 hours and at most 30 days from the start". New trials are unchanged:
-- create_business still grants 72 hours (KARVEX) or 7 days (Shop). An extension is a direct update
-- of trial_ends_at by the owner of the platform; customers cannot write account_licenses.

begin;

alter table public.account_licenses drop constraint account_licenses_trial_length_check;
alter table public.account_licenses add constraint account_licenses_trial_length_check
  check (trial_ends_at is null
         or (trial_ends_at >= trial_started_at + interval '72 hours'
             and trial_ends_at <= trial_started_at + interval '30 days'));

commit;
