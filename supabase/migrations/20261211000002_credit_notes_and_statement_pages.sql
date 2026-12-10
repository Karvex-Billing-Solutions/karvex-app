-- KARVEX — credit notes against sales invoices, and party statements read page by page
--
-- A credit note (section 34 CGST Act) is issued against one saved sales invoice to record goods returned
-- or a reduction in the price charged. The invoice itself is never changed: it stays as issued, and while
-- it has an active credit note it cannot be edited or cancelled. A credit note:
--   * credits at most what each invoice line was charged (taxable value per line, and, for returned goods,
--     quantity per line), across all of its active credit notes;
--   * uses the invoice line's discount and GST rate, and the invoice's place of supply (CGST+SGST or IGST);
--   * reduces what the customer owes on that invoice and in their ledger, the output GST and sales revenue
--     in the period of the credit note's date, and (for returned goods) puts the stock back and reduces the
--     cost of goods sold by the cost recorded on the invoice line;
--   * has its own number series per financial year (CN-0001), never reused; it can be cancelled (with a
--     reason), which reverses all of the above, but not edited or deleted.
-- Debit notes and purchase returns are not covered.

begin;

/* ------------------------------------------------------------------ */
/* 1. Tables                                                            */
/* ------------------------------------------------------------------ */

alter table public.vouchers add column credited numeric(14, 2) not null default 0,
  add constraint vouchers_credited_range check (credited >= 0 and credited <= total);

alter table public.voucher_counters drop constraint voucher_counters_kind_check;
alter table public.voucher_counters add constraint voucher_counters_kind_check check (kind in ('Sale', 'Purchase', 'CreditNote'));

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check (kind in ('Opening', 'Adjustment', 'Sale',
  'Purchase', 'Sale edited', 'Purchase edited', 'Sale cancelled', 'Purchase cancelled', 'Credit note', 'Credit note cancelled'));

create table public.credit_notes (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  voucher_id      uuid not null,
  party_id        uuid not null,
  party_name      text not null,
  number          text not null check (char_length(number) between 1 and 16 and number ~ '^[A-Za-z0-9/-]+$'),
  date            date not null,
  fy              smallint generated always as (public.fy_start_year(date)) stored,
  reason          text not null check (char_length(btrim(reason)) between 1 and 200),
  restock         boolean not null,
  place_of_supply text not null default '' check (char_length(place_of_supply) <= 2),
  inter_state     boolean not null,
  subtotal        numeric(14, 2) not null,
  discount        numeric(14, 2) not null,
  taxable         numeric(14, 2) not null,
  gst             numeric(14, 2) not null,
  cgst            numeric(14, 2) not null,
  sgst            numeric(14, 2) not null,
  igst            numeric(14, 2) not null,
  round_off       numeric(14, 2) not null,
  total           numeric(14, 2) not null check (total >= 0),
  status          text not null default 'Active' check (status in ('Active', 'Cancelled')),
  cancelled_at    timestamptz,
  cancelled_by    uuid references auth.users (id) on delete set null,
  cancel_reason   text not null default '' check (char_length(cancel_reason) <= 200),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, voucher_id) references public.vouchers (business_id, id),
  foreign key (business_id, party_id) references public.parties (business_id, id),
  check ((status = 'Cancelled') = (cancelled_at is not null)),
  check (taxable = subtotal - discount and gst = cgst + sgst + igst and total = taxable + gst + round_off
         and round_off between -1 and 1 and (inter_state or igst = 0) and (not inter_state or (cgst = 0 and sgst = 0)))
);
create unique index credit_notes_number_unique on public.credit_notes (business_id, fy, lower(number));
create index credit_notes_business_date_idx on public.credit_notes (business_id, date desc, created_at desc);
create index credit_notes_voucher_idx on public.credit_notes (voucher_id);
create index credit_notes_party_idx on public.credit_notes (business_id, party_id);

create table public.credit_note_lines (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null,
  credit_note_id uuid not null,
  line_no        integer not null,
  invoice_line   integer not null,
  item_id        uuid,
  name           text not null,
  hsn            text not null default '',
  unit           text not null default '',
  qty            numeric(14, 3) not null check (qty > 0),
  price          numeric(14, 2) not null check (price >= 0),
  discount       numeric(5, 2) not null check (discount between 0 and 100),
  gst_rate       numeric(5, 2) not null check (gst_rate between 0 and 100),
  cost           numeric(14, 2) not null default 0,
  taxable        numeric(14, 2) not null,
  tax            numeric(14, 2) not null,
  amount         numeric(14, 2) not null check (amount = taxable + tax),
  foreign key (business_id, credit_note_id) references public.credit_notes (business_id, id) on delete cascade,
  unique (credit_note_id, line_no)
);
create index credit_note_lines_note_idx on public.credit_note_lines (credit_note_id);

