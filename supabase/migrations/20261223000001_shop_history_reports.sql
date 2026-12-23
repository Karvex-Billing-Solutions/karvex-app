-- KARVEX Shop: two histories the owner asked for.
--   1. Balance payments: who received each payment, when, how much, and what the customer still owed after it.
--   2. Stock added: on which date which item came in, at what price, how many pieces, and the total value.
-- Both are written by the database itself (never by the browser) and read through functions.

/* ------------------------------------------------------------------ */
/* 1. Balance payments                                                  */
/* ------------------------------------------------------------------ */
create table public.shop_balance_receipts (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses (id) on delete cascade,
  party_id      uuid references public.parties (id) on delete set null,
  party_name    text not null,
  phone         text not null default '',
  amount        numeric(14, 2) not null check (amount > 0),
  mode          text not null check (mode in ('Cash', 'UPI', 'Bank')),
  balance_after numeric(14, 2) check (balance_after >= 0),  -- null for payments entered before this history existed
  received_by   uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index shop_balance_receipts_business_idx on public.shop_balance_receipts (business_id, created_at desc);
alter table public.shop_balance_receipts enable row level security;
revoke all on public.shop_balance_receipts from public, anon, authenticated;

-- Payments already entered: one receipt per payment entry (it may have been spread over several bills).
insert into public.shop_balance_receipts (business_id, party_id, party_name, phone, amount, mode, balance_after, received_by, created_at)
select y.business_id, y.party_id, max(y.party_name), coalesce(max(p.phone), ''), sum(y.amount), y.mode, null, y.created_by, y.created_at
  from public.payments y
  join public.businesses b on b.id = y.business_id and b.product = 'shop'
  left join public.parties p on p.id = y.party_id
 where y.note = 'Balance payment' and y.kind = 'In' and y.mode in ('Cash', 'UPI', 'Bank')
 group by y.business_id, y.party_id, y.mode, y.created_by, y.created_at;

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

  insert into public.shop_balance_receipts (business_id, party_id, party_name, phone, amount, mode, balance_after, received_by)
  values (p_business, v_party.id, v_party.name, coalesce(v_party.phone, ''), p_amount, p_mode, v_due - p_amount, auth.uid());

  return public._idem_finish(p_business, p_key, jsonb_build_object('balance', v_due - p_amount, 'paid', p_amount));
end $$;

-- Name shown for the person who did something in a shop: Owner, the counter's username, or Staff.
create or replace function public._shop_person(p_business uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case m.role when 'owner' then 'Owner' when 'counter' then split_part(u.email, '@', 1) else 'Staff' end
      from public.business_members m join auth.users u on u.id = m.user_id
     where m.business_id = p_business and m.user_id = p_user), case when p_user is null then '' else 'Removed login' end)
$$;
revoke execute on function public._shop_person(uuid, uuid) from public, anon, authenticated;

create or replace function public.shop_balance_history(p_business uuid, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_business) then
    raise exception 'You do not have permission to see this business' using errcode = '42501';
  end if;
  p_limit := least(greatest(coalesce(p_limit, 50), 1), 500);
  p_offset := greatest(coalesce(p_offset, 0), 0);
  return jsonb_build_object(
    'count', (select count(*) from public.shop_balance_receipts where business_id = p_business),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'date', (r.created_at at time zone 'Asia/Kolkata')::date, 'at', r.created_at,
               'name', r.party_name, 'phone', r.phone, 'amount', r.amount, 'mode', r.mode,
               'balanceAfter', r.balance_after, 'receivedBy', public._shop_person(p_business, r.received_by))
             order by r.created_at desc, r.id)
        from (select * from public.shop_balance_receipts where business_id = p_business
               order by created_at desc, id limit p_limit offset p_offset) r), '[]'::jsonb));
end $$;

/* ------------------------------------------------------------------ */
/* 2. Stock added                                                       */
/* ------------------------------------------------------------------ */
create table public.shop_stock_added (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  item_id     uuid,
  item_name   text not null,
  size        text not null default '',
  price       numeric(14, 2) not null check (price >= 0),
  pieces      numeric(14, 3) not null check (pieces > 0),
  added_on    date not null,
  request_key uuid,
  added_by    uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (business_id, item_id) references public.items (business_id, id) on delete set null (item_id),
  unique (business_id, request_key)
);
create index shop_stock_added_business_idx on public.shop_stock_added (business_id, added_on desc, created_at desc);
alter table public.shop_stock_added enable row level security;
revoke all on public.shop_stock_added from public, anon, authenticated;

