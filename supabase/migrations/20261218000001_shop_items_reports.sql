-- KARVEX Shop: item details a medicine shop needs, and a day-by-day sales report.
--   * items get size (e.g. "100 ml", "10 tablets"), pieces per pack, barcode, batch and expiry date;
--     all optional; a barcode is unique within a business when it is set;
--   * list_items returns and searches them, and lists items that expire within 60 days;
--   * counter_items returns barcode and size, so billing counters can scan;
--   * shop_report gives, per day, bills, sales, money in by mode, expenses and profit (owners, staff,
--     accountants; RLS applies because it runs as the caller).

alter table public.items
  add column size    text    not null default '',
  add column pieces  integer not null default 1,
  add column barcode text    not null default '',
  add column batch   text    not null default '',
  add column expiry  date;

alter table public.items
  add constraint items_shop_fields check (
    char_length(size) <= 30 and char_length(batch) <= 30 and pieces between 1 and 10000
    and barcode ~ '^[0-9A-Za-z._/-]{0,48}$'
  );

create unique index items_business_barcode_key on public.items (business_id, barcode) where barcode <> '';
create index items_business_expiry_idx on public.items (business_id, expiry) where expiry is not null;

grant insert (size, pieces, barcode, batch, expiry) on public.items to authenticated;
grant update (size, pieces, barcode, batch, expiry) on public.items to authenticated;

create or replace function public.list_items(
  p_business uuid, p_search text default '', p_limit integer default 50, p_offset integer default 0
) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with a as (
    select i.id, i.name, i.sku, i.hsn, i.unit, i.purchase_price, i.sale_price, i.gst_rate, i.stock, i.reorder_level, i.updated_at,
           i.size, i.pieces, i.barcode, i.batch, i.expiry
      from public.items i where i.business_id = p_business
  ), f as (
    select * from a
     where coalesce(p_search, '') = '' or name ilike public.like_pattern(p_search)
        or sku ilike public.like_pattern(p_search) or hsn ilike public.like_pattern(p_search)
        or barcode = trim(p_search) or batch ilike public.like_pattern(p_search)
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
                       from (select * from a where stock <= reorder_level order by lower(name) limit 50) l), '[]'::jsonb),
    'expiring_count', (select count(*) from a where expiry is not null and expiry <= current_date + 60 and stock > 0),
    'expiring', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'batch', batch, 'expiry', expiry, 'stock', stock)
                                           order by expiry, lower(name))
                            from (select * from a where expiry is not null and expiry <= current_date + 60 and stock > 0
                                   order by expiry, lower(name) limit 50) x), '[]'::jsonb)
  )
$$;

create or replace function public.counter_items(p_business uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'unit', i.unit, 'sale_price', i.sale_price,
                                               'stock', i.stock, 'size', i.size, 'barcode', i.barcode) order by lower(i.name), i.id), '[]'::jsonb)
    from public.items i
   where i.business_id = p_business and public.is_member(p_business)
$$;

-- Day by day between two dates (at most 366 days). Money in counts payments received (a bill paid at the
-- counter records one); cash in hand is cash received less cash paid out and cash expenses.
create or replace function public.shop_report(p_business uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of one year or less.' using errcode = '22023';
  end if;
  return (
    with x as (
      select v.date as d, 1 as bills, v.total as sales, v.taxable as revenue, 0::numeric as cogs,
             0::numeric as cash_in, 0::numeric as upi_in, 0::numeric as other_in, 0::numeric as cash_out,
             0::numeric as expenses, 0::numeric as cash_expenses
        from public.vouchers v
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      select v.date, 0, 0, 0, l.qty * l.cost, 0, 0, 0, 0, 0, 0
        from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      select p.date, 0, 0, 0, 0,
             case when p.kind = 'In' and p.mode = 'Cash' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode = 'UPI' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode not in ('Cash', 'UPI') then p.amount else 0 end,
             case when p.kind = 'Out' and p.mode = 'Cash' then p.amount else 0 end, 0, 0
        from public.payments p
       where p.business_id = p_business and p.status = 'Active' and p.date between p_from and p_to
      union all
      select e.date, 0, 0, 0, 0, 0, 0, 0, 0, e.amount, case when e.mode = 'Cash' then e.amount else 0 end
        from public.expenses e
       where e.business_id = p_business and e.status = 'Active' and e.date between p_from and p_to
    ), d as (
      select d, sum(bills) as bills, sum(sales) as sales, sum(revenue) as revenue, round(sum(cogs), 2) as cogs,
             sum(cash_in) as cash_in, sum(upi_in) as upi_in, sum(other_in) as other_in, sum(cash_out) as cash_out,
             sum(expenses) as expenses, sum(cash_expenses) as cash_expenses
        from x group by d
    )
    select jsonb_build_object(
      'days', coalesce((select jsonb_agg(jsonb_build_object(
                 'date', d, 'bills', bills, 'sales', sales, 'cash_in', cash_in, 'upi_in', upi_in, 'other_in', other_in,
                 'expenses', expenses, 'cash_in_hand', cash_in - cash_out - cash_expenses,
                 'profit', revenue - cogs - expenses) order by d) from d), '[]'::jsonb),
      'bills', coalesce((select sum(bills) from d), 0),
      'sales', coalesce((select sum(sales) from d), 0),
      'cash_in', coalesce((select sum(cash_in) from d), 0),
      'upi_in', coalesce((select sum(upi_in) from d), 0),
      'other_in', coalesce((select sum(other_in) from d), 0),
      'expenses', coalesce((select sum(expenses) from d), 0),
      'cash_expenses', coalesce((select sum(cash_expenses) from d), 0),
      'cash_out', coalesce((select sum(cash_out) from d), 0),
      'cash_in_hand', coalesce((select sum(cash_in - cash_out - cash_expenses) from d), 0),
      'cogs', coalesce((select sum(cogs) from d), 0),
      'profit', coalesce((select sum(revenue - cogs - expenses) from d), 0)
    )
  );
end $$;

revoke all on function public.shop_report(uuid, date, date) from public, anon;
grant execute on function public.shop_report(uuid, date, date) to authenticated;
