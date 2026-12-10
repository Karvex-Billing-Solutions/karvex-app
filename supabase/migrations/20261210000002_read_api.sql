-- KARVEX — server-side lists, summaries and reports
--
-- The app reads pages and totals from these functions instead of downloading every record.
-- All are SECURITY INVOKER: they run with the caller's rights, so Row-Level Security still decides
-- which business's rows they can see. Cancelled bills, payments and expenses never count in totals.

begin;

/* ------------------------------------------------------------------ */
/* Amount paid on each bill, kept up to date by the database            */
/* ------------------------------------------------------------------ */

alter table public.vouchers add column paid numeric(14, 2) not null default 0;

update public.vouchers v set paid = coalesce((
  select sum(p.amount) from public.payments p where p.voucher_id = v.id and p.status = 'Active'
), 0);

create or replace function public.sync_voucher_paid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.voucher_id is not null then
    update public.vouchers v set paid = coalesce((
      select sum(p.amount) from public.payments p where p.voucher_id = old.voucher_id and p.status = 'Active'
    ), 0) where v.id = old.voucher_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.voucher_id is not null
     and (tg_op = 'INSERT' or new.voucher_id is distinct from old.voucher_id
          or new.amount <> old.amount or new.status <> old.status) then
    update public.vouchers v set paid = coalesce((
      select sum(p.amount) from public.payments p where p.voucher_id = new.voucher_id and p.status = 'Active'
    ), 0) where v.id = new.voucher_id;
  end if;
  return null;
end $$;
create trigger payments_sync_paid after insert or update or delete on public.payments
  for each row execute function public.sync_voucher_paid();

-- The running "paid" figure is derived, so changes to it alone are not audit entries.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  if tg_op = 'UPDATE' and (v_old - 'updated_at' - 'paid') = (v_new - 'updated_at' - 'paid') then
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

create index payments_business_status_idx on public.payments (business_id, status, kind, date);
create index expenses_business_status_idx on public.expenses (business_id, status, date desc);
create index items_business_name_idx on public.items (business_id, lower(name));
create index parties_business_type_name_idx on public.parties (business_id, type, lower(name));

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

create or replace function public.today_ist() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

create or replace function public.bill_status(p_status text, p_total numeric, p_paid numeric, p_due date) returns text
language sql stable set search_path = '' as $$
  select case
    when p_status = 'Cancelled' then 'Cancelled'
    when p_total - p_paid <= 0 then 'Paid'
    when p_due is not null and p_due < public.today_ist() then 'Overdue'
    when p_paid > 0 then 'Partial'
    else 'Unpaid'
  end
$$;

