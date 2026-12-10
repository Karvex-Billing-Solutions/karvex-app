-- KARVEX — financial integrity and access hardening
--
-- Builds on 20261203000001_initial_schema.sql. Safe to run on a database that already has
-- records: nothing is deleted, existing bills keep their saved totals, and new rules that
-- older rows might not meet are added as NOT VALID (they apply to every new or changed row).
--
-- What this changes
--   * Access: explicit grants only (Supabase grants broad defaults on new objects), set-based
--     RLS policies, MFA-aware membership checks, column-level write grants.
--   * Bills: exact paise arithmetic done here, per-line amounts stored, totals cross-checked
--     at commit, invoice numbers from a per-business, per-financial-year counter that never
--     goes backwards, 16-character GST invoice number format, cancel instead of delete.
--   * Payments and expenses: written only through functions, cancel instead of delete.
--   * Stock: never written directly; every change is a recorded stock movement.
--   * Retries: every save carries a request key, so a repeated request returns the first result.
--   * Audit: every change to business records is written to an append-only audit log.

begin;

/* ------------------------------------------------------------------ */
/* 1. Privileges: nothing is granted unless this file grants it         */
/* ------------------------------------------------------------------ */

-- Supabase grants ALL on new tables/functions in public to anon and authenticated by default.
-- Turn that off for objects created from now on, and reset what exists.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

/* ------------------------------------------------------------------ */
/* 2. Who may act on a business                                         */
/* ------------------------------------------------------------------ */

-- True unless the user has a verified second factor and this session has not used it.
-- A stolen password alone then gives no access to business records.
create or replace function public.mfa_satisfied() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
         where f.user_id = (select auth.uid()) and f.status = 'verified'
      )
$$;

