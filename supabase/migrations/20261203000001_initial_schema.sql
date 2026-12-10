-- KARVEX Billing — initial schema
-- Multi-business: every row belongs to a business, and Row-Level Security limits each
-- signed-in user to the businesses they are a member of.
-- Bills, payments and stock change only through the functions at the bottom, which run
-- each change as one transaction so a bill can never be half-saved.
--
-- Run once: Supabase → SQL Editor → paste this file → Run.

begin;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

/* ------------------------------------------------------------------ */
/* Businesses and members                                              */
/* ------------------------------------------------------------------ */

create table public.businesses (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) > 0),
  gstin           text not null default '',
  address         text not null default '',
  city            text not null default '',
  state           text not null default '',
  pincode         text not null default '',
  phone           text not null default '',
  email           text not null default '',
  bank_name       text not null default '',
  account_number  text not null default '',
  ifsc            text not null default '',
  upi_id          text not null default '',
  terms           text not null default 'Goods once sold will not be taken back.',
  sale_prefix     text not null default 'INV-',
  purchase_prefix text not null default 'PUR-',
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  -- owner: everything · staff: day-to-day entries · accountant: read only
  role        text not null default 'owner' check (role in ('owner', 'staff', 'accountant')),
  created_at  timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index business_members_user_idx on public.business_members (user_id);