-- Escapes % and _ so a search for "50%" means the characters, not a pattern.
create or replace function public.like_pattern(p text) returns text
language sql immutable set search_path = '' as $$
  select '%' || replace(replace(replace(coalesce(p, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;

create or replace function public.page_limit(p integer) returns integer
language sql immutable set search_path = '' as $$
  select least(greatest(coalesce(p, 50), 1), 500)
$$;

/* ------------------------------------------------------------------ */
/* Bills                                                                */
/* ------------------------------------------------------------------ */

create or replace view public.bill_rows with (security_invoker = true) as
select v.id, v.business_id, v.kind, v.number, v.party_id, v.party_name, v.date, v.due_date, v.place_of_supply,
       v.inter_state, v.vehicle_number, v.boxes, v.notes, v.subtotal, v.discount, v.taxable, v.gst, v.cgst, v.sgst,
       v.igst, v.round_off, v.total, v.status as record_status, v.cancel_reason, v.cancelled_at, v.created_at,
       case when v.status = 'Cancelled' then 0 else v.paid end as paid,
       case when v.status = 'Cancelled' then 0 else v.total - v.paid end as balance,
       public.bill_status(v.status, v.total, v.paid, v.due_date) as status
  from public.vouchers v;

create or replace function public.list_bills(
  p_business uuid, p_kind text, p_search text default '', p_status text default 'All',
  p_from date default null, p_to date default null, p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with f as (
    select * from public.bill_rows b
     where b.business_id = p_business and b.kind = p_kind
       and (coalesce(p_search, '') = '' or b.number ilike public.like_pattern(p_search)
            or b.party_name ilike public.like_pattern(p_search) or b.vehicle_number ilike public.like_pattern(p_search))
       and (coalesce(p_status, 'All') = 'All' or b.status = p_status)
       and (p_from is null or b.date >= p_from) and (p_to is null or b.date <= p_to)
  ), page as (
    select * from f order by date desc, created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'business_id' order by page.date desc, page.created_at desc, page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'active_count', (select count(*) from f where record_status = 'Active'),
    'any', exists (select 1 from public.vouchers where business_id = p_business and kind = p_kind),
    'totals', (select jsonb_build_object(
        'taxable', coalesce(sum(taxable), 0), 'gst', coalesce(sum(gst), 0), 'total', coalesce(sum(total), 0),
        'paid', coalesce(sum(paid), 0), 'due', coalesce(sum(greatest(balance, 0)), 0), 'boxes', coalesce(sum(boxes), 0))
      from f where record_status = 'Active')
  )
$$;

create or replace function public.get_bill(p_business uuid, p_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(b) - 'business_id' || jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'item_id', l.item_id, 'name', l.name, 'hsn', l.hsn, 'unit', l.unit, 'qty', l.qty, 'price', l.price,
        'discount', l.discount, 'gst_rate', l.gst_rate, 'cost', l.cost, 'taxable', l.taxable, 'tax', l.tax, 'amount', l.amount
      ) order by l.line_no) from public.voucher_lines l where l.voucher_id = b.id), '[]'::jsonb),
    'auto_payment', (select jsonb_build_object('amount', p.amount, 'mode', p.mode)
                       from public.payments p where p.voucher_id = b.id and p.auto and p.status = 'Active' limit 1),
    'other_paid', coalesce((select sum(p.amount) from public.payments p where p.voucher_id = b.id and not p.auto and p.status = 'Active'), 0)
  )
  from public.bill_rows b where b.business_id = p_business and b.id = p_id
$$;

-- Bills of one party that still have something due, oldest first (for "Against Bill").
create or replace function public.open_bills(p_business uuid, p_party uuid, p_include uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'number', b.number, 'date', b.date, 'total', b.total,
                                               'balance', b.balance, 'status', b.status) order by b.date, b.created_at), '[]'::jsonb)
    from public.bill_rows b
   where b.business_id = p_business and b.party_id = p_party and b.record_status = 'Active'
     and (b.balance > 0 or b.id = p_include)
$$;

/* ------------------------------------------------------------------ */
/* Payments and expenses                                                */
/* ------------------------------------------------------------------ */

create or replace function public.list_payments(
  p_business uuid, p_kind text, p_search text default '', p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with f as (
    select p.id, p.kind, p.party_id, p.party_name, p.date, p.amount, p.mode, p.reference, p.note, p.voucher_id, p.auto,
           p.created_at, v.number as bill_number
      from public.payments p left join public.vouchers v on v.id = p.voucher_id
     where p.business_id = p_business and p.kind = p_kind and p.status = 'Active'
       and (coalesce(p_search, '') = '' or p.party_name ilike public.like_pattern(p_search)
            or p.reference ilike public.like_pattern(p_search) or p.note ilike public.like_pattern(p_search)
            or v.number ilike public.like_pattern(p_search))
  ), page as (
    select * from f order by date desc, created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by page.date desc, page.created_at desc, page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'total', (select coalesce(sum(amount), 0) from f),
    'this_month', (select coalesce(sum(amount), 0) from f where date >= date_trunc('month', public.today_ist())::date)
  )
$$;

create or replace function public.list_expenses(
  p_business uuid, p_category text default 'All', p_from date default null, p_to date default null,
  p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with a as (
    select e.id, e.date, e.category, e.description, e.amount, e.mode, e.created_at
      from public.expenses e
     where e.business_id = p_business and e.status = 'Active'
       and (p_from is null or e.date >= p_from) and (p_to is null or e.date <= p_to)
  ), f as (
    select * from a where coalesce(p_category, 'All') = 'All' or category = p_category
  ), page as (
    select * from f order by date desc, created_at desc, id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by page.date desc, page.created_at desc, page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'total', (select coalesce(sum(amount), 0) from f),
    'all_total', (select coalesce(sum(amount), 0) from a),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'total', total) order by total desc)
                               from (select category, sum(amount) as total from a group by category) c), '[]'::jsonb)
  )