create or replace function public.member_role(b uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.business_members m
   where m.business_id = b and m.user_id = (select auth.uid()) and public.mfa_satisfied()
$$;

create or replace function public.is_member(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.member_role(b) is not null
$$;

create or replace function public.can_write(b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.member_role(b) in ('owner', 'staff'), false)
$$;

-- Set-returning versions for RLS: evaluated once per query, not once per row.
create or replace function public.my_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and public.mfa_satisfied()
$$;

create or replace function public.my_writable_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff') and public.mfa_satisfied()
$$;

create or replace function public.my_owned_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and m.role = 'owner' and public.mfa_satisfied()
$$;

create or replace function public.my_audit_business_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.business_id from public.business_members m
   where m.user_id = (select auth.uid()) and m.role in ('owner', 'accountant') and public.mfa_satisfied()
$$;

/* ------------------------------------------------------------------ */
/* 3. Small helpers                                                     */
/* ------------------------------------------------------------------ */

-- Parses a number sent by the app, with a message a shop owner can act on.
create or replace function public._num(t text, label text) returns numeric
language plpgsql immutable set search_path = '' as $$
begin
  if t is null or btrim(t) = '' then return null; end if;
  return btrim(t)::numeric;
exception when others then
  raise exception '% is not a valid number', label using errcode = '22023';
end $$;

-- Financial year (April–March) a date falls in, as its starting year: 2026-05-01 → 2026.
create or replace function public.fy_start_year(d date) returns smallint
language sql immutable set search_path = '' as $$
  select (extract(year from d) - case when extract(month from d) < 4 then 1 else 0 end)::smallint
$$;

/* ------------------------------------------------------------------ */
/* 4. Schema changes                                                    */
/* ------------------------------------------------------------------ */

-- Businesses: field limits and invoice prefix format.
alter table public.businesses
  add constraint businesses_text_limits check (
    char_length(name) <= 200 and char_length(gstin) <= 15 and char_length(address) <= 500
    and char_length(city) <= 100 and char_length(state) <= 2 and char_length(pincode) <= 6
    and char_length(phone) <= 20 and char_length(email) <= 254 and char_length(bank_name) <= 100
    and char_length(account_number) <= 34 and char_length(ifsc) <= 11 and char_length(upi_id) <= 100
    and char_length(terms) <= 2000
  ) not valid,
  add constraint businesses_gstin_format check (gstin = '' or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$') not valid,
  add constraint businesses_state_format check (state = '' or state ~ '^[0-9]{2}$') not valid,
  add constraint businesses_prefix_format check (
    sale_prefix ~ '^[A-Za-z0-9/-]{0,10}$' and purchase_prefix ~ '^[A-Za-z0-9/-]{0,10}$'
  ) not valid;

-- Items and parties: field limits.
alter table public.items
  add constraint items_text_limits check (
    char_length(name) <= 200 and char_length(sku) <= 50 and char_length(hsn) <= 10 and char_length(unit) <= 20
  ) not valid;

alter table public.parties
  add constraint parties_text_limits check (
    char_length(name) <= 200 and char_length(phone) <= 20 and char_length(email) <= 254
    and char_length(gstin) <= 15 and char_length(address) <= 500 and char_length(city) <= 100
    and char_length(state) <= 2
  ) not valid,
  add constraint parties_gstin_format check (gstin = '' or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$') not valid,
  add constraint parties_state_format check (state = '' or state ~ '^[0-9]{2}$') not valid;

-- Bills: status, GST split, financial year and the version of the arithmetic used.
alter table public.vouchers
  add column status        text not null default 'Active' check (status in ('Active', 'Cancelled')),
  add column cancelled_at  timestamptz,
  add column cancelled_by  uuid references auth.users (id) on delete set null,
  add column cancel_reason text not null default '',
  add column cgst          numeric(14, 2) not null default 0,
  add column sgst          numeric(14, 2) not null default 0,
  add column igst          numeric(14, 2) not null default 0,
  add column fy            smallint generated always as (public.fy_start_year(date)) stored,
  -- 1 = saved before this migration (totals kept as saved), 2 = exact arithmetic below.
  add column calc_version  smallint not null default 2,
  -- true for bills saved before this migration; they keep their original number format.
  add column legacy        boolean not null default false;

update public.vouchers set calc_version = 1, legacy = true;
update public.vouchers set
  igst = case when inter_state then gst else 0 end,
  cgst = case when inter_state then 0 else round(gst / 2, 2) end,
  sgst = case when inter_state then 0 else gst - round(gst / 2, 2) end;

alter table public.vouchers
  add constraint vouchers_text_limits check (
    char_length(party_name) <= 200 and char_length(vehicle_number) <= 20 and char_length(notes) <= 500
    and char_length(cancel_reason) <= 200 and char_length(place_of_supply) <= 2
  ) not valid,
  -- GST invoice serial: at most 16 characters of letters, digits, "-" and "/".
  add constraint vouchers_sale_number_format check (
    legacy or kind <> 'Sale' or (char_length(number) <= 16 and number ~ '^[A-Za-z0-9/-]+$')
  ) not valid,
  add constraint vouchers_purchase_number_format check (legacy or kind <> 'Purchase' or char_length(number) <= 30) not valid,
  add constraint vouchers_totals_consistent check (
    calc_version = 1 or (
      taxable = subtotal - discount
      and gst = cgst + sgst + igst
      and total = taxable + gst + round_off
      and round_off between -0.5 and 0.5
      and total >= 0
      and (inter_state or igst = 0)
      and (not inter_state or (cgst = 0 and sgst = 0))
    )
  ) not valid,
  add constraint vouchers_cancel_fields check (
    (status = 'Cancelled') = (cancelled_at is not null)
  ) not valid;

-- Numbers stay unique for ever, cancelled bills included. Sales: per business and financial year.
-- Supplier bill numbers: per supplier and financial year.
drop index if exists public.vouchers_sale_number_unique;
drop index if exists public.vouchers_purchase_number_unique;
create unique index vouchers_sale_number_unique on public.vouchers (business_id, fy, lower(number)) where kind = 'Sale';
create unique index vouchers_purchase_number_unique on public.vouchers (business_id, party_id, fy, lower(number)) where kind = 'Purchase';
create index vouchers_business_kind_date_idx on public.vouchers (business_id, kind, date desc, created_at desc);
create index vouchers_party_idx on public.vouchers (business_id, party_id);

-- Bill lines: amounts worked out by the database and stored, so prints and reports never recompute.
alter table public.voucher_lines
  add column taxable numeric(14, 2) not null default 0,
  add column tax     numeric(14, 2) not null default 0,
  add column amount  numeric(14, 2) not null default 0;

update public.voucher_lines set
  taxable = round(qty * price, 2) - round(round(qty * price, 2) * discount / 100, 2);
update public.voucher_lines set
  tax = round(taxable * gst_rate / 100, 2);
update public.voucher_lines set amount = taxable + tax;

alter table public.voucher_lines
  add constraint voucher_lines_amounts check (
    taxable = round(qty * price, 2) - round(round(qty * price, 2) * discount / 100, 2)
    and tax = round(taxable * gst_rate / 100, 2)
    and amount = taxable + tax
  ) not valid,
  add constraint voucher_lines_text_limits check (
    char_length(name) <= 200 and char_length(hsn) <= 10 and char_length(unit) <= 20
  ) not valid;

-- Payments and expenses: cancel instead of delete.
alter table public.payments
  add column status        text not null default 'Active' check (status in ('Active', 'Cancelled')),
  add column cancelled_at  timestamptz,
  add column cancelled_by  uuid references auth.users (id) on delete set null,
  add column cancel_reason text not null default '';
alter table public.payments
  add constraint payments_text_limits check (
    char_length(reference) <= 50 and char_length(note) <= 200 and char_length(cancel_reason) <= 200
  ) not valid,
  add constraint payments_cancel_fields check ((status = 'Cancelled') = (cancelled_at is not null)) not valid;
create index payments_party_idx on public.payments (business_id, party_id);
create index payments_business_kind_date_idx on public.payments (business_id, kind, date desc);

alter table public.expenses
  add column status        text not null default 'Active' check (status in ('Active', 'Cancelled')),
  add column cancelled_at  timestamptz,
  add column cancelled_by  uuid references auth.users (id) on delete set null,
  add column cancel_reason text not null default '';
alter table public.expenses
  add constraint expenses_text_limits check (
    char_length(category) <= 40 and char_length(description) <= 200 and char_length(cancel_reason) <= 200
  ) not valid,
  add constraint expenses_cancel_fields check ((status = 'Cancelled') = (cancelled_at is not null)) not valid;

-- Invoice counters: one row per business, bill type and financial year. Only ever increases.
create table public.voucher_counters (
  business_id uuid not null references public.businesses (id) on delete cascade,
  kind        text not null check (kind in ('Sale', 'Purchase')),
  fy          smallint not null,
  last_seq    integer not null check (last_seq >= 0),
  primary key (business_id, kind, fy)
);
insert into public.voucher_counters (business_id, kind, fy, last_seq)
select business_id, kind, fy, count(*) from public.vouchers group by business_id, kind, fy;

-- Stock movements: the only way stock changes, each with who, when and why.
create table public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null,
  item_id       uuid not null,
  change        numeric(14, 3) not null check (change <> 0),
  balance_after numeric(14, 3) not null check (balance_after >= 0),
  kind          text not null check (kind in ('Opening', 'Adjustment', 'Sale', 'Purchase', 'Sale edited',
                                              'Purchase edited', 'Sale cancelled', 'Purchase cancelled')),
  reason        text not null default '' check (char_length(reason) <= 200),
  voucher_id    uuid,
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (business_id, item_id) references public.items (business_id, id) on delete cascade,
  foreign key (business_id, voucher_id) references public.vouchers (business_id, id) on delete set null (voucher_id)
);
create index stock_movements_item_idx on public.stock_movements (business_id, item_id, created_at desc);

-- Request keys, so a retried save returns the first result instead of saving twice.
create table public.idempotency_keys (
  business_id uuid not null references public.businesses (id) on delete cascade,
  key         uuid not null,
  op          text not null,
  result      jsonb,
  created_at  timestamptz not null default now(),
  primary key (business_id, key)
);
create index idempotency_keys_created_idx on public.idempotency_keys (created_at);

-- Append-only record of every change to business records.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  business_id uuid not null,
  table_name  text not null,
  record_id   uuid,
  action      text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  actor       uuid,
  at          timestamptz not null default now()
);
create index audit_log_business_idx on public.audit_log (business_id, at desc);
create index audit_log_record_idx on public.audit_log (record_id);

-- Profile details belong to the signed-in user, not to the browser.
create table public.profiles (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name       text not null default '' check (char_length(name) <= 100),
  phone      text not null default '' check (char_length(phone) <= 20),
  city       text not null default '' check (char_length(city) <= 100),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();

/* ------------------------------------------------------------------ */
/* 5. Triggers                                                          */
/* ------------------------------------------------------------------ */

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  -- Skip updates that change nothing but the timestamp.
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return null;
  end if;
  insert into public.audit_log (business_id, table_name, record_id, action, old_data, new_data, actor)
  values (
    coalesce((v_row ->> 'business_id')::uuid, (v_row ->> 'id')::uuid),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    tg_op, v_old, v_new, auth.uid()
  );
  return null;
end $$;

create trigger businesses_audit       after insert or update or delete on public.businesses       for each row execute function public.audit_row();
create trigger business_members_audit after insert or update or delete on public.business_members for each row execute function public.audit_row();
create trigger items_audit            after insert or update or delete on public.items            for each row execute function public.audit_row();
create trigger parties_audit          after insert or update or delete on public.parties          for each row execute function public.audit_row();
create trigger vouchers_audit         after insert or update or delete on public.vouchers         for each row execute function public.audit_row();
create trigger voucher_lines_audit    after insert or update or delete on public.voucher_lines    for each row execute function public.audit_row();
create trigger payments_audit         after insert or update or delete on public.payments         for each row execute function public.audit_row();
create trigger expenses_audit         after insert or update or delete on public.expenses         for each row execute function public.audit_row();
create trigger stock_movements_audit  after insert or update or delete on public.stock_movements  for each row execute function public.audit_row();

create or replace function public.audit_log_is_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The audit log cannot be changed' using errcode = '42501';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log for each row execute function public.audit_log_is_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log for each statement execute function public.audit_log_is_append_only();

-- Stock movements are history: they are never edited or removed one by one.
create trigger stock_movements_no_update before update on public.stock_movements for each row execute function public.audit_log_is_append_only();

-- Opening stock typed when an item is created is recorded as its first movement.
create or replace function public.record_opening_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stock > 0 then
    insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, created_by)
    values (new.business_id, new.id, new.stock, new.stock, 'Opening', 'Opening stock', auth.uid());
  end if;
  return null;
end $$;
create trigger items_opening_stock after insert on public.items for each row execute function public.record_opening_stock();

-- At commit, a bill's stored totals must equal the sum of its stored lines.
create or replace function public.check_voucher_totals() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v    public.vouchers;
  s    record;
begin
  if tg_table_name = 'vouchers' then
    v_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    v_id := case when tg_op = 'DELETE' then old.voucher_id else new.voucher_id end;
  end if;
  select * into v from public.vouchers where id = v_id;
  if not found or v.calc_version = 1 then return null; end if;
  select count(*) as n, coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tax), 0) as tax,
         coalesce(sum(round(l.qty * l.price, 2)), 0) as gross
    into s from public.voucher_lines l where l.voucher_id = v_id;
  if s.n = 0 then
    raise exception 'A bill must have at least one item' using errcode = '23514';
  end if;
  if s.taxable <> v.taxable or s.tax <> v.gst or s.gross <> v.subtotal then
    raise exception 'Bill % totals do not match its items', v.number using errcode = '23514';
  end if;
  return null;