create trigger credit_notes_updated_at before update on public.credit_notes for each row execute function public.set_updated_at();
create trigger credit_notes_audit after insert or update or delete on public.credit_notes for each row execute function public.audit_row();
create trigger credit_note_lines_audit after insert or update or delete on public.credit_note_lines for each row execute function public.audit_row();
create trigger credit_notes_license before insert or update or delete on public.credit_notes for each row execute function public.require_license();
create trigger credit_note_lines_license before insert or update or delete on public.credit_note_lines for each row execute function public.require_license();

alter table public.credit_notes enable row level security;
alter table public.credit_note_lines enable row level security;
revoke all on public.credit_notes, public.credit_note_lines from anon, authenticated;
create policy credit_notes_select on public.credit_notes for select to authenticated
  using (business_id in (select public.my_business_ids()));
create policy credit_note_lines_select on public.credit_note_lines for select to authenticated
  using (business_id in (select public.my_business_ids()));
grant select on public.credit_notes, public.credit_note_lines to authenticated;

-- An invoice with an active credit note stays exactly as issued: no edits, no cancellation.
-- (Its running "paid" and "credited" figures still change. fy is generated, so it is not set yet in NEW here.)
create or replace function public.lock_credited_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.credit_notes where voucher_id = old.id and status = 'Active')
     and (to_jsonb(old) - 'paid' - 'credited' - 'updated_at' - 'fy') <> (to_jsonb(new) - 'paid' - 'credited' - 'updated_at' - 'fy') then
    raise exception 'Invoice % has a credit note, so it cannot be changed or cancelled. Cancel the credit note first.', old.number
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger vouchers_credit_lock before update on public.vouchers for each row execute function public.lock_credited_invoice();

/* ------------------------------------------------------------------ */
/* 2. Issuing and cancelling                                            */
/* ------------------------------------------------------------------ */

