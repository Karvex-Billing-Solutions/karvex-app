-- KARVEX Shop: search the balance payments received by customer name or phone number, with the total
-- paid by the matching payments. Otherwise as in 20261223000001. The new p_search has a default, so a
-- call without it (the app before this release) gets every payment, as before.

begin;

drop function public.shop_balance_history(uuid, int, int);

create function public.shop_balance_history(p_business uuid, p_limit int default 50, p_offset int default 0,
                                            p_search text default '') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_text   text := btrim(coalesce(p_search, ''));
  v_digits text := regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g');
begin
  if not public.is_member(p_business) then
    raise exception 'You do not have permission to see this business' using errcode = '42501';
  end if;
  if char_length(v_text) > 60 then raise exception 'Search text is too long'; end if;
  -- "+91 98765 43210" or "919876543210" match the 10-digit number stored.
  if char_length(v_digits) = 12 and v_digits like '91%' then v_digits := substr(v_digits, 3); end if;
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 500);
  p_offset := greatest(coalesce(p_offset, 0), 0);
  return (
    with m as (
      select * from public.shop_balance_receipts r
       where r.business_id = p_business
         and (v_text = '' or r.party_name ilike public.like_pattern(v_text)
              or (char_length(v_digits) >= 3 and r.phone like '%' || v_digits || '%'))
    )
    select jsonb_build_object(
      'count', (select count(*) from m),
      'total', coalesce((select sum(amount) from m), 0),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'date', (r.created_at at time zone 'Asia/Kolkata')::date, 'at', r.created_at,
                 'name', r.party_name, 'phone', r.phone, 'amount', r.amount, 'mode', r.mode,
                 'balanceAfter', r.balance_after, 'receivedBy', public._shop_person(p_business, r.received_by))
               order by r.created_at desc, r.id)
          from (select * from m order by created_at desc, id limit p_limit offset p_offset) r), '[]'::jsonb))
  );
end $$;

revoke execute on function public.shop_balance_history(uuid, int, int, text) from public, anon;
grant execute on function public.shop_balance_history(uuid, int, int, text) to authenticated;

commit;