end $$;

create constraint trigger vouchers_totals_check after insert or update on public.vouchers
  deferrable initially deferred for each row execute function public.check_voucher_totals();
create constraint trigger voucher_lines_totals_check after insert or update or delete on public.voucher_lines
  deferrable initially deferred for each row execute function public.check_voucher_totals();

-- At commit, active payments against a bill never exceed its total.
create or replace function public.check_bill_overpayment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := case when tg_op = 'DELETE' then old.voucher_id else new.voucher_id end;
  v_total numeric;
  v_paid  numeric;
begin
  if v_id is null then return null; end if;
  select total into v_total from public.vouchers where id = v_id and status = 'Active';
  if not found then return null; end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where voucher_id = v_id and status = 'Active';
  if v_paid > v_total then
    raise exception 'Payments against this bill are more than its total' using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger payments_overpayment_check after insert or update on public.payments
  deferrable initially deferred for each row execute function public.check_bill_overpayment();

/* ------------------------------------------------------------------ */
/* 6. Row-Level Security                                                */
/* ------------------------------------------------------------------ */

drop policy if exists businesses_select on public.businesses;
drop policy if exists businesses_update on public.businesses;
drop policy if exists members_select on public.business_members;
drop policy if exists items_select on public.items;
drop policy if exists parties_select on public.parties;
drop policy if exists vouchers_select on public.vouchers;
drop policy if exists voucher_lines_select on public.voucher_lines;
drop policy if exists payments_select on public.payments;
drop policy if exists expenses_select on public.expenses;
drop policy if exists items_insert on public.items;
drop policy if exists items_update on public.items;
drop policy if exists items_delete on public.items;
drop policy if exists parties_insert on public.parties;
drop policy if exists parties_update on public.parties;
drop policy if exists parties_delete on public.parties;
drop policy if exists expenses_insert on public.expenses;
drop policy if exists expenses_update on public.expenses;
drop policy if exists expenses_delete on public.expenses;