-- p: { idempotency_key, voucher_id, date, reason, restock (bool),
--      lines: [{ invoice_line (line_no on the invoice), qty, price (per unit, at most the invoice price) }] }
-- Returns { id, number }.
create or replace function public.save_credit_note(p_business uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_key     uuid;
  v_replay  jsonb;
  v_voucher uuid;
  v_date    date;
  v_inv     public.vouchers;
  v_reason  text := btrim(coalesce(p ->> 'reason', ''));
  v_restock boolean;
  v_lines   jsonb := coalesce(p -> 'lines', '[]'::jsonb);
  v_line    jsonb;
  v_ord     bigint;
  v_src     public.voucher_lines;
  v_qty numeric; v_price numeric; v_gross numeric; v_damt numeric; v_ltaxable numeric; v_ltax numeric;
  v_sub numeric := 0; v_dsum numeric := 0; v_taxable numeric := 0; v_gst numeric := 0; v_cgst numeric := 0;
  v_exact   numeric;
  v_total   numeric;
  v_room    numeric;
  v_calc    jsonb := '[]'::jsonb;
  v_seq     integer;
  v_number  text;
  v_id      uuid;
  v_short   record;
  v_over    record;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  begin
    v_key := nullif(p ->> 'idempotency_key', '')::uuid;
    v_voucher := nullif(p ->> 'voucher_id', '')::uuid;
    v_date := nullif(p ->> 'date', '')::date;
    v_restock := coalesce((p ->> 'restock')::boolean, false);
  exception when others then
    raise exception 'Some details of this credit note are not valid' using errcode = '22023';
  end;
  v_replay := public._idem_begin(p_business, v_key, 'save_credit_note');
  if v_replay is not null then return v_replay; end if;

  if v_reason = '' then raise exception 'Enter the reason for the credit note'; end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then raise exception 'Enter a quantity for at least one item'; end if;
  if jsonb_array_length(v_lines) > 200 then raise exception 'A credit note can have at most 200 items'; end if;

  -- Locking the invoice makes two credit notes (or a credit note and a payment) on it run one after the other.
  select * into v_inv from public.vouchers where id = v_voucher and business_id = p_business for update;
  if not found or v_inv.kind <> 'Sale' then raise exception 'Choose a sales invoice'; end if;
  if v_inv.status = 'Cancelled' then raise exception 'Invoice % is cancelled', v_inv.number; end if;
  if v_date is null then raise exception 'Select the credit note date'; end if;
  if v_date < v_inv.date then raise exception 'The credit note cannot be dated before invoice %', v_inv.number; end if;
  if v_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The credit note cannot be dated in the future'; end if;

  for v_line, v_ord in select e.value, e.ord from jsonb_array_elements(v_lines) with ordinality as e(value, ord) loop
    begin
      select * into v_src from public.voucher_lines where voucher_id = v_inv.id and line_no = (v_line ->> 'invoice_line')::integer;
    exception when others then
      raise exception 'An item on this credit note is not on the invoice';
    end;
    if not found then raise exception 'An item on this credit note is not on the invoice'; end if;
    v_qty   := public._num(v_line ->> 'qty', 'Quantity');
    v_price := coalesce(public._num(v_line ->> 'price', 'Rate'), v_src.price);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be more than 0', v_src.name; end if;
    if v_qty <> round(v_qty, 3) then raise exception 'Quantity for % can have at most 3 decimal places', v_src.name; end if;
    if v_qty > v_src.qty then raise exception 'Only % % of % were invoiced', v_src.qty, v_src.unit, v_src.name; end if;
    if v_price < 0 or v_price <> round(v_price, 2) then raise exception 'Rate for % is not valid', v_src.name; end if;
    if v_price > v_src.price then raise exception 'Rate for % cannot be more than the invoice rate (₹%)', v_src.name, v_src.price; end if;

    v_gross    := round(v_qty * v_price, 2);
    v_damt     := round(v_gross * v_src.discount / 100, 2);
    v_ltaxable := v_gross - v_damt;
    v_ltax     := round(v_ltaxable * v_src.gst_rate / 100, 2);
    v_sub      := v_sub + v_gross;
    v_dsum     := v_dsum + v_damt;
    v_taxable  := v_taxable + v_ltaxable;
    v_gst      := v_gst + v_ltax;
    v_cgst     := v_cgst + case when v_inv.inter_state then 0 else round(v_ltax / 2, 2) end;
    v_calc := v_calc || jsonb_build_array(jsonb_build_object(
      'ord', v_ord, 'invoice_line', v_src.line_no, 'item_id', v_src.item_id, 'name', v_src.name, 'hsn', v_src.hsn,
      'unit', v_src.unit, 'qty', v_qty, 'price', v_price, 'discount', v_src.discount, 'gst_rate', v_src.gst_rate,
      'cost', v_src.cost, 'taxable', v_ltaxable, 'tax', v_ltax));
  end loop;
  if v_taxable + v_gst <= 0 then raise exception 'The credit note amount must be more than zero'; end if;

  -- Per invoice line, across this and earlier active credit notes: value credited at most what was charged;
  -- goods returned at most what was sold.
  for v_over in
    with x as (
      select (c ->> 'invoice_line')::integer as ln, (c ->> 'taxable')::numeric as taxable,
             case when v_restock then (c ->> 'qty')::numeric else 0 end as qty
        from jsonb_array_elements(v_calc) c
      union all
      select l.invoice_line, l.taxable, case when n.restock then l.qty else 0 end
        from public.credit_note_lines l join public.credit_notes n on n.id = l.credit_note_id
       where n.voucher_id = v_inv.id and n.status = 'Active'
    ), t as (
      select ln, sum(taxable) as taxable, sum(qty) as qty from x group by ln
    )
    select vl.name, vl.unit, vl.qty as sold, vl.taxable as charged, t.qty as returned, t.taxable as credited
      from t join public.voucher_lines vl on vl.voucher_id = v_inv.id and vl.line_no = t.ln
     where t.taxable > vl.taxable or t.qty > vl.qty
  loop
    if v_over.credited > v_over.charged then
      raise exception 'Credit for % would be more than invoiced (taxable ₹% charged)', v_over.name, v_over.charged;
    end if;
    raise exception 'Returned quantity of % would be more than sold (% %)', v_over.name, v_over.sold, v_over.unit;
  end loop;

  v_exact := v_taxable + v_gst;
  v_total := round(v_exact, 0);
  -- Rounding each note to the rupee must not credit more than the invoice total in all.
  v_room := v_inv.total - v_inv.credited;
  if v_total > v_room and v_total - v_room <= 1 then v_total := v_room; end if;
  if v_total > v_room then raise exception 'Only ₹% of invoice % is left to credit', v_room, v_inv.number; end if;
  if v_total <= 0 then raise exception 'The credit note amount rounds to ₹0'; end if;

  -- Number: CN-0001 per financial year, never reused.
  loop
    insert into public.voucher_counters as c (business_id, kind, fy, last_seq) values (p_business, 'CreditNote', public.fy_start_year(v_date), 1)
    on conflict (business_id, kind, fy) do update set last_seq = c.last_seq + 1
    returning c.last_seq into v_seq;
    v_number := 'CN-' || case when v_seq < 10000 then lpad(v_seq::text, 4, '0') else v_seq::text end;
    exit when not exists (select 1 from public.credit_notes where business_id = p_business
                           and fy = public.fy_start_year(v_date) and lower(number) = lower(v_number));
  end loop;

  insert into public.credit_notes (business_id, voucher_id, party_id, party_name, number, date, reason, restock, place_of_supply,
                                   inter_state, subtotal, discount, taxable, gst, cgst, sgst, igst, round_off, total, created_by)
  values (p_business, v_inv.id, v_inv.party_id, v_inv.party_name, v_number, v_date, v_reason, v_restock, v_inv.place_of_supply,
          v_inv.inter_state, v_sub, v_dsum, v_taxable, v_gst, v_cgst,
          case when v_inv.inter_state then 0 else v_gst - v_cgst end, case when v_inv.inter_state then v_gst else 0 end,
          v_total - v_exact, v_total, auth.uid())
  returning id into v_id;

  insert into public.credit_note_lines (business_id, credit_note_id, line_no, invoice_line, item_id, name, hsn, unit, qty, price,
                                        discount, gst_rate, cost, taxable, tax, amount)
  select p_business, v_id, (c ->> 'ord')::integer, (c ->> 'invoice_line')::integer, (c ->> 'item_id')::uuid, c ->> 'name',
         c ->> 'hsn', c ->> 'unit', (c ->> 'qty')::numeric, (c ->> 'price')::numeric, (c ->> 'discount')::numeric,
         (c ->> 'gst_rate')::numeric, (c ->> 'cost')::numeric, (c ->> 'taxable')::numeric, (c ->> 'tax')::numeric,
         (c ->> 'taxable')::numeric + (c ->> 'tax')::numeric
    from jsonb_array_elements(v_calc) c;

  update public.vouchers set credited = credited + v_total where id = v_inv.id;

  if v_restock then
    perform 1 from public.items where business_id = p_business
       and id in (select (c ->> 'item_id')::uuid from jsonb_array_elements(v_calc) c) order by id for update;
    with d as (
      select (c ->> 'item_id')::uuid as item_id, sum((c ->> 'qty')::numeric) as d
        from jsonb_array_elements(v_calc) c where c ->> 'item_id' is not null group by 1
    ), upd as (
      update public.items i set stock = i.stock + d.d from d where i.id = d.item_id and i.business_id = p_business
      returning i.id, i.stock, d.d
    )
    insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, voucher_id, created_by)
    select p_business, upd.id, upd.d, upd.stock, 'Credit note', v_number, v_inv.id, auth.uid() from upd;
  end if;

  return public._idem_finish(p_business, v_key, jsonb_build_object('id', v_id, 'number', v_number));
