-- KARVEX — invoice numbering past 9999, and indexes for the save path
--
-- 1. Auto-numbering used lpad(seq, 4, '0'), which cuts 10000 down to "1000". Once a business passed
--    9,999 bills of one kind in a financial year, the next save found "…1000" taken, took the next
--    number, cut it to "1000" again, and looped forever (the request hung until it timed out).
--    Numbers are still padded to 4 digits; from 10000 on they are written in full (INV-10000).
-- 2. The "is this number taken?" check for purchases had no index on (business, fy, number), so it
--    read every purchase of the business. Same for the request-key cleanup, which read all old keys.
--
-- Only save_voucher changes; its body is otherwise identical to 20261210000001.

begin;

CREATE OR REPLACE FUNCTION public.save_voucher(p_business uuid, p_id uuid, p jsonb)
 RETURNS jsonb
language plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_key        uuid;
  v_replay     jsonb;
  v_kind       text := p ->> 'kind';
  v_party_type text;
  v_name       text := btrim(coalesce(p ->> 'party_name', ''));
  v_number     text := btrim(coalesce(p ->> 'number', ''));
  v_pos        text := coalesce(p ->> 'place_of_supply', '');
  v_vehicle    text := upper(btrim(coalesce(p ->> 'vehicle_number', '')));
  v_notes      text := btrim(coalesce(p ->> 'notes', ''));
  v_boxes      numeric := coalesce(public._num(p ->> 'boxes', 'Number of boxes'), 0);
  v_date       date;
  v_due        date;
  v_paid_now   numeric := coalesce(public._num(p ->> 'paid_now', 'Amount paid'), 0);
  v_mode       text := coalesce(nullif(p ->> 'pay_mode', ''), 'Cash');
  v_lines      jsonb := coalesce(p -> 'lines', '[]'::jsonb);
  v_biz        public.businesses;
  v_old        public.vouchers;
  v_old_lines  jsonb := '[]'::jsonb;
  v_party      public.parties;
  v_item       public.items;
  v_line       jsonb;
  v_ord        bigint;
  v_calc       jsonb := '[]'::jsonb;
  v_qty numeric; v_price numeric; v_disc numeric; v_rate numeric;
  v_gross numeric; v_damt numeric; v_ltaxable numeric; v_ltax numeric;
  v_sub numeric := 0; v_dsum numeric := 0; v_taxable numeric := 0; v_gst numeric := 0; v_cgst numeric := 0;
  v_exact numeric; v_total numeric; v_other_paid numeric := 0;
  v_inter      boolean;
  v_vid        uuid;
  v_fy         smallint;
  v_prefix     text;
  v_seq        integer;
  v_auto_id    uuid;
  v_short      record;
  v_hsn        text;
  v_unit       text;
  v_result     jsonb;
  v_move_kind  text;
  v_delta      jsonb;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  begin
    v_key := nullif(p ->> 'idempotency_key', '')::uuid;
  exception when others then
    raise exception 'This request key is not valid. Refresh the page and try again.' using errcode = '22023';
  end;
  v_replay := public._idem_begin(p_business, v_key, 'save_voucher');
  if v_replay is not null then return v_replay; end if;

  -- Validate the header.
  if v_kind is null or v_kind not in ('Sale', 'Purchase') then raise exception 'Invalid bill type'; end if;
  v_party_type := case v_kind when 'Sale' then 'Customer' else 'Supplier' end;
  if v_name = '' then raise exception 'Enter the % name', lower(v_party_type); end if;
  if char_length(v_name) > 200 then raise exception 'The % name is too long', lower(v_party_type); end if;
  begin
    v_date := nullif(p ->> 'date', '')::date;
    v_due  := nullif(p ->> 'due_date', '')::date;
  exception when others then
    raise exception 'Enter a valid date';
  end;
  if v_date is null then raise exception 'Select the bill date'; end if;
  if v_date > (now() at time zone 'Asia/Kolkata')::date + 366 or v_date < date '2000-01-01' then
    raise exception 'The bill date is not valid';
  end if;
  if v_due is not null and v_due < v_date then raise exception 'Due date cannot be before the bill date'; end if;
  if v_pos <> '' and v_pos !~ '^[0-9]{2}$' then raise exception 'Place of supply is not valid'; end if;
  if char_length(v_vehicle) > 20 then raise exception 'Vehicle number is too long'; end if;
  if char_length(v_notes) > 500 then raise exception 'Notes are too long (500 characters at most)'; end if;
  if v_boxes < 0 or v_boxes <> round(v_boxes, 2) or v_boxes >= 1e10 then raise exception 'Number of boxes is not valid'; end if;
  if v_paid_now < 0 then raise exception 'Amount paid cannot be negative'; end if;
  if v_paid_now <> round(v_paid_now, 2) then raise exception 'Amount paid can have at most 2 decimal places'; end if;
  if v_mode not in ('Cash', 'UPI', 'Bank', 'Cheque') then raise exception 'Invalid payment mode'; end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then raise exception 'Add at least one item'; end if;
  if jsonb_array_length(v_lines) > 200 then raise exception 'A bill can have at most 200 items'; end if;

  if v_kind = 'Sale' and v_number <> '' and (char_length(v_number) > 16 or v_number !~ '^[A-Za-z0-9/-]+$') then
    raise exception 'Invoice number can have at most 16 characters: letters, digits, "-" and "/"';
  end if;
  if v_kind = 'Purchase' and char_length(v_number) > 30 then raise exception 'Bill number is too long (30 characters at most)'; end if;

  select * into v_biz from public.businesses where id = p_business;

  if p_id is not null then
    select * into v_old from public.vouchers where id = p_id and business_id = p_business for update;
    if not found then raise exception 'This bill no longer exists'; end if;
    if v_old.status = 'Cancelled' then raise exception 'Cancelled bills cannot be changed'; end if;
    if v_old.kind <> v_kind then raise exception 'A sale cannot be changed into a purchase or the other way round'; end if;
    if v_kind = 'Sale' and v_number <> '' and lower(v_number) <> lower(v_old.number) then
      raise exception 'An invoice number cannot be changed after the invoice is saved';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('item_id', l.item_id, 'qty', l.qty, 'cost', l.cost)), '[]'::jsonb)
      into v_old_lines from public.voucher_lines l where l.voucher_id = v_old.id;
  end if;

  v_inter := v_pos <> '' and coalesce(v_biz.state, '') <> '' and v_pos <> v_biz.state;

  -- Lines: validate, then work out each amount exactly (paise), as the app's preview does.
  for v_line, v_ord in select e.value, e.ord from jsonb_array_elements(v_lines) with ordinality as e(value, ord) loop
    begin
      select * into v_item from public.items
       where id = nullif(v_line ->> 'item_id', '')::uuid and business_id = p_business;
    exception when others then
      raise exception 'An item on this bill is not valid';
    end;
    if not found then raise exception 'An item on this bill no longer exists in Inventory'; end if;
    v_qty   := public._num(v_line ->> 'qty', 'Quantity');
    v_price := coalesce(public._num(v_line ->> 'price', 'Price'), 0);
    v_disc  := coalesce(public._num(v_line ->> 'discount', 'Discount'), 0);
    v_rate  := coalesce(public._num(v_line ->> 'gst_rate', 'GST rate'), 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be more than 0', v_item.name; end if;
    if v_qty <> round(v_qty, 3) then raise exception 'Quantity for % can have at most 3 decimal places', v_item.name; end if;
    if v_qty >= 1e9 then raise exception 'Quantity for % is too large', v_item.name; end if;
    if v_price < 0 then raise exception 'Price for % cannot be negative', v_item.name; end if;
    if v_price <> round(v_price, 2) then raise exception 'Price for % can have at most 2 decimal places', v_item.name; end if;
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount for % must be between 0 and 100%%', v_item.name; end if;
    if v_disc <> round(v_disc, 2) then raise exception 'Discount for % can have at most 2 decimal places', v_item.name; end if;
    if v_rate < 0 or v_rate > 100 or v_rate <> round(v_rate, 2) then raise exception 'GST rate for % is not valid', v_item.name; end if;
    v_hsn  := coalesce(nullif(btrim(v_line ->> 'hsn'), ''), v_item.hsn);
    v_unit := coalesce(nullif(btrim(v_line ->> 'unit'), ''), v_item.unit);
    if char_length(v_hsn) > 10 then raise exception 'HSN code for % is too long', v_item.name; end if;
    if char_length(v_unit) > 20 then raise exception 'Unit for % is too long', v_item.name; end if;

    v_gross    := round(v_qty * v_price, 2);
    if v_gross >= 1e11 then raise exception 'Amount for % is too large', v_item.name; end if;
    v_damt     := round(v_gross * v_disc / 100, 2);
    v_ltaxable := v_gross - v_damt;
    v_ltax     := round(v_ltaxable * v_rate / 100, 2);

    v_sub     := v_sub + v_gross;
    v_dsum    := v_dsum + v_damt;
    v_taxable := v_taxable + v_ltaxable;
    v_gst     := v_gst + v_ltax;
    v_cgst    := v_cgst + case when v_inter then 0 else round(v_ltax / 2, 2) end;

    v_calc := v_calc || jsonb_build_array(jsonb_build_object(
      'ord', v_ord, 'item_id', v_item.id, 'name', v_item.name, 'hsn', v_hsn, 'unit', v_unit,
      'qty', v_qty, 'price', v_price, 'discount', v_disc, 'gst_rate', v_rate,
      'taxable', v_ltaxable, 'tax', v_ltax, 'purchase_price', v_item.purchase_price
    ));
  end loop;

  v_exact := v_taxable + v_gst;
  v_total := round(v_exact, 0);
  if v_total >= 1e12 then raise exception 'The bill total is too large'; end if;

  -- Party: reuse by name, or create.
  select * into v_party from public.parties
   where business_id = p_business and type = v_party_type and lower(btrim(name)) = lower(v_name);
  if not found then
    insert into public.parties (business_id, name, type, state) values (p_business, v_name, v_party_type, v_pos)
    returning * into v_party;
  end if;

  if v_old.id is not null then
    if v_old.party_id <> v_party.id and exists (
      select 1 from public.payments where voucher_id = v_old.id and not auto and status = 'Active'
    ) then
      raise exception 'Cancel the payments recorded against this bill before changing its party';
    end if;
    select coalesce(sum(amount), 0) into v_other_paid
      from public.payments where voucher_id = v_old.id and not auto and status = 'Active';
  end if;
  if v_other_paid + v_paid_now > v_total then
    raise exception 'Payments (₹%) are more than the bill total (₹%)', v_other_paid + v_paid_now, v_total;
  end if;

  -- Number: typed, kept, or the next one from this financial year's counter (never reused).
  v_fy := public.fy_start_year(v_date);
  if v_number = '' and v_old.id is not null then
    v_number := v_old.number;
  elsif v_number = '' then
    v_prefix := coalesce(nullif(case v_kind when 'Sale' then v_biz.sale_prefix else v_biz.purchase_prefix end, ''),
                         case v_kind when 'Sale' then 'INV-' else 'PUR-' end);
    loop
      insert into public.voucher_counters as c (business_id, kind, fy, last_seq) values (p_business, v_kind, v_fy, 1)
      on conflict (business_id, kind, fy) do update set last_seq = c.last_seq + 1
      returning c.last_seq into v_seq;
      v_number := v_prefix || case when v_seq < 10000 then lpad(v_seq::text, 4, '0') else v_seq::text end;
      if v_kind = 'Sale' and char_length(v_number) > 16 then
        raise exception 'Invoice numbers with prefix "%" have run past 16 characters. Choose a shorter prefix in Settings.', v_prefix;
      end if;
      exit when not exists (
        select 1 from public.vouchers
         where business_id = p_business and kind = v_kind and fy = v_fy and lower(number) = lower(v_number)
      );
    end loop;
  end if;

  -- Bill header.
  begin
    if v_old.id is not null then
      update public.vouchers set
        number = v_number, party_id = v_party.id, party_name = v_party.name, date = v_date, due_date = v_due,
        place_of_supply = v_pos, inter_state = v_inter, vehicle_number = v_vehicle, boxes = v_boxes, notes = v_notes,
        subtotal = v_sub, discount = v_dsum, taxable = v_taxable, gst = v_gst,
        cgst = v_cgst, sgst = case when v_inter then 0 else v_gst - v_cgst end, igst = case when v_inter then v_gst else 0 end,
        round_off = v_total - v_exact, total = v_total, calc_version = 2
       where id = v_old.id
      returning id into v_vid;
    else
      insert into public.vouchers (business_id, kind, number, party_id, party_name, date, due_date, place_of_supply,
                                   inter_state, vehicle_number, boxes, notes, subtotal, discount, taxable, gst,
                                   cgst, sgst, igst, round_off, total, created_by)
      values (p_business, v_kind, v_number, v_party.id, v_party.name, v_date, v_due, v_pos,
              v_inter, v_vehicle, v_boxes, v_notes, v_sub, v_dsum, v_taxable, v_gst,
              v_cgst, case when v_inter then 0 else v_gst - v_cgst end, case when v_inter then v_gst else 0 end,
              v_total - v_exact, v_total, auth.uid())
      returning id into v_vid;
    end if;
  exception when unique_violation then
    raise exception '% number % is already used%',
      case v_kind when 'Sale' then 'Invoice' else 'Bill' end, v_number,
      case v_kind when 'Sale' then ' in this financial year' else ' for this supplier in this financial year' end
      using errcode = '23505';
  end;

  -- Lines. Sale lines keep the purchase price they were first sold at, for profit reports.
  delete from public.voucher_lines where voucher_id = v_vid;
  insert into public.voucher_lines (business_id, voucher_id, line_no, item_id, name, hsn, unit, qty, price,
                                    discount, gst_rate, cost, taxable, tax, amount)
  select p_business, v_vid, (c ->> 'ord')::integer, (c ->> 'item_id')::uuid, c ->> 'name', c ->> 'hsn', c ->> 'unit',
         (c ->> 'qty')::numeric, (c ->> 'price')::numeric, (c ->> 'discount')::numeric, (c ->> 'gst_rate')::numeric,
         case v_kind
           when 'Sale' then coalesce(
             (select (o ->> 'cost')::numeric from jsonb_array_elements(v_old_lines) o where o ->> 'item_id' = c ->> 'item_id' limit 1),
             (c ->> 'purchase_price')::numeric)
           else (c ->> 'price')::numeric
         end,
         (c ->> 'taxable')::numeric, (c ->> 'tax')::numeric, (c ->> 'taxable')::numeric + (c ->> 'tax')::numeric
    from jsonb_array_elements(v_calc) c;

  -- Stock: lock the affected items in a fixed order (no deadlocks between two bills),
  -- check nothing would go below zero, then apply the net change and record it.
  perform 1 from public.items
   where business_id = p_business
     and id in (select (c ->> 'item_id')::uuid from jsonb_array_elements(v_calc) c
                union select (o ->> 'item_id')::uuid from jsonb_array_elements(v_old_lines) o)
   order by id
   for update;

  select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'd', d)), '[]'::jsonb) into v_delta
    from (
      select item_id, sum(d) as d from (
        select (c ->> 'item_id')::uuid as item_id, (case v_kind when 'Sale' then -1 else 1 end) * (c ->> 'qty')::numeric as d
          from jsonb_array_elements(v_calc) c
        union all
        select (o ->> 'item_id')::uuid, (case v_kind when 'Sale' then 1 else -1 end) * (o ->> 'qty')::numeric
          from jsonb_array_elements(v_old_lines) o
      ) x group by item_id
    ) g;

  for v_short in
    select i.name, i.stock, i.unit
      from jsonb_to_recordset(v_delta) as d(item_id uuid, d numeric) join public.items i on i.id = d.item_id
     where i.stock + d.d < 0
  loop
    raise exception 'Not enough stock for %: only % % available',
      v_short.name, trim(trailing '.' from trim(trailing '0' from v_short.stock::text)), v_short.unit
      using errcode = '23514';
  end loop;

  v_move_kind := case when v_old.id is null then v_kind else v_kind || ' edited' end;
  with upd as (
    update public.items i set stock = i.stock + d.d
      from jsonb_to_recordset(v_delta) as d(item_id uuid, d numeric)
     where i.id = d.item_id and d.d <> 0
    returning i.id, i.stock, d.d
  )
  insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, voucher_id, created_by)
  select p_business, upd.id, upd.d, upd.stock, v_move_kind, v_number, v_vid, auth.uid() from upd;

  -- "Paid now" payment.
  select id into v_auto_id from public.payments where voucher_id = v_vid and auto and status = 'Active';
  if v_paid_now > 0 then
    if v_auto_id is not null then
      update public.payments set party_id = v_party.id, party_name = v_party.name, date = v_date, amount = v_paid_now,
             mode = v_mode, note = 'Paid on ' || v_number
       where id = v_auto_id;
    else
      insert into public.payments (business_id, kind, party_id, party_name, date, amount, mode, note, voucher_id, auto, created_by)
      values (p_business, case v_kind when 'Sale' then 'In' else 'Out' end, v_party.id, v_party.name, v_date, v_paid_now,
              v_mode, 'Paid on ' || v_number, v_vid, true, auth.uid());
    end if;
  elsif v_auto_id is not null then
    update public.payments set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
           cancel_reason = 'Removed from bill ' || v_number
     where id = v_auto_id;
  end if;

  v_result := jsonb_build_object('id', v_vid, 'number', v_number);
  return public._idem_finish(p_business, v_key, v_result);
end $function$;


create index if not exists vouchers_purchase_fy_number_idx
  on public.vouchers (business_id, fy, lower(number)) where kind = 'Purchase';
create index if not exists idempotency_keys_business_created_idx
  on public.idempotency_keys (business_id, created_at);

commit;