alter table public.voucher_counters enable row level security;
alter table public.stock_movements  enable row level security;
alter table public.idempotency_keys enable row level security;
alter table public.audit_log        enable row level security;
alter table public.profiles         enable row level security;

create policy businesses_select on public.businesses for select to authenticated
  using (id in (select public.my_business_ids()));
create policy businesses_update on public.businesses for update to authenticated
  using (id in (select public.my_owned_business_ids())) with check (id in (select public.my_owned_business_ids()));

create policy members_select on public.business_members for select to authenticated
  using (business_id in (select public.my_business_ids()));

create policy items_select           on public.items           for select to authenticated using (business_id in (select public.my_business_ids()));
create policy parties_select         on public.parties         for select to authenticated using (business_id in (select public.my_business_ids()));
create policy vouchers_select        on public.vouchers        for select to authenticated using (business_id in (select public.my_business_ids()));
create policy voucher_lines_select   on public.voucher_lines   for select to authenticated using (business_id in (select public.my_business_ids()));
create policy payments_select        on public.payments        for select to authenticated using (business_id in (select public.my_business_ids()));
create policy expenses_select        on public.expenses        for select to authenticated using (business_id in (select public.my_business_ids()));
create policy stock_movements_select on public.stock_movements for select to authenticated using (business_id in (select public.my_business_ids()));
create policy audit_log_select       on public.audit_log       for select to authenticated using (business_id in (select public.my_audit_business_ids()));