$$;

/* ------------------------------------------------------------------ */
/* Items                                                                */
/* ------------------------------------------------------------------ */

create or replace function public.list_items(
  p_business uuid, p_search text default '', p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with a as (
    select i.id, i.name, i.sku, i.hsn, i.unit, i.purchase_price, i.sale_price, i.gst_rate, i.stock, i.reorder_level, i.updated_at
      from public.items i where i.business_id = p_business
  ), f as (
    select * from a
     where coalesce(p_search, '') = '' or name ilike public.like_pattern(p_search)
        or sku ilike public.like_pattern(p_search) or hsn ilike public.like_pattern(p_search)
  ), page as (
    select * from f order by lower(name), id limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by lower(page.name), page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f),
    'filtered_value', (select coalesce(round(sum(stock * purchase_price), 2), 0) from f),
    'all_count', (select count(*) from a),
    'all_value', (select coalesce(round(sum(stock * purchase_price), 2), 0) from a),
    'low_count', (select count(*) from a where stock <= reorder_level),
    'low', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', stock, 'unit', unit) order by lower(name))
                       from (select * from a where stock <= reorder_level order by lower(name) limit 50) l), '[]'::jsonb)
  )
$$;

/* ------------------------------------------------------------------ */
/* Parties                                                              */
/* ------------------------------------------------------------------ */

create or replace view public.party_balance_rows with (security_invoker = true) as
select p.id, p.business_id, p.name, p.type, p.phone, p.email, p.gstin, p.address, p.city, p.state, p.opening_balance,
       p.updated_at,
       coalesce(b.billed, 0) as billed,
       coalesce(y.paid, 0) as paid,
       p.opening_balance + coalesce(b.billed, 0) - coalesce(y.paid, 0) as balance
  from public.parties p
  left join lateral (
    select sum(v.total) as billed from public.vouchers v
     where v.business_id = p.business_id and v.party_id = p.id and v.status = 'Active'
       and v.kind = case p.type when 'Customer' then 'Sale' else 'Purchase' end
  ) b on true
  left join lateral (
    select sum(x.amount) as paid from public.payments x
     where x.business_id = p.business_id and x.party_id = p.id and x.status = 'Active'
       and x.kind = case p.type when 'Customer' then 'In' else 'Out' end
  ) y on true;

create or replace function public.list_parties(
  p_business uuid, p_type text default null, p_search text default '', p_sort text default 'name',
  p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with f as (
    select * from public.party_balance_rows r
     where r.business_id = p_business and (p_type is null or r.type = p_type)
       and (coalesce(p_search, '') = '' or r.name ilike public.like_pattern(p_search) or r.city ilike public.like_pattern(p_search)
            or r.phone ilike public.like_pattern(p_search) or r.gstin ilike public.like_pattern(p_search))
  ), page as (
    select * from f
     order by case when p_sort = 'balance' then -abs(balance) end, lower(name), id
     limit public.page_limit(p_limit) offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'business_id'
                       order by case when p_sort = 'balance' then -abs(page.balance) end, lower(page.name), page.id) from page), '[]'::jsonb),
    'count', (select count(*) from f)
  )
$$;

-- Total owed to us and by us, across all parties.
create or replace function public.balances_summary(p_business uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'receivable', coalesce(sum(greatest(balance, 0)) filter (where type = 'Customer'), 0),
    'payable', coalesce(sum(greatest(balance, 0)) filter (where type = 'Supplier'), 0),
    'customers_owing', count(*) filter (where type = 'Customer' and balance > 0),
    'suppliers_owed', count(*) filter (where type = 'Supplier' and balance > 0)
  )
  from public.party_balance_rows where business_id = p_business
$$;

