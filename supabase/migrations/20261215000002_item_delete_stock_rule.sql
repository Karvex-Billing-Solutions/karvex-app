-- KARVEX: an item can be deleted only when its stock is 0 (and, as before, no active bill uses it).
-- Stock that is still on hand must be adjusted to 0 first, so it never disappears from stock reports
-- by accident. Both rules apply to deleting one item; when a whole business is deleted (for example
-- an account removed on request from the Supabase dashboard), its items go with it unchecked.

create or replace function public.items_guard_delete() returns trigger
language plpgsql set search_path = '' as $$
declare v_number text;
begin
  -- The business itself is being deleted: everything in it goes.
  if not exists (select 1 from public.businesses where id = old.business_id) then
    return old;
  end if;

  select v.number into v_number
    from public.voucher_lines l
    join public.vouchers v on v.business_id = l.business_id and v.id = l.voucher_id
   where l.business_id = old.business_id and l.item_id = old.id and v.status = 'Active'
   order by v.date, v.number
   limit 1;
  if v_number is not null then
    raise exception 'Cannot delete %: it is on bill %, which is not deleted. Delete that bill first, or keep the item.', old.name, v_number;
  end if;

  if old.stock <> 0 then
    raise exception 'Cannot delete %: it still has % % in stock. Use Adjust stock to bring it to 0 first.',
      old.name, trim(trailing '.' from trim(trailing '0' from old.stock::text)), old.unit;
  end if;

  return old;
end $$;

revoke all on function public.items_guard_delete() from public;