-- Owners and staff edit items and parties directly (stock excepted: see grants).
create policy items_insert   on public.items   for insert to authenticated with check (business_id in (select public.my_writable_business_ids()));
create policy items_update   on public.items   for update to authenticated
  using (business_id in (select public.my_writable_business_ids())) with check (business_id in (select public.my_writable_business_ids()));
create policy items_delete   on public.items   for delete to authenticated using (business_id in (select public.my_writable_business_ids()));
create policy parties_insert on public.parties for insert to authenticated with check (business_id in (select public.my_writable_business_ids()));
create policy parties_update on public.parties for update to authenticated
  using (business_id in (select public.my_writable_business_ids())) with check (business_id in (select public.my_writable_business_ids()));
create policy parties_delete on public.parties for delete to authenticated using (business_id in (select public.my_writable_business_ids()));

create policy profiles_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_insert on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- voucher_counters and idempotency_keys: no policies, so only the functions below can use them.

/* ------------------------------------------------------------------ */
/* 7. Request keys                                                      */
/* ------------------------------------------------------------------ */

-- Returns the saved result when this key was already used for the same operation, else null.
-- A second request with the same key waits for the first to commit, then gets its result.
create or replace function public._idem_begin(p_business uuid, p_key uuid, p_op text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_op     text;
  v_result jsonb;
begin
  if p_key is null then
    raise exception 'This request has no request key. Refresh the page and try again.' using errcode = '22023';
  end if;
  insert into public.idempotency_keys (business_id, key, op) values (p_business, p_key, p_op)
  on conflict do nothing;
  if found then
    -- Housekeeping: keys only need to outlive retries.
    if random() < 0.01 then
      delete from public.idempotency_keys where business_id = p_business and created_at < now() - interval '7 days';
    end if;
    return null;
  end if;
  select op, result into v_op, v_result from public.idempotency_keys where business_id = p_business and key = p_key;
  if v_op <> p_op or v_result is null then
    raise exception 'This request key was already used for something else. Refresh the page and try again.' using errcode = '22023';
  end if;
  return v_result;
end $$;

create or replace function public._idem_finish(p_business uuid, p_key uuid, p_result jsonb) returns jsonb
language sql security definer set search_path = '' as $$
  update public.idempotency_keys set result = p_result where business_id = p_business and key = p_key;
  select p_result;
$$;

/* ------------------------------------------------------------------ */
/* 8. Businesses                                                        */
/* ------------------------------------------------------------------ */

create or replace function public.create_business(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_id   uuid;
begin
  if v_uid is null then raise exception 'Please sign in first' using errcode = '42501'; end if;
  if not public.mfa_satisfied() then raise exception 'Complete two-step verification first' using errcode = '42501'; end if;
  if v_name = '' then raise exception 'Business name is required'; end if;
  if char_length(v_name) > 200 then raise exception 'Business name is too long'; end if;
  -- Serialise per user so the limit below cannot be raced.
  perform pg_advisory_xact_lock(hashtext('create_business:' || v_uid::text));
  if (select count(*) from public.business_members where user_id = v_uid and role = 'owner') >= 5 then
    raise exception 'You can own at most 5 businesses. Contact support to raise this limit.';
  end if;
  insert into public.businesses (name, created_by) values (v_name, v_uid) returning id into v_id;
  insert into public.business_members (business_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

/* ------------------------------------------------------------------ */
/* 9. Bills                                                             */
/* ------------------------------------------------------------------ */

-- Creates or updates a sale/purchase bill with its lines, stock and "paid now" payment, all in one
-- transaction. Totals are worked out here from quantities and prices; totals sent by the app are ignored.
-- p_id null = new bill. Returns {"id": ..., "number": ...}.
create or replace function public.save_voucher(p_business uuid, p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
      v_number := v_prefix || lpad(v_seq::text, 4, '0');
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
end $$;

-- Cancels a bill. The bill and its number stay on record; stock is put back, the amount paid on
-- the bill itself is cancelled, and other payments stay on the party's account.
create or replace function public.cancel_voucher(p_business uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old    public.vouchers;
  v_short  record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;
  select * into v_old from public.vouchers where id = p_id and business_id = p_business for update;
  if not found then raise exception 'This bill no longer exists'; end if;
  if v_old.status = 'Cancelled' then return; end if; -- already done: a retry is harmless

  perform 1 from public.items
   where id in (select item_id from public.voucher_lines where voucher_id = p_id) order by id for update;

  if v_old.kind = 'Purchase' then
    for v_short in
      select i.name, i.stock, i.unit from public.voucher_lines l join public.items i on i.id = l.item_id
       where l.voucher_id = p_id group by i.id, i.name, i.stock, i.unit having i.stock - sum(l.qty) < 0
    loop
      raise exception 'Cannot cancel %. Not enough stock for %: only % % available', v_old.number, v_short.name,
        trim(trailing '.' from trim(trailing '0' from v_short.stock::text)), v_short.unit using errcode = '23514';
    end loop;
  end if;

  with d as (
    select item_id, sum((case v_old.kind when 'Sale' then 1 else -1 end) * qty) as d
      from public.voucher_lines where voucher_id = p_id group by item_id
  ), upd as (
    update public.items i set stock = i.stock + d.d from d where i.id = d.item_id and d.d <> 0
    returning i.id, i.stock, d.d
  )
  insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, voucher_id, created_by)
  select p_business, upd.id, upd.d, upd.stock, v_old.kind || ' cancelled', v_old.number, p_id, auth.uid() from upd;

  update public.payments set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = 'Bill ' || v_old.number || ' cancelled'
   where voucher_id = p_id and auto and status = 'Active';
  update public.payments set voucher_id = null where voucher_id = p_id and status = 'Active';

  update public.vouchers set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = v_reason
   where id = p_id;
end $$;

/* ------------------------------------------------------------------ */
/* 10. Payments                                                         */
/* ------------------------------------------------------------------ */

create or replace function public.save_payment(p_business uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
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
    select v_bill.total - coalesce(sum(amount), 0) into v_due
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
end $$;

create or replace function public.cancel_payment(p_business uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old    public.payments;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;
  select * into v_old from public.payments where id = p_id and business_id = p_business for update;
  if not found then raise exception 'This payment no longer exists'; end if;
  if v_old.status = 'Cancelled' then return; end if;
  update public.payments set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = p_id;
end $$;

/* ------------------------------------------------------------------ */
/* 11. Expenses                                                         */
/* ------------------------------------------------------------------ */

create or replace function public.save_expense(p_business uuid, p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_key      uuid;
  v_replay   jsonb;
  v_old      public.expenses;
  v_date     date;
  v_category text := btrim(coalesce(p ->> 'category', ''));
  v_desc     text := btrim(coalesce(p ->> 'description', ''));
  v_amount   numeric := coalesce(public._num(p ->> 'amount', 'Amount'), 0);
  v_mode     text := coalesce(p ->> 'mode', '');
  v_id       uuid;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  begin
    v_key := nullif(p ->> 'idempotency_key', '')::uuid;
    v_date := nullif(p ->> 'date', '')::date;
  exception when others then
    raise exception 'Some details of this expense are not valid' using errcode = '22023';
  end;
  v_replay := public._idem_begin(p_business, v_key, 'save_expense');
  if v_replay is not null then return (v_replay ->> 'id')::uuid; end if;

  if v_date is null then raise exception 'Select a date'; end if;
  if v_date > (now() at time zone 'Asia/Kolkata')::date + 366 or v_date < date '2000-01-01' then
    raise exception 'The date is not valid';
  end if;
  if v_desc = '' then raise exception 'Description is required'; end if;
  if char_length(v_desc) > 200 then raise exception 'Description is too long (200 characters at most)'; end if;
  if v_category = '' then v_category := 'Misc'; end if;
  if char_length(v_category) > 40 then raise exception 'Category is too long (40 characters at most)'; end if;
  if v_amount <= 0 then raise exception 'Amount must be greater than zero'; end if;
  if v_amount <> round(v_amount, 2) then raise exception 'Amount can have at most 2 decimal places'; end if;
  if v_amount >= 1e12 then raise exception 'Amount is too large'; end if;
  if v_mode not in ('Cash', 'UPI', 'Bank', 'Cheque') then raise exception 'Invalid payment mode'; end if;

  if p_id is not null then
    select * into v_old from public.expenses where id = p_id and business_id = p_business for update;
    if not found then raise exception 'This expense no longer exists'; end if;
    if v_old.status = 'Cancelled' then raise exception 'Cancelled expenses cannot be changed'; end if;
    update public.expenses set date = v_date, category = v_category, description = v_desc, amount = v_amount, mode = v_mode
     where id = p_id returning id into v_id;
  else
    insert into public.expenses (business_id, date, category, description, amount, mode, created_by)
    values (p_business, v_date, v_category, v_desc, v_amount, v_mode, auth.uid())
    returning id into v_id;
  end if;
  perform public._idem_finish(p_business, v_key, jsonb_build_object('id', v_id));
  return v_id;
end $$;

create or replace function public.cancel_expense(p_business uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old    public.expenses;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;
  select * into v_old from public.expenses where id = p_id and business_id = p_business for update;
  if not found then raise exception 'This expense no longer exists'; end if;
  if v_old.status = 'Cancelled' then return; end if;
  update public.expenses set status = 'Cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = p_id;
end $$;

/* ------------------------------------------------------------------ */
/* 12. Stock adjustments                                                */
/* ------------------------------------------------------------------ */

-- Records a counted correction, breakage or loss. The only way to change stock outside a bill.
create or replace function public.adjust_stock(p_business uuid, p_item uuid, p_change numeric, p_reason text, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_replay jsonb;
  v_item   public.items;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_result jsonb;
begin
  if not public.can_write(p_business) then
    raise exception 'You do not have permission to change this business' using errcode = '42501';
  end if;
  v_replay := public._idem_begin(p_business, p_key, 'adjust_stock');
  if v_replay is not null then return v_replay; end if;

  if p_change is null or p_change = 0 then raise exception 'Enter how much to add or remove'; end if;
  if p_change <> round(p_change, 3) then raise exception 'Quantity can have at most 3 decimal places'; end if;
  if abs(p_change) >= 1e9 then raise exception 'Quantity is too large'; end if;
  if v_reason = '' then raise exception 'Enter a reason for the adjustment'; end if;
  if char_length(v_reason) > 200 then raise exception 'Reason is too long (200 characters at most)'; end if;

  select * into v_item from public.items where id = p_item and business_id = p_business for update;
  if not found then raise exception 'This item no longer exists'; end if;
  if v_item.stock + p_change < 0 then
    raise exception 'Not enough stock for %: only % % available', v_item.name,
      trim(trailing '.' from trim(trailing '0' from v_item.stock::text)), v_item.unit using errcode = '23514';
  end if;

  update public.items set stock = stock + p_change where id = p_item returning * into v_item;
  insert into public.stock_movements (business_id, item_id, change, balance_after, kind, reason, created_by)
  values (p_business, p_item, p_change, v_item.stock, 'Adjustment', v_reason, auth.uid());

  v_result := jsonb_build_object('item_id', p_item, 'stock', v_item.stock);
  return public._idem_finish(p_business, p_key, v_result);
end $$;

/* ------------------------------------------------------------------ */
/* 13. Retired functions                                                */
/* ------------------------------------------------------------------ */

-- Bills and payments are cancelled, never deleted.
drop function if exists public.delete_voucher(uuid, uuid);
drop function if exists public.delete_payment(uuid, uuid);

/* ------------------------------------------------------------------ */
/* 14. Grants                                                           */
/* ------------------------------------------------------------------ */

grant usage on schema public to authenticated;

grant select on public.businesses, public.business_members, public.items, public.parties, public.vouchers,
                public.voucher_lines, public.payments, public.expenses, public.stock_movements, public.audit_log,
                public.profiles to authenticated;

-- Owners edit business details; id, created_by and timestamps are not writable.
grant update (name, gstin, address, city, state, pincode, phone, email, bank_name, account_number, ifsc, upi_id,
              terms, sale_prefix, purchase_prefix) on public.businesses to authenticated;

-- Items: opening stock may be set when an item is created; after that stock moves only via functions.
grant insert (business_id, name, sku, hsn, unit, purchase_price, sale_price, gst_rate, stock, reorder_level)
  on public.items to authenticated;
grant update (name, sku, hsn, unit, purchase_price, sale_price, gst_rate, reorder_level) on public.items to authenticated;
grant delete on public.items to authenticated;

grant insert (business_id, name, type, phone, email, gstin, address, city, state, opening_balance) on public.parties to authenticated;
grant update (name, type, phone, email, gstin, address, city, state, opening_balance) on public.parties to authenticated;
grant delete on public.parties to authenticated;

grant insert (name, phone, city) on public.profiles to authenticated;
grant update (name, phone, city) on public.profiles to authenticated;

grant execute on function public.create_business(text) to authenticated;
grant execute on function public.save_voucher(uuid, uuid, jsonb) to authenticated;
grant execute on function public.cancel_voucher(uuid, uuid, text) to authenticated;
grant execute on function public.save_payment(uuid, uuid, jsonb) to authenticated;
grant execute on function public.cancel_payment(uuid, uuid, text) to authenticated;
grant execute on function public.save_expense(uuid, uuid, jsonb) to authenticated;
grant execute on function public.cancel_expense(uuid, uuid, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, numeric, text, uuid) to authenticated;

-- Used inside RLS policies, so the caller's role must be able to run them.
grant execute on function public.mfa_satisfied(), public.member_role(uuid), public.is_member(uuid), public.can_write(uuid),
  public.my_business_ids(), public.my_writable_business_ids(), public.my_owned_business_ids(),
  public.my_audit_business_ids() to authenticated;

commit;