-- Every active bill and payment for one party, with a running balance.
create or replace function public.party_statement(p_business uuid, p_party uuid) returns jsonb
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
    select x.id, x.date, case p.type when 'Customer' then 'Payment received' else 'Payment made' end,
           concat_ws(' · ', nullif(v.number, ''), x.mode, nullif(x.reference, '')), 0, x.amount, x.created_at
      from public.payments x cross join p left join public.vouchers v on v.id = x.voucher_id
     where x.business_id = p_business and x.party_id = p_party and x.status = 'Active'
       and x.kind = case p.type when 'Customer' then 'In' else 'Out' end
  ), s as (
    select raw.*, (select opening_balance from p) + sum(bill - paid) over (order by date, bill desc, created_at, key) as balance
      from raw
  )
  select jsonb_build_object(
    'opening', (select opening_balance from p),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'date', date, 'type', type, 'ref', ref, 'bill', bill,
                        'paid', paid, 'balance', balance) order by date, bill desc, created_at, key) from s), '[]'::jsonb)
  )
$$;

/* ------------------------------------------------------------------ */
/* Profit & loss, GST and dashboard                                     */
/* ------------------------------------------------------------------ */

create or replace function public.pnl(p_business uuid, p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with s as (
    select coalesce(sum(taxable), 0) as revenue, coalesce(sum(gst), 0) as gst_out, coalesce(sum(total), 0) as gross_sales, count(*) as n
      from public.vouchers where business_id = p_business and kind = 'Sale' and status = 'Active' and date between p_from and p_to
  ), c as (
    select coalesce(round(sum(l.qty * l.cost), 2), 0) as cogs
      from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
     where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
  ), pu as (
    select coalesce(sum(taxable), 0) as purchases, coalesce(sum(gst), 0) as gst_in, count(*) as n
      from public.vouchers where business_id = p_business and kind = 'Purchase' and status = 'Active' and date between p_from and p_to
  ), e as (
    select coalesce(sum(amount), 0) as expenses, count(*) as n
      from public.expenses where business_id = p_business and status = 'Active' and date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue', s.revenue, 'cogs', c.cogs, 'grossProfit', s.revenue - c.cogs, 'operatingExpenses', e.expenses,
    'netProfit', s.revenue - c.cogs - e.expenses, 'purchases', pu.purchases, 'gstOut', s.gst_out, 'gstIn', pu.gst_in,
    'salesTotal', s.gross_sales, 'salesCount', s.n, 'purchaseCount', pu.n, 'expenseCount', e.n
  ) from s, c, pu, e
$$;

-- Profit per day or per month, for the chart.
create or replace function public.pnl_series(p_business uuid, p_from date, p_to date, p_bucket text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with b as (
    select (case when p_bucket = 'month' then date_trunc('month', d) else d end)::date as bucket, src, amt
      from (
        select v.date as d, 'rev' as src, v.taxable as amt from public.vouchers v
         where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
        union all
        select v.date, 'cogs', l.qty * l.cost from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
         where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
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

-- GST by rate. Same-state tax is split per line: CGST = half rounded to the paisa, SGST = the rest.
create or replace function public.gst_summary(p_business uuid, p_kind text, p_from date, p_to date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('rate', rate, 'taxable', taxable, 'cgst', cgst, 'sgst', sgst, 'igst', igst,
                                               'tax', cgst + sgst + igst) order by rate), '[]'::jsonb)
    from (
      select l.gst_rate as rate, sum(l.taxable) as taxable,
             sum(case when v.inter_state then 0 else round(l.tax / 2, 2) end) as cgst,
             sum(case when v.inter_state then 0 else l.tax - round(l.tax / 2, 2) end) as sgst,
             sum(case when v.inter_state then l.tax else 0 end) as igst
        from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
       where v.business_id = p_business and v.kind = p_kind and v.status = 'Active' and v.date between p_from and p_to
       group by l.gst_rate
    ) r
$$;

create or replace function public.dashboard_summary(p_business uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with m as (
    select public.pnl(p_business, date_trunc('month', public.today_ist())::date, public.today_ist()) as month
  ), o as (
    select count(*) as n, coalesce(sum(balance), 0) as amount from public.bill_rows
     where business_id = p_business and kind = 'Sale' and status = 'Overdue'
  )
  select public.balances_summary(p_business) || jsonb_build_object(
    'month', m.month,
    'overdue', o.n, 'overdueAmount', o.amount,
    'lowStock', (select count(*) from public.items where business_id = p_business and stock <= reorder_level),
    'isEmpty', not (exists (select 1 from public.items where business_id = p_business)
                 or exists (select 1 from public.parties where business_id = p_business)
                 or exists (select 1 from public.vouchers where business_id = p_business)
                 or exists (select 1 from public.expenses where business_id = p_business))
  ) from m, o
$$;

-- Latest bills, payments and expenses, newest first.
create or replace function public.recent_activity(p_business uuid, p_limit integer default 8) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(a) order by a.date desc, a.created_at desc), '[]'::jsonb) from (
    select * from (
      select b.id, b.date, b.created_at, b.party_name as party, b.kind as category,
             b.number || ' · ' || b.status as detail, b.total as amount, 'none' as direction
        from public.bill_rows b where b.business_id = p_business
       order by b.date desc, b.created_at desc limit public.page_limit(p_limit)
    ) v
    union all
    select * from (
      select p.id, p.date, p.created_at, p.party_name, case p.kind when 'In' then 'Payment In' else 'Payment Out' end,
             p.mode, p.amount, case p.kind when 'In' then 'in' else 'out' end
        from public.payments p where p.business_id = p_business and p.status = 'Active'
       order by p.date desc, p.created_at desc limit public.page_limit(p_limit)
    ) x
    union all
    select * from (
      select e.id, e.date, e.created_at, e.description, 'Expense', e.category || ' · ' || e.mode, e.amount, 'out'
        from public.expenses e where e.business_id = p_business and e.status = 'Active'
       order by e.date desc, e.created_at desc limit public.page_limit(p_limit)
    ) e
    order by 2 desc, 3 desc limit public.page_limit(p_limit)
  ) a
$$;

-- Overdue bills and low stock, for the bell.
create or replace function public.notifications(p_business uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'overdue', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'number', number, 'party_name', party_name, 'balance', balance) order by due_date)
                           from (select * from public.bill_rows where business_id = p_business and status = 'Overdue' order by due_date limit 20) o), '[]'::jsonb),
    'low', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'stock', stock, 'unit', unit) order by lower(name))
                       from (select * from public.items where business_id = p_business and stock <= reorder_level order by lower(name) limit 20) l), '[]'::jsonb)
  )