end $$;

create or replace function public.cancel_credit_note(p_business uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cn     public.credit_notes;
  v_short  record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if v_reason = '' then raise exception 'Enter a reason for cancelling'; end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;
  select * into v_cn from public.credit_notes where id = p_id and business_id = p_business for update;
  if not found then raise exception 'This credit note no longer exists'; end if;
  if v_cn.status = 'Cancelled' then return; end if; -- already done: a retry is harmless
  perform 1 from public.vouchers where id = v_cn.voucher_id for update;

  if v_cn.restock then
    perform 1 from public.items where id in (select item_id from public.credit_note_lines where credit_note_id = p_id)
     order by id for update;
    for v_short in
      select i.name, i.stock, i.unit from public.credit_note_lines l join public.items i on i.id = l.item_id
       where l.credit_note_id = p_id group by i.id, i.name, i.stock, i.unit having i.stock - sum(l.qty) < 0
    loop
      raise exception 'Cannot cancel %. Not enough stock for %: only % % available', v_cn.number, v_short.name,
        trim(trailing '.' from trim(trailing '0' from v_short.stock::text)), v_short.unit using errcode = '23514';
    end loop;
    with d as (
      select item_id, -sum(qty) as d from public.credit_note_lines where credit_note_id = p_id and item_id is not null group by item_id
    ), upd as (
      update public.items i set stock = i.stock + d.d from d where i.id = d.item_id returning i.id, i.stock, d.d
    )
    insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, voucher_id, created_by)
    select p_business, upd.id, upd.d, upd.stock, 'Credit note cancelled', v_cn.number, v_cn.voucher_id, auth.uid() from upd;
  end if;

  update public.vouchers set credited = credited - v_cn.total where id = v_cn.voucher_id;
  update public.credit_notes set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = p_id;
end $$;

/* ------------------------------------------------------------------ */
/* 3. Payments: a bill's due amount is its total less payments and credit notes */
/* ------------------------------------------------------------------ */

create or replace function public.check_bill_overpayment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := case when tg_op = 'DELETE' then old.voucher_id else new.voucher_id end;
  v_total numeric;
  v_paid  numeric;