-- Already in the shop: each new item's first stock, and each "pieces received" since.
insert into public.shop_stock_added (business_id, item_id, item_name, size, price, pieces, added_on, added_by, created_at)
select m.business_id, m.item_id, i.name, coalesce(i.size, ''), i.sale_price, m.change,
       case when m.kind = 'Adjustment' and m.reason ~ '^Received [0-9]{2} [A-Za-z]{3} [0-9]{4}$'
            then to_date(substring(m.reason from 10), 'DD Mon YYYY')
            else (m.created_at at time zone 'Asia/Kolkata')::date end,
       m.created_by, m.created_at
  from public.stock_movements m
  join public.items i on i.id = m.item_id and i.business_id = m.business_id
  join public.businesses b on b.id = m.business_id and b.product = 'shop'
 where m.change > 0 and (m.kind = 'Opening' or (m.kind = 'Adjustment' and m.reason like 'Received %'));

-- A new item with pieces is stock added on its received date, at its price.
create or replace function public._shop_log_new_item() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stock > 0 and exists (select 1 from public.businesses where id = new.business_id and product = 'shop') then
    insert into public.shop_stock_added (business_id, item_id, item_name, size, price, pieces, added_on, added_by)
    values (new.business_id, new.id, new.name, coalesce(new.size, ''), new.sale_price, new.stock,
            coalesce(new.received_on, (now() at time zone 'Asia/Kolkata')::date), auth.uid());
  end if;
  return null;
end $$;
revoke execute on function public._shop_log_new_item() from public, anon, authenticated;
create trigger items_shop_stock_added after insert on public.items for each row execute function public._shop_log_new_item();

create or replace function public.shop_receive_stock(p_business uuid, p_item uuid, p_qty numeric, p_date date, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_item public.items;
begin
  if p_date is null then raise exception 'Enter the date the stock was received'; end if;
  if p_date > current_date + 1 then raise exception 'The date received cannot be in the future'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter the number of pieces received'; end if;
  -- adjust_stock checks the caller may change this business, records the movement and is safe to retry.
  r := public.adjust_stock(p_business, p_item, p_qty, 'Received ' || to_char(p_date, 'DD Mon YYYY'), p_key);
  update public.items set received_on = greatest(coalesce(received_on, p_date), p_date)
   where business_id = p_business and id = p_item
  returning * into v_item;
  -- The same request sent again is logged once.
  insert into public.shop_stock_added (business_id, item_id, item_name, size, price, pieces, added_on, request_key, added_by)
  values (p_business, p_item, v_item.name, coalesce(v_item.size, ''), v_item.sale_price, p_qty, p_date, p_key, auth.uid())
  on conflict (business_id, request_key) do nothing;
  return r;
end $$;

-- Owner and staff only: a billing counter does not see stock.
create or replace function public.shop_stock_report(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.my_business_ids() b where b = p_business) then
    raise exception 'You do not have permission to see this business' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Choose a valid date range'; end if;
  if p_to - p_from > 366 then raise exception 'Choose at most one year'; end if;
  return (
    select jsonb_build_object(
      'rows', coalesce(jsonb_agg(jsonb_build_object(
                'id', s.id, 'date', s.added_on, 'name', s.item_name, 'size', s.size, 'price', s.price,
                'pieces', s.pieces, 'total', round(s.price * s.pieces, 2), 'addedBy', public._shop_person(p_business, s.added_by))
              order by s.added_on desc, s.created_at desc), '[]'::jsonb),
      'pieces', coalesce(sum(s.pieces), 0),
      'total', coalesce(sum(round(s.price * s.pieces, 2)), 0))
      from public.shop_stock_added s
     where s.business_id = p_business and s.added_on between p_from and p_to);
end $$;

revoke execute on function public.shop_balance_history(uuid, int, int), public.shop_stock_report(uuid, date, date) from public, anon;
grant execute on function public.shop_balance_history(uuid, int, int), public.shop_stock_report(uuid, date, date) to authenticated;