-- Role of the signed-in user in a business, or null. SECURITY DEFINER so policies can
-- read memberships without being blocked by the members table's own policy.
create or replace function public.member_role(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.business_members where business_id = b and user_id = (select auth.uid())
$$;

create or replace function public.is_member(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.member_role(b) is not null
$$;

create or replace function public.can_write(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.member_role(b) in ('owner', 'staff'), false)
$$;

/* ------------------------------------------------------------------ */
/* Items and parties                                                   */
/* ------------------------------------------------------------------ */

create table public.items (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses (id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  sku            text not null default '',
  hsn            text not null default '',
  unit           text not null default 'Nos',
  purchase_price numeric(14, 2) not null default 0 check (purchase_price >= 0),
  sale_price     numeric(14, 2) not null default 0 check (sale_price >= 0),
  gst_rate       numeric(5, 2) not null default 0 check (gst_rate between 0 and 100),
  stock          numeric(14, 3) not null default 0 check (stock >= 0),
  reorder_level  numeric(14, 3) not null default 0 check (reorder_level >= 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (business_id, id)
);
create unique index items_name_unique on public.items (business_id, lower(trim(name)));

create table public.parties (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  name            text not null check (length(trim(name)) > 0),
  type            text not null check (type in ('Customer', 'Supplier')),
  phone           text not null default '',
  email           text not null default '',
  gstin           text not null default '',
  address         text not null default '',
  city            text not null default '',
  state           text not null default '',
  opening_balance numeric(14, 2) not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, id)
);
create unique index parties_name_unique on public.parties (business_id, type, lower(trim(name)));

/* ------------------------------------------------------------------ */
/* Bills, payments, expenses                                           */
/* ------------------------------------------------------------------ */

create table public.vouchers (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  kind            text not null check (kind in ('Sale', 'Purchase')),
  number          text not null check (length(trim(number)) > 0),
  party_id        uuid not null,
  party_name      text not null,
  date            date not null,
  due_date        date,
  place_of_supply text not null default '',
  inter_state     boolean not null default false,
  vehicle_number  text not null default '',
  boxes           numeric(12, 2) not null default 0 check (boxes >= 0),
  notes           text not null default '',
  subtotal        numeric(14, 2) not null default 0,
  discount        numeric(14, 2) not null default 0,
  taxable         numeric(14, 2) not null default 0,
  gst             numeric(14, 2) not null default 0,
  round_off       numeric(6, 2) not null default 0,
  total           numeric(14, 2) not null default 0,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, party_id) references public.parties (business_id, id) on delete restrict,
  check (due_date is null or due_date >= date)
);
-- Invoice numbers are unique per business; supplier bill numbers are unique per supplier.
create unique index vouchers_sale_number_unique on public.vouchers (business_id, lower(number)) where kind = 'Sale';
create unique index vouchers_purchase_number_unique on public.vouchers (business_id, party_id, lower(number)) where kind = 'Purchase';
create index vouchers_business_date_idx on public.vouchers (business_id, date);

create table public.voucher_lines (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  voucher_id  uuid not null,
  line_no     integer not null,
  item_id     uuid not null,
  name        text not null,
  hsn         text not null default '',
  unit        text not null default '',
  qty         numeric(14, 3) not null check (qty > 0),
  price       numeric(14, 2) not null check (price >= 0),
  discount    numeric(5, 2) not null default 0 check (discount between 0 and 100),
  gst_rate    numeric(5, 2) not null default 0 check (gst_rate between 0 and 100),
  cost        numeric(14, 2) not null default 0, -- purchase price per unit at the time of sale
  foreign key (business_id, voucher_id) references public.vouchers (business_id, id) on delete cascade,
  foreign key (business_id, item_id) references public.items (business_id, id) on delete restrict
);
create index voucher_lines_voucher_idx on public.voucher_lines (voucher_id);
create index voucher_lines_item_idx on public.voucher_lines (business_id, item_id);

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind        text not null check (kind in ('In', 'Out')),
  party_id    uuid not null,
  party_name  text not null,
  date        date not null,
  amount      numeric(14, 2) not null check (amount > 0),
  mode        text not null check (mode in ('Cash', 'UPI', 'Bank', 'Cheque')),
  reference   text not null default '',
  note        text not null default '',
  voucher_id  uuid,
  auto        boolean not null default false, -- entered as "amount paid" on the bill itself
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (business_id, party_id) references public.parties (business_id, id) on delete restrict,
  foreign key (business_id, voucher_id) references public.vouchers (business_id, id) on delete set null (voucher_id)
);
create index payments_business_date_idx on public.payments (business_id, date);
create index payments_voucher_idx on public.payments (voucher_id);

create table public.expenses (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  date        date not null,
  category    text not null default 'Misc',
  description text not null check (length(trim(description)) > 0),
  amount      numeric(14, 2) not null check (amount > 0),
  mode        text not null check (mode in ('Cash', 'UPI', 'Bank', 'Cheque')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index expenses_business_date_idx on public.expenses (business_id, date);

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

create trigger businesses_updated_at before update on public.businesses for each row execute function public.set_updated_at();
create trigger items_updated_at      before update on public.items      for each row execute function public.set_updated_at();
create trigger parties_updated_at    before update on public.parties    for each row execute function public.set_updated_at();
create trigger vouchers_updated_at   before update on public.vouchers   for each row execute function public.set_updated_at();
create trigger payments_updated_at   before update on public.payments   for each row execute function public.set_updated_at();
create trigger expenses_updated_at   before update on public.expenses   for each row execute function public.set_updated_at();

-- Keep saved bills and payments showing a party's current name.
create or replace function public.sync_party_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name then
    update public.vouchers set party_name = new.name where business_id = new.business_id and party_id = new.id;
    update public.payments set party_name = new.name where business_id = new.business_id and party_id = new.id;
  end if;
  return new;
end $$;
create trigger parties_sync_name after update of name on public.parties for each row execute function public.sync_party_name();

-- Keep saved bill lines showing an item's current name.
create or replace function public.sync_item_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.name is distinct from old.name then
    update public.voucher_lines set name = new.name where business_id = new.business_id and item_id = new.id;
  end if;
  return new;
end $$;
create trigger items_sync_name after update of name on public.items for each row execute function public.sync_item_name();

-- A party cannot switch between Customer and Supplier once it has bills or payments.
create or replace function public.guard_party_type() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.type <> old.type and (
    exists (select 1 from public.vouchers where party_id = old.id) or
    exists (select 1 from public.payments where party_id = old.id)
  ) then
    raise exception 'This party has bills or payments, so its type cannot be changed';
  end if;
  return new;
end $$;
create trigger parties_guard_type before update of type on public.parties for each row execute function public.guard_party_type();

/* ------------------------------------------------------------------ */
/* Row-Level Security                                                  */
/* ------------------------------------------------------------------ */

alter table public.businesses       enable row level security;
alter table public.business_members enable row level security;
alter table public.items            enable row level security;
alter table public.parties          enable row level security;
alter table public.vouchers         enable row level security;
alter table public.voucher_lines    enable row level security;
alter table public.payments         enable row level security;
alter table public.expenses         enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (public.is_member(id));
create policy businesses_update on public.businesses for update to authenticated
  using (public.member_role(id) = 'owner') with check (public.member_role(id) = 'owner');

create policy members_select on public.business_members for select to authenticated
  using (public.is_member(business_id));

-- Everyone in a business can read its records.
create policy items_select         on public.items         for select to authenticated using (public.is_member(business_id));
create policy parties_select       on public.parties       for select to authenticated using (public.is_member(business_id));
create policy vouchers_select      on public.vouchers      for select to authenticated using (public.is_member(business_id));
create policy voucher_lines_select on public.voucher_lines for select to authenticated using (public.is_member(business_id));
create policy payments_select      on public.payments      for select to authenticated using (public.is_member(business_id));
create policy expenses_select      on public.expenses      for select to authenticated using (public.is_member(business_id));

-- Owners and staff can edit items, parties and expenses directly.
-- Bills and payments have no write policies: they change only through the functions below.
create policy items_insert    on public.items    for insert to authenticated with check (public.can_write(business_id));
create policy items_update    on public.items    for update to authenticated using (public.can_write(business_id)) with check (public.can_write(business_id));
create policy items_delete    on public.items    for delete to authenticated using (public.can_write(business_id));
create policy parties_insert  on public.parties  for insert to authenticated with check (public.can_write(business_id));
create policy parties_update  on public.parties  for update to authenticated using (public.can_write(business_id)) with check (public.can_write(business_id));
create policy parties_delete  on public.parties  for delete to authenticated using (public.can_write(business_id));
create policy expenses_insert on public.expenses for insert to authenticated with check (public.can_write(business_id));
create policy expenses_update on public.expenses for update to authenticated using (public.can_write(business_id)) with check (public.can_write(business_id));
create policy expenses_delete on public.expenses for delete to authenticated using (public.can_write(business_id));

/* ------------------------------------------------------------------ */
/* Functions the app calls                                             */
/* ------------------------------------------------------------------ */

-- Creates a business and makes the caller its owner, in one step.
create or replace function public.create_business(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Business name is required'; end if;
  insert into public.businesses (name, created_by) values (trim(p_name), v_uid) returning id into v_id;
  insert into public.business_members (business_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

-- Creates or updates a sale/purchase bill, its lines, stock and the "paid now" payment together.
-- p_id null = new bill. Returns {"id": ..., "number": ...}.
create or replace function public.save_voucher(p_business uuid, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_kind       text := p->>'kind';
  v_party_type text;
  v_name       text := trim(coalesce(p->>'party_name', ''));
  v_number     text := trim(coalesce(p->>'number', ''));
  v_pos        text := coalesce(p->>'place_of_supply', '');
  v_date       date := nullif(p->>'date', '')::date;
  v_due        date := nullif(p->>'due_date', '')::date;
  v_paid_now   numeric := round(coalesce(nullif(p->>'paid_now', '')::numeric, 0), 2);
  v_mode       text := coalesce(nullif(p->>'pay_mode', ''), 'Cash');
  v_lines      jsonb := coalesce(p->'lines', '[]'::jsonb);
  v_biz        public.businesses;
  v_old        public.vouchers;
  v_party      public.parties;
  v_item       public.items;
  v_line       jsonb;
  v_qty numeric; v_price numeric; v_disc numeric; v_rate numeric; v_gross numeric; v_ltax numeric;
  v_sub numeric := 0; v_dsum numeric := 0; v_taxable numeric := 0; v_gst numeric := 0;
  v_exact numeric; v_total numeric; v_other_paid numeric := 0;
  v_inter boolean;
  v_vid uuid;
  v_prefix text; v_seq integer;
  v_auto_id uuid;
  v_costs jsonb;
  v_short record;
  v_n integer := 0;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if v_kind is null or v_kind not in ('Sale', 'Purchase') then raise exception 'Invalid bill type'; end if;
  v_party_type := case v_kind when 'Sale' then 'Customer' else 'Supplier' end;
  if v_name = '' then raise exception 'Enter the % name', lower(v_party_type); end if;
  if v_date is null then raise exception 'Select the bill date'; end if;
  if v_due is not null and v_due < v_date then raise exception 'Due date cannot be before the bill date'; end if;
  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then raise exception 'Add at least one item'; end if;
  if v_paid_now < 0 then raise exception 'Amount paid cannot be negative'; end if;
  if v_mode not in ('Cash', 'UPI', 'Bank', 'Cheque') then raise exception 'Invalid payment mode'; end if;
  if coalesce(nullif(p->>'boxes', '')::numeric, 0) < 0 then raise exception 'Number of boxes cannot be negative'; end if;

  select * into v_biz from public.businesses where id = p_business;

  if p_id is not null then
    select * into v_old from public.vouchers where id = p_id and business_id = p_business for update;
    if not found then raise exception 'This bill no longer exists'; end if;
    if v_old.kind <> v_kind then raise exception 'A sale cannot be changed into a purchase or the other way round'; end if;
  end if;

  -- Validate lines and work out totals (same rounding as the app: each line to paise, total to the rupee).
  for v_line in select * from jsonb_array_elements(v_lines) loop
    v_n := v_n + 1;
    select * into v_item from public.items where id = nullif(v_line->>'item_id', '')::uuid and business_id = p_business;
    if not found then raise exception 'An item on this bill no longer exists in Inventory'; end if;
    v_qty   := nullif(v_line->>'qty', '')::numeric;
    v_price := coalesce(nullif(v_line->>'price', '')::numeric, 0);
    v_disc  := coalesce(nullif(v_line->>'discount', '')::numeric, 0);
    v_rate  := coalesce(nullif(v_line->>'gst_rate', '')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity for % must be more than 0', v_item.name; end if;
    if v_price < 0 then raise exception 'Price for % cannot be negative', v_item.name; end if;
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount for % must be between 0 and 100%%', v_item.name; end if;
    if v_rate < 0 or v_rate > 100 then raise exception 'GST rate for % is not valid', v_item.name; end if;
    v_gross   := v_qty * v_price;
    v_ltax    := v_gross - v_gross * v_disc / 100;
    v_sub     := v_sub + round(v_gross, 2);
    v_dsum    := v_dsum + round(v_gross * v_disc / 100, 2);
    v_taxable := v_taxable + round(v_ltax, 2);
    v_gst     := v_gst + round(v_ltax * v_rate / 100, 2);
  end loop;
  v_exact := round(v_taxable + v_gst, 2);
  v_total := round(v_exact, 0);
  v_inter := v_pos <> '' and coalesce(v_biz.state, '') <> '' and v_pos <> v_biz.state;

  -- Party: reuse by name, or create.
  select * into v_party from public.parties
   where business_id = p_business and type = v_party_type and lower(trim(name)) = lower(v_name);
  if not found then
    insert into public.parties (business_id, name, type, state) values (p_business, v_name, v_party_type, v_pos)
    returning * into v_party;
  end if;

  if v_old.id is not null then
    if v_old.party_id <> v_party.id and exists (select 1 from public.payments where voucher_id = v_old.id and not auto) then
      raise exception 'Delete the payments recorded against this bill before changing its party';
    end if;
    select coalesce(sum(amount), 0) into v_other_paid from public.payments where voucher_id = v_old.id and not auto;
  end if;
  if v_other_paid + v_paid_now > v_total + 0.009 then
    raise exception 'Payments (₹%) are more than the bill total (₹%)', v_other_paid + v_paid_now, v_total;
  end if;

  -- Number: typed, kept, or next free automatic number.
  if v_number = '' then
    if v_old.id is not null then
      v_number := v_old.number;
    else
      perform pg_advisory_xact_lock(hashtext(p_business::text || v_kind));
      v_prefix := coalesce(nullif(case v_kind when 'Sale' then v_biz.sale_prefix else v_biz.purchase_prefix end, ''),
                           case v_kind when 'Sale' then 'INV-' else 'PUR-' end);
      select count(*) + 1 into v_seq from public.vouchers where business_id = p_business and kind = v_kind;
      loop
        v_number := v_prefix || lpad(v_seq::text, 4, '0');
        exit when not exists (select 1 from public.vouchers where business_id = p_business and kind = v_kind and lower(number) = lower(v_number));
        v_seq := v_seq + 1;
      end loop;
    end if;
  end if;

  -- Stock: lock affected items, then check the change leaves nothing below zero.
  perform 1 from public.items
   where business_id = p_business
     and id in (select (l->>'item_id')::uuid from jsonb_array_elements(v_lines) l
                union select item_id from public.voucher_lines where voucher_id = v_old.id)
   for update;

  for v_short in
    with delta as (
      select (l->>'item_id')::uuid as item_id,
             (case v_kind when 'Sale' then -1 else 1 end) * (l->>'qty')::numeric as d
        from jsonb_array_elements(v_lines) l
      union all
      select item_id, (case v_old.kind when 'Sale' then 1 else -1 end) * qty
        from public.voucher_lines where voucher_id = v_old.id
    )
    select i.name, i.stock, i.unit from delta d join public.items i on i.id = d.item_id
     group by i.id, i.name, i.stock, i.unit
    having i.stock + sum(d.d) < 0
  loop
    raise exception 'Not enough stock for %: only % % available', v_short.name, trim(trailing '.' from trim(trailing '0' from v_short.stock::text)), v_short.unit;
  end loop;

  -- Apply the net stock change (new bill minus old bill) in one step, so stock never dips
  -- below zero part-way through an edit.
  update public.items i set stock = i.stock + s.d
    from (
      select item_id, sum(d) as d from (
        select (l->>'item_id')::uuid as item_id,
               (case v_kind when 'Sale' then -1 else 1 end) * (l->>'qty')::numeric as d
          from jsonb_array_elements(v_lines) l
        union all
        select item_id, (case v_old.kind when 'Sale' then 1 else -1 end) * qty
          from public.voucher_lines where voucher_id = v_old.id
      ) x group by item_id
    ) s
   where i.id = s.item_id and s.d <> 0;

  begin
    if v_old.id is not null then
      update public.vouchers set
        number = v_number, party_id = v_party.id, party_name = v_party.name, date = v_date, due_date = v_due,
        place_of_supply = v_pos, inter_state = v_inter,
        vehicle_number = upper(trim(coalesce(p->>'vehicle_number', ''))),
        boxes = coalesce(nullif(p->>'boxes', '')::numeric, 0), notes = trim(coalesce(p->>'notes', '')),
        subtotal = v_sub, discount = v_dsum, taxable = v_taxable, gst = v_gst,
        round_off = v_total - v_exact, total = v_total
       where id = v_old.id
      returning id into v_vid;
    else
      insert into public.vouchers (business_id, kind, number, party_id, party_name, date, due_date, place_of_supply, inter_state,
                                   vehicle_number, boxes, notes, subtotal, discount, taxable, gst, round_off, total, created_by)
      values (p_business, v_kind, v_number, v_party.id, v_party.name, v_date, v_due, v_pos, v_inter,
              upper(trim(coalesce(p->>'vehicle_number', ''))), coalesce(nullif(p->>'boxes', '')::numeric, 0),
              trim(coalesce(p->>'notes', '')), v_sub, v_dsum, v_taxable, v_gst, v_total - v_exact, v_total, auth.uid())
      returning id into v_vid;
    end if;
  exception when unique_violation then
    raise exception '% number % is already used%',
      case v_kind when 'Sale' then 'Invoice' else 'Bill' end, v_number,
      case v_kind when 'Sale' then '' else ' for this supplier' end;
  end;

  -- Lines: sale lines keep the purchase price they were sold at, for profit reports.
  select coalesce(jsonb_object_agg(item_id, cost), '{}'::jsonb) into v_costs
    from (select distinct on (item_id) item_id, cost from public.voucher_lines where voucher_id = v_vid) c;
  delete from public.voucher_lines where voucher_id = v_vid;

  insert into public.voucher_lines (business_id, voucher_id, line_no, item_id, name, hsn, unit, qty, price, discount, gst_rate, cost)
  select p_business, v_vid, l.ord, i.id, i.name,
         coalesce(nullif(l.v->>'hsn', ''), i.hsn), coalesce(nullif(l.v->>'unit', ''), i.unit),
         (l.v->>'qty')::numeric, coalesce(nullif(l.v->>'price', '')::numeric, 0),
         coalesce(nullif(l.v->>'discount', '')::numeric, 0), coalesce(nullif(l.v->>'gst_rate', '')::numeric, 0),
         case v_kind when 'Sale' then coalesce((v_costs->>i.id::text)::numeric, i.purchase_price)
                     else coalesce(nullif(l.v->>'price', '')::numeric, 0) end
    from jsonb_array_elements(v_lines) with ordinality as l(v, ord)
    join public.items i on i.id = (l.v->>'item_id')::uuid;

  -- "Paid now" payment.
  select id into v_auto_id from public.payments where voucher_id = v_vid and auto;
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
    delete from public.payments where id = v_auto_id;
  end if;

  return jsonb_build_object('id', v_vid, 'number', v_number);
end $$;

-- Deletes a bill: puts stock back, removes its "paid now" payment, and keeps other payments on account.
create or replace function public.delete_voucher(p_business uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old   public.vouchers;
  v_short record;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  select * into v_old from public.vouchers where id = p_id and business_id = p_business for update;
  if not found then raise exception 'This bill no longer exists'; end if;

  perform 1 from public.items where id in (select item_id from public.voucher_lines where voucher_id = p_id) for update;

  if v_old.kind = 'Purchase' then
    for v_short in
      select i.name, i.stock, i.unit from public.voucher_lines l join public.items i on i.id = l.item_id
       where l.voucher_id = p_id group by i.id, i.name, i.stock, i.unit having i.stock - sum(l.qty) < 0
    loop
      raise exception 'Cannot delete %. Not enough stock for %: only % % available', v_old.number, v_short.name, v_short.stock, v_short.unit;
    end loop;
  end if;

  update public.items i set stock = i.stock + s.d
    from (select item_id, sum((case v_old.kind when 'Sale' then 1 else -1 end) * qty) as d
            from public.voucher_lines where voucher_id = p_id group by item_id) s
   where i.id = s.item_id;

  delete from public.payments where voucher_id = p_id and auto;
  update public.payments set voucher_id = null where voucher_id = p_id;
  delete from public.vouchers where id = p_id;
end $$;

-- Creates or updates a payment, checking it does not exceed what is due on the linked bill.
create or replace function public.save_payment(p_business uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_kind    text := p->>'kind';
  v_party   public.parties;
  v_old     public.payments;
  v_bill    public.vouchers;
  v_voucher uuid := nullif(p->>'voucher_id', '')::uuid;
  v_amount  numeric := round(coalesce(nullif(p->>'amount', '')::numeric, 0), 2);
  v_date    date := nullif(p->>'date', '')::date;
  v_mode    text := coalesce(p->>'mode', '');
  v_due     numeric;
  v_id      uuid;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if v_kind is null or v_kind not in ('In', 'Out') then raise exception 'Invalid payment type'; end if;
  select * into v_party from public.parties
   where id = nullif(p->>'party_id', '')::uuid and business_id = p_business
     and type = case v_kind when 'In' then 'Customer' else 'Supplier' end;
  if not found then raise exception 'Select a %', case v_kind when 'In' then 'customer' else 'supplier' end; end if;
  if v_date is null then raise exception 'Select the payment date'; end if;
  if v_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if v_mode not in ('Cash', 'UPI', 'Bank', 'Cheque') then raise exception 'Invalid payment mode'; end if;

  if p_id is not null then
    select * into v_old from public.payments where id = p_id and business_id = p_business for update;
    if not found then raise exception 'This payment no longer exists'; end if;
  end if;

  if v_voucher is not null then
    select * into v_bill from public.vouchers where id = v_voucher and business_id = p_business for update;
    if not found or v_bill.party_id <> v_party.id or v_bill.kind <> (case v_kind when 'In' then 'Sale' else 'Purchase' end) then
      raise exception 'The selected bill does not belong to this party';
    end if;
    select v_bill.total - coalesce(sum(amount), 0) into v_due
      from public.payments where voucher_id = v_voucher and id is distinct from p_id;
    if v_amount > v_due + 0.009 then raise exception 'Only ₹% is due on %', v_due, v_bill.number; end if;
  end if;

  if v_old.id is not null then
    update public.payments set kind = v_kind, party_id = v_party.id, party_name = v_party.name, date = v_date,
           amount = v_amount, mode = v_mode, reference = trim(coalesce(p->>'reference', '')),
           note = trim(coalesce(p->>'note', '')), voucher_id = v_voucher,
           auto = v_old.auto and v_old.voucher_id is not distinct from v_voucher
     where id = v_old.id
    returning id into v_id;
  else
    insert into public.payments (business_id, kind, party_id, party_name, date, amount, mode, reference, note, voucher_id, auto, created_by)
    values (p_business, v_kind, v_party.id, v_party.name, v_date, v_amount, v_mode,
            trim(coalesce(p->>'reference', '')), trim(coalesce(p->>'note', '')), v_voucher, false, auth.uid())
    returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.delete_payment(p_business uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  delete from public.payments where id = p_id and business_id = p_business;
end $$;

/* ------------------------------------------------------------------ */
/* Access for the Data API                                             */
/* ------------------------------------------------------------------ */

-- Signed-out visitors get nothing.
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from public, anon;

grant usage on schema public to authenticated;
grant select on public.businesses, public.business_members, public.items, public.parties,
                public.vouchers, public.voucher_lines, public.payments, public.expenses to authenticated;
grant update on public.businesses to authenticated;
grant insert, update, delete on public.items, public.parties, public.expenses to authenticated;

grant execute on function public.member_role(uuid), public.is_member(uuid), public.can_write(uuid) to authenticated;
grant execute on function public.create_business(text) to authenticated;
grant execute on function public.save_voucher(uuid, uuid, jsonb) to authenticated;
grant execute on function public.delete_voucher(uuid, uuid) to authenticated;
grant execute on function public.save_payment(uuid, uuid, jsonb) to authenticated;
grant execute on function public.delete_payment(uuid, uuid) to authenticated;

commit;
