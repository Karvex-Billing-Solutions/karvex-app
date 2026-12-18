-- KARVEX Shop: money that comes in later against a customer's balance.
--   shop_balances(): the customers who still owe, with their phone and how much (owner, staff and billing counters).
--   shop_receive_payment(): enter a payment from a customer. It clears their oldest unpaid bills first, so each bill
--   shows Partial or Paid by itself. More than the customer owes is refused. A billing counter may enter payments
--   (add only: it cannot edit or delete them).

create or replace function public.shop_balances(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_business) then
    raise exception 'You do not have permission to see this business' using errcode = '42501';
  end if;
  if not exists (select 1 from public.businesses where id = p_business and product = 'shop') then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(x.r order by x.since, x.name)
      from (
        select p.name, min(v.date) as since,
               jsonb_build_object('partyId', p.id, 'name', p.name, 'phone', p.phone,
                                  'balance', sum(v.total - v.credited - v.paid), 'bills', count(*), 'since', min(v.date)) as r
          from public.vouchers v
          join public.parties p on p.id = v.party_id
         where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active'
           and v.total - v.credited - v.paid > 0
         group by p.id, p.name, p.phone
      ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.shop_receive_payment(p_business uuid, p_party uuid, p_amount numeric, p_mode text, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_replay jsonb;
  v_party  public.parties;
  v_due    numeric;
  v_left   numeric := p_amount;
  v_take   numeric;
  v_bill   record;
  v_date   date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (public.can_write(p_business) or public.is_counter(p_business)) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if not exists (select 1 from public.businesses where id = p_business and product = 'shop') then
    raise exception 'Customer payments are only for a medicine shop';
  end if;
  v_replay := public._idem_begin(p_business, p_key, 'shop_receive_payment');
  if v_replay is not null then return v_replay; end if;

  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if p_amount <> round(p_amount, 2) then raise exception 'Amount can have at most 2 decimal places'; end if;
  if p_amount >= 1e12 then raise exception 'Amount is too large'; end if;
  if p_mode is null or p_mode not in ('Cash', 'UPI', 'Bank') then raise exception 'Choose how the customer paid'; end if;

  select * into v_party from public.parties where id = p_party and business_id = p_business and type = 'Customer';
  if not found then raise exception 'Select a customer'; end if;

  -- Lock this customer's unpaid bills so two payments at once run one after the other.
  perform 1 from public.vouchers
   where business_id = p_business and party_id = p_party and kind = 'Sale' and status = 'Active' and total - credited - paid > 0
   for update;
  select coalesce(sum(total - credited - paid), 0) into v_due from public.vouchers
   where business_id = p_business and party_id = p_party and kind = 'Sale' and status = 'Active' and total - credited - paid > 0;
  if v_due <= 0 then raise exception 'This customer has no balance to pay'; end if;
  if p_amount > v_due then raise exception 'Only ₹% is pending for this customer', v_due; end if;

  for v_bill in
    select id, total - credited - paid as due from public.vouchers
     where business_id = p_business and party_id = p_party and kind = 'Sale' and status = 'Active' and total - credited - paid > 0
     order by date, created_at, length(number), number
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_bill.due);
    insert into public.payments (business_id, kind, party_id, party_name, date, amount, mode, reference, note, voucher_id, auto, created_by)
    values (p_business, 'In', v_party.id, v_party.name, v_date, v_take, p_mode, '', 'Balance payment', v_bill.id, false, auth.uid());
    v_left := v_left - v_take;
  end loop;

  return public._idem_finish(p_business, p_key, jsonb_build_object('balance', v_due - p_amount, 'paid', p_amount));
end $$;

revoke execute on function public.shop_balances(uuid), public.shop_receive_payment(uuid, uuid, numeric, text, uuid) from public, anon;
grant execute on function public.shop_balances(uuid), public.shop_receive_payment(uuid, uuid, numeric, text, uuid) to authenticated;