begin
  if v_id is null then return null; end if;
  select total - credited into v_total from public.vouchers where id = v_id and status = 'Active';
  if not found then return null; end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where voucher_id = v_id and status = 'Active';
  -- Only a payment that adds to what was already paid can break the limit (a credit note issued after
  -- a payment may leave a bill paid beyond its reduced total; that is an advance in the ledger).
  if v_paid > v_total and (tg_op = 'INSERT' or new.amount > old.amount or new.voucher_id is distinct from old.voucher_id
                           or (new.status = 'Active' and old.status <> 'Active')) then
    raise exception 'Payments against this bill are more than its total' using errcode = '23514';
  end if;
  return null;
end $$;

-- save_payment: unchanged from 20261210000001 except that the amount due on a bill now excludes its credit notes.
create or replace function public.save_payment(p_business uuid, p_id uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_key     uuid;
  v_replay  jsonb;
  v_kind    text := p ->> 'kind';
  v_party   public.parties;
  v_old     public.payments;
  v_bill    public.vouchers;
  v_voucher uuid;
  v_amount  numeric := coalesce(public._num(p ->> 'amount', 'Amount'), 0);
  v_date    date;
  v_mode    text := coalesce(p ->> 'mode', '');
  v_ref     text := btrim(coalesce(p ->> 'reference', ''));
  v_note    text := btrim(coalesce(p ->> 'note', ''));
  v_due     numeric;
  v_id      uuid;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  begin
    v_key := nullif(p ->> 'idempotency_key', '')::uuid;
    v_voucher := nullif(p ->> 'voucher_id', '')::uuid;
    v_date := nullif(p ->> 'date', '')::date;
  exception when others then
    raise exception 'Some details of this payment are not valid' using errcode = '22023';
  end;
  v_replay := public._idem_begin(p_business, v_key, 'save_payment');
  if v_replay is not null then return (v_replay ->> 'id')::uuid; end if;

  if v_kind is null or v_kind not in ('In', 'Out') then raise exception 'Invalid payment type'; end if;
  begin
    select * into v_party from public.parties
     where id = nullif(p ->> 'party_id', '')::uuid and business_id = p_business
       and type = case v_kind when 'In' then 'Customer' else 'Supplier' end;
  exception when others then
    raise exception 'Select a %', case v_kind when 'In' then 'customer' else 'supplier' end;
  end;
  if not found then raise exception 'Select a %', case v_kind when 'In' then 'customer' else 'supplier' end; end if;
  if v_date is null then raise exception 'Select the payment date'; end if;
  if v_date > (now() at time zone 'Asia/Kolkata')::date + 366 or v_date < date '2000-01-01' then
    raise exception 'The payment date is not valid';
  end if;
  if v_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if v_amount <> round(v_amount, 2) then raise exception 'Amount can have at most 2 decimal places'; end if;
  if v_amount >= 1e12 then raise exception 'Amount is too large'; end if;
  if v_mode not in ('Cash', 'UPI', 'Bank', 'Cheque') then raise exception 'Invalid payment mode'; end if;
  if char_length(v_ref) > 50 then raise exception 'Reference is too long (50 characters at most)'; end if;
  if char_length(v_note) > 200 then raise exception 'Note is too long (200 characters at most)'; end if;

  if p_id is not null then
    select * into v_old from public.payments where id = p_id and business_id = p_business for update;
    if not found then raise exception 'This payment no longer exists'; end if;
    if v_old.status = 'Cancelled' then raise exception 'Cancelled payments cannot be changed'; end if;
    if v_old.kind <> v_kind then raise exception 'A payment in cannot be changed into a payment out'; end if;
  end if;

  if v_voucher is not null then
    -- Locking the bill makes two payments against it run one after the other.
    select * into v_bill from public.vouchers where id = v_voucher and business_id = p_business for update;
    if not found or v_bill.party_id <> v_party.id or v_bill.kind <> (case v_kind when 'In' then 'Sale' else 'Purchase' end) then
      raise exception 'The selected bill does not belong to this party';
    end if;
    if v_bill.status = 'Cancelled' then raise exception 'Bill % is cancelled', v_bill.number; end if;
    select v_bill.total - v_bill.credited - coalesce(sum(amount), 0) into v_due
      from public.payments where voucher_id = v_voucher and status = 'Active' and id is distinct from p_id;
    if v_amount > v_due then raise exception 'Only ₹% is due on %', v_due, v_bill.number; end if;
  end if;

  if v_old.id is not null then
    update public.payments set party_id = v_party.id, party_name = v_party.name, date = v_date,
           amount = v_amount, mode = v_mode, reference = v_ref, note = v_note, voucher_id = v_voucher,
           auto = v_old.auto and v_old.voucher_id is not distinct from v_voucher
     where id = v_old.id
    returning id into v_id;
  else
    insert into public.payments (business_id, kind, party_id, party_name, date, amount, mode, reference, note, voucher_id, auto, created_by)
    values (p_business, v_kind, v_party.id, v_party.name, v_date, v_amount, v_mode, v_ref, v_note, v_voucher, false, auth.uid())
    returning id into v_id;
  end if;
  perform public._idem_finish(p_business, v_key, jsonb_build_object('id', v_id));
  return v_id;
end $function$;

/* ------------------------------------------------------------------ */
/* 4. Reads                                                             */
/* ------------------------------------------------------------------ */

create or replace view public.bill_rows with (security_invoker = true) as
select v.id, v.business_id, v.kind, v.number, v.party_id, v.party_name, v.date, v.due_date, v.place_of_supply,
       v.inter_state, v.vehicle_number, v.boxes, v.notes, v.subtotal, v.discount, v.taxable, v.gst, v.cgst, v.sgst,
       v.igst, v.round_off, v.total, v.status as record_status, v.cancel_reason, v.cancelled_at, v.created_at,
       case when v.status = 'Cancelled' then 0 else v.paid end as paid,
       case when v.status = 'Cancelled' then 0 else greatest(v.total - v.credited - v.paid, 0) end as balance,
       public.bill_status(v.status, v.total - v.credited, v.paid, v.due_date) as status,
       case when v.status = 'Cancelled' then 0 else v.credited end as credited
  from public.vouchers v;

create or replace view public.party_balance_rows with (security_invoker = true) as
select p.id, p.business_id, p.name, p.type, p.phone, p.email, p.gstin, p.address, p.city, p.state, p.opening_balance,
       p.updated_at,
       coalesce(b.billed, 0) as billed,
       coalesce(y.paid, 0) as paid,
       p.opening_balance + coalesce(b.billed, 0) - coalesce(c.credited, 0) - coalesce(y.paid, 0) as balance,
       coalesce(c.credited, 0) as credited
  from public.parties p
  left join lateral (
    select sum(v.total) as billed from public.vouchers v
     where v.business_id = p.business_id and v.party_id = p.id and v.status = 'Active'
       and v.kind = case p.type when 'Customer' then 'Sale' else 'Purchase' end
  ) b on true
  left join lateral (
    select sum(n.total) as credited from public.credit_notes n
     where n.business_id = p.business_id and n.party_id = p.id and n.status = 'Active'
  ) c on true
  left join lateral (
    select sum(x.amount) as paid from public.payments x
     where x.business_id = p.business_id and x.party_id = p.id and x.status = 'Active'
       and x.kind = case p.type when 'Customer' then 'In' else 'Out' end
  ) y on true;

create or replace function public.list_credit_notes(p_business uuid, p_search text default '', p_limit integer default 50,
                                                    p_offset integer default 0) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with f as (
    select n.id, n.number, n.date, n.party_id, n.party_name, n.voucher_id, v.number as invoice_number, n.reason, n.restock,
           n.taxable, n.gst, n.total, n.status as record_status, n.cancel_reason, n.created_at
      from public.credit_notes n join public.vouchers v on v.id = n.voucher_id
     where n.business_id = p_business
       and (coalesce(p_search, '') = '' or n.number ilike public.like_pattern(p_search)
            or n.party_name ilike public.like_pattern(p_search) or v.number ilike public.like_pattern(p_search))
  ), page as (
    select * from f order by date desc, created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by page.date desc, page.created_at desc, page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'total', (select coalesce(sum(total), 0) from f where record_status = 'Active')
  )
$$;

-- Shaped like get_bill, for printing, plus the invoice it is against and its reason.
create or replace function public.get_credit_note(p_business uuid, p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(n) - 'business_id' - 'status' || jsonb_build_object(
    'kind', 'CreditNote', 'record_status', n.status, 'invoice_number', v.number, 'invoice_date', v.date,
    'due_date', null, 'vehicle_number', '', 'boxes', 0, 'notes', '', 'paid', 0, 'balance', 0, 'status',
    case n.status when 'Cancelled' then 'Cancelled' else 'Paid' end,
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'item_id', l.item_id, 'name', l.name, 'hsn', l.hsn, 'unit', l.unit, 'qty', l.qty, 'price', l.price,
        'discount', l.discount, 'gst_rate', l.gst_rate, 'cost', l.cost, 'taxable', l.taxable, 'tax', l.tax, 'amount', l.amount
      ) order by l.line_no) from public.credit_note_lines l where l.credit_note_id = n.id), '[]'::jsonb)
  )
  from public.credit_notes n join public.vouchers v on v.id = n.voucher_id
  where n.business_id = p_business and n.id = p_id