$$;

-- Top matches across items, parties, bills and expenses.
create or replace function public.global_search(p_business uuid, p_query text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(r), '[]'::jsonb) from (
    (select 'item' as type, name as label, 'Item · ' || sku as sub, null as kind from public.items
      where business_id = p_business and (name ilike public.like_pattern(p_query) or sku ilike public.like_pattern(p_query))
      order by lower(name) limit 3)
    union all
    (select 'party', name, type || ' · ' || city, type from public.parties
      where business_id = p_business and name ilike public.like_pattern(p_query) order by lower(name) limit 3)
    union all
    (select 'bill', number, kind || ' · ' || party_name, kind from public.vouchers
      where business_id = p_business and number ilike public.like_pattern(p_query) order by date desc limit 3)
    union all
    (select 'expense', description, 'Expense · ' || category, null from public.expenses
      where business_id = p_business and status = 'Active' and description ilike public.like_pattern(p_query) order by date desc limit 2)
  ) r
  where coalesce(btrim(p_query), '') <> ''
$$;

/* ------------------------------------------------------------------ */
/* Grants                                                               */
/* ------------------------------------------------------------------ */

grant select on public.bill_rows, public.party_balance_rows to authenticated;
grant execute on function
  public.today_ist(), public.bill_status(text, numeric, numeric, date), public.like_pattern(text), public.page_limit(integer),
  public.list_bills(uuid, text, text, text, date, date, integer, integer), public.get_bill(uuid, uuid),
  public.open_bills(uuid, uuid, uuid), public.list_payments(uuid, text, text, integer, integer),
  public.list_expenses(uuid, text, date, date, integer, integer), public.list_items(uuid, text, integer, integer),
  public.list_parties(uuid, text, text, text, integer, integer), public.balances_summary(uuid), public.party_statement(uuid, uuid),
  public.pnl(uuid, date, date), public.pnl_series(uuid, date, date, text), public.gst_summary(uuid, text, date, date),
  public.dashboard_summary(uuid), public.recent_activity(uuid, integer), public.notifications(uuid), public.global_search(uuid, text)
to authenticated;

commit;
