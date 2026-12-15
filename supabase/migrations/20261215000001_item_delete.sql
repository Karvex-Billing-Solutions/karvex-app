-- KARVEX: inventory items can be deleted once no active bill uses them.
--
-- Before: an item that ever appeared on a bill could never be deleted, because bill lines pointed to it
-- with ON DELETE RESTRICT, and deleted (cancelled) bills are kept for GST.
-- Now: bill lines keep their own copy of the item's name, HSN and unit, so a deleted bill still prints
-- and reports the same after its item is gone. Deleting the item clears the line's link (item_id) only.
-- An item on an active bill is still refused, naming the bill, because editing or deleting that bill
-- needs the item to restore stock. The item's stock history is removed with it (ON DELETE CASCADE).
-- Nothing existing is changed or deleted by this migration.

alter table public.voucher_lines alter column item_id drop not null;

do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.voucher_lines'::regclass and contype = 'f'
     and confrelid = 'public.items'::regclass;
  if c is null then raise exception 'voucher_lines -> items foreign key not found'; end if;
  execute format('alter table public.voucher_lines drop constraint %I', c);
end $$;

alter table public.voucher_lines
  add constraint voucher_lines_item_fkey foreign key (business_id, item_id)
  references public.items (business_id, id) on delete set null (item_id);

create or replace function public.items_guard_delete() returns trigger
language plpgsql set search_path = '' as $$
declare v_number text;
begin
  select v.number into v_number
    from public.voucher_lines l
    join public.vouchers v on v.business_id = l.business_id and v.id = l.voucher_id
   where l.business_id = old.business_id and l.item_id = old.id and v.status = 'Active'
   order by v.date, v.number
   limit 1;
  if v_number is not null then
    raise exception 'Cannot delete %: it is on bill %, which is not deleted. Delete that bill first, or keep the item.', old.name, v_number;
  end if;
  return old;
end $$;

revoke all on function public.items_guard_delete() from public;

create trigger items_guard_delete before delete on public.items
  for each row execute function public.items_guard_delete();