$$;

-- What can still be credited on each line of an invoice (for the credit note form).
create or replace function public.creditable_lines(p_business uuid, p_voucher uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'line_no', l.line_no, 'item_id', l.item_id, 'name', l.name, 'hsn', l.hsn, 'unit', l.unit, 'qty', l.qty,
      'price', l.price, 'discount', l.discount, 'gst_rate', l.gst_rate, 'taxable', l.taxable,
      'credited_taxable', coalesce(c.taxable, 0), 'returned_qty', coalesce(c.qty, 0)
    ) order by l.line_no), '[]'::jsonb)
    from public.voucher_lines l
    join public.vouchers v on v.id = l.voucher_id and v.business_id = p_business
    left join lateral (
      select sum(cl.taxable) as taxable, sum(cl.qty) filter (where n.restock) as qty
        from public.credit_note_lines cl join public.credit_notes n on n.id = cl.credit_note_id
       where n.voucher_id = l.voucher_id and n.status = 'Active' and cl.invoice_line = l.line_no
    ) c on true
   where l.voucher_id = p_voucher
$$;

-- One page of a party's statement (bills, credit notes, payments) with a running balance.
-- opening = the party's opening balance; page_opening = balance just before the first row of this page;
-- closing = balance after the last row of the whole statement. Pages of at most 500 rows.
drop function public.party_statement(uuid, uuid);
create or replace function public.party_statement(p_business uuid, p_party uuid, p_limit integer default 100,
                                                  p_offset integer default 0) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with p as (
    select * from public.parties where business_id = p_business and id = p_party
  ), raw as (
    select v.id as key, v.date, case v.kind when 'Sale' then 'Sale' else 'Purchase' end as type, v.number as ref,
           v.total as bill, 0::numeric as paid, v.created_at
      from public.vouchers v, p
     where v.business_id = p_business and v.party_id = p_party and v.status = 'Active'
       and v.kind = case p.type when 'Customer' then 'Sale' else 'Purchase' end
    union all
    select n.id, n.date, 'Credit note', n.number || ' · against ' || v.number, 0, n.total, n.created_at
      from public.credit_notes n join public.vouchers v on v.id = n.voucher_id
     where n.business_id = p_business and n.party_id = p_party and n.status = 'Active'
    union all
    select x.id, x.date, case p.type when 'Customer' then 'Payment received' else 'Payment made' end,
           concat_ws(' · ', nullif(v.number, ''), x.mode, nullif(x.reference, '')), 0, x.amount, x.created_at
      from public.payments x cross join p left join public.vouchers v on v.id = x.voucher_id
     where x.business_id = p_business and x.party_id = p_party and x.status = 'Active'
       and x.kind = case p.type when 'Customer' then 'In' else 'Out' end
  ), s as (
    select raw.*, (select opening_balance from p) + sum(bill - paid) over (order by date, bill desc, created_at, key) as balance,
           row_number() over (order by date, bill desc, created_at, key) as n
      from raw
  ), page as (
    select * from s where n > greatest(coalesce(p_offset, 0), 0) order by n limit public.page_limit(p_limit)
  )
  select jsonb_build_object(
    'opening', (select opening_balance from p),
    'page_opening', coalesce((select balance - bill + paid from page order by n limit 1),
                             (select balance from s order by n desc limit 1), (select opening_balance from p)),
    'closing', coalesce((select balance from s order by n desc limit 1), (select opening_balance from p)),
    'count', (select count(*) from s),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'date', date, 'type', type, 'ref', ref, 'bill', bill,
                        'paid', paid, 'balance', balance) order by n) from page), '[]'::jsonb)
  )
