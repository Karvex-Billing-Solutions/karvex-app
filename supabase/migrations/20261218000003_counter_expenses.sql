-- KARVEX Shop billing counters may record expenses paid from the counter (e.g. tea, courier, cleaning).
--   * a counter can only ADD an expense (save_expense with no id); it cannot edit or delete any;
--   * a counter sees only the expenses it entered itself, never the shop's other expenses.

-- 1. Reading: only the counter's own expenses.
create policy expenses_select_counter on public.expenses for select to authenticated
  using (business_id in (select public.my_counter_business_ids()) and created_by = (select auth.uid()));

-- 2. Saving: new expenses only.
do $$
declare
  d text;
  guard text := E'  if not public.can_write(p_business) then\n    raise exception ''You do not have permission to change this business'' using errcode = ''42501'';\n  end if;';
begin
  d := pg_get_functiondef('public.save_expense(uuid, uuid, jsonb)'::regprocedure);
  if position(guard in d) = 0 then raise exception 'save_expense permission check not found'; end if;
  d := replace(d, guard, E'  if not public.can_write(p_business) and not (public.is_counter(p_business) and p_id is null) then\n'
    || E'    raise exception ''You do not have permission to change this business'' using errcode = ''42501'';\n'
    || E'  end if;');
  execute d;
end $$;