$$;

-- Credit notes reduce revenue and output GST in the period of their own date; returned goods also
-- reduce the cost of goods sold by the cost recorded on the invoice line.
create or replace function public.pnl(p_business uuid, p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with s as (
    select coalesce(sum(taxable), 0) as revenue, coalesce(sum(gst), 0) as gst_out, coalesce(sum(total), 0) as gross_sales, count(*) as n
      from public.vouchers where business_id = p_business and kind = 'Sale' and status = 'Active' and date between p_from and p_to
  ), cn as (
    select coalesce(sum(taxable), 0) as taxable, coalesce(sum(gst), 0) as gst, coalesce(sum(total), 0) as total
      from public.credit_notes where business_id = p_business and status = 'Active' and date between p_from and p_to
  ), c as (
    select coalesce(round(sum(l.qty * l.cost), 2), 0) as cogs
      from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
     where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
  ), cr as (
    select coalesce(round(sum(l.qty * l.cost), 2), 0) as cogs
      from public.credit_note_lines l join public.credit_notes n on n.id = l.credit_note_id
     where n.business_id = p_business and n.status = 'Active' and n.restock and n.date between p_from and p_to
  ), pu as (
    select coalesce(sum(taxable), 0) as purchases, coalesce(sum(gst), 0) as gst_in, count(*) as n
      from public.vouchers where business_id = p_business and kind = 'Purchase' and status = 'Active' and date between p_from and p_to
  ), e as (
    select coalesce(sum(amount), 0) as expenses, count(*) as n
      from public.expenses where business_id = p_business and status = 'Active' and date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue', s.revenue - cn.taxable, 'cogs', c.cogs - cr.cogs, 'grossProfit', s.revenue - cn.taxable - (c.cogs - cr.cogs),
    'operatingExpenses', e.expenses,
    'netProfit', s.revenue - cn.taxable - (c.cogs - cr.cogs) - e.expenses, 'purchases', pu.purchases,
    'gstOut', s.gst_out - cn.gst, 'gstIn', pu.gst_in,
    'salesTotal', s.gross_sales - cn.total, 'salesCount', s.n, 'purchaseCount', pu.n, 'expenseCount', e.n,
    'creditNotes', cn.total
  ) from s, cn, c, cr, pu, e
$$;

create or replace function public.pnl_series(p_business uuid, p_from date, p_to date, p_bucket text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with b as (
    select (case when p_bucket = 'month' then date_trunc('month', d) else d end)::date as bucket, src, amt
      from (
        select v.date as d, 'rev' as src, v.taxable as amt from public.vouchers v
         where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
        union all
        select n.date, 'rev', -n.taxable from public.credit_notes n
         where n.business_id = p_business and n.status = 'Active' and n.date between p_from and p_to
        union all
        select v.date, 'cogs', l.qty * l.cost from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
         where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
        union all
        select n.date, 'cogs', -(l.qty * l.cost) from public.credit_note_lines l join public.credit_notes n on n.id = l.credit_note_id
         where n.business_id = p_business and n.status = 'Active' and n.restock and n.date between p_from and p_to
        union all
        select e.date, 'exp', e.amount from public.expenses e
         where e.business_id = p_business and e.status = 'Active' and e.date between p_from and p_to
      ) x
  )
  select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket, 'revenue', rev, 'cogs', cogs, 'expenses', exp) order by bucket), '[]'::jsonb)
    from (
      select bucket,
             coalesce(sum(amt) filter (where src = 'rev'), 0) as rev,
             coalesce(round(sum(amt) filter (where src = 'cogs'), 2), 0) as cogs,
             coalesce(sum(amt) filter (where src = 'exp'), 0) as exp
        from b group by bucket
    ) g
$$;

-- Output GST (sales) is net of credit notes dated in the period, by rate.
create or replace function public.gst_summary(p_business uuid, p_kind text, p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('rate', rate, 'taxable', taxable, 'cgst', cgst, 'sgst', sgst, 'igst', igst,
                                               'tax', cgst + sgst + igst) order by rate), '[]'::jsonb)
    from (
      select rate, sum(taxable) as taxable, sum(cgst) as cgst, sum(sgst) as sgst, sum(igst) as igst
        from (
          select l.gst_rate as rate, l.taxable,
                 case when v.inter_state then 0 else round(l.tax / 2, 2) end as cgst,
                 case when v.inter_state then 0 else l.tax - round(l.tax / 2, 2) end as sgst,
                 case when v.inter_state then l.tax else 0 end as igst
            from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
           where v.business_id = p_business and v.kind = p_kind and v.status = 'Active' and v.date between p_from and p_to
          union all
          select l.gst_rate, -l.taxable,
                 -(case when n.inter_state then 0 else round(l.tax / 2, 2) end),
                 -(case when n.inter_state then 0 else l.tax - round(l.tax / 2, 2) end),
                 -(case when n.inter_state then l.tax else 0 end)
            from public.credit_note_lines l join public.credit_notes n on n.id = l.credit_note_id
           where p_kind = 'Sale' and n.business_id = p_business and n.status = 'Active' and n.date between p_from and p_to
        ) x
       group by rate
    ) r
$$;

/* ------------------------------------------------------------------ */
/* 5. Grants                                                            */
/* ------------------------------------------------------------------ */

revoke execute on function public.lock_credited_invoice(), public.save_credit_note(uuid, jsonb),
  public.cancel_credit_note(uuid, uuid, text), public.list_credit_notes(uuid, text, integer, integer),
  public.get_credit_note(uuid, uuid), public.creditable_lines(uuid, uuid),
  public.party_statement(uuid, uuid, integer, integer)
from public, anon, authenticated;
grant execute on function public.save_credit_note(uuid, jsonb), public.cancel_credit_note(uuid, uuid, text),
  public.list_credit_notes(uuid, text, integer, integer), public.get_credit_note(uuid, uuid),
  public.creditable_lines(uuid, uuid), public.party_statement(uuid, uuid, integer, integer)
to authenticated;

commit;
