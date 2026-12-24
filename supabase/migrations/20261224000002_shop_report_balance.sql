-- KARVEX Shop reports: a Balance column. For each day, the part of that day's bills not paid at the
-- counter (sales less what was paid on the bill itself). Balance paid later does not change it: that
-- money shows as Cash or UPI on the day it is received. Otherwise unchanged from 20261218000001.

begin;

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
             0::numeric as expenses, 0::numeric as cash_expenses,
             greatest(v.total - coalesce((select sum(p.amount) from public.payments p
                                           where p.voucher_id = v.id and p.business_id = v.business_id
                                             and p.auto and p.kind = 'In' and p.status = 'Active'), 0), 0) as balance
        from public.vouchers v
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      select v.date, 0, 0, 0, l.qty * l.cost, 0, 0, 0, 0, 0, 0, 0
        from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      select p.date, 0, 0, 0, 0,
             case when p.kind = 'In' and p.mode = 'Cash' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode = 'UPI' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode not in ('Cash', 'UPI') then p.amount else 0 end,
             case when p.kind = 'Out' and p.mode = 'Cash' then p.amount else 0 end, 0, 0, 0
        from public.payments p
       where p.business_id = p_business and p.status = 'Active' and p.date between p_from and p_to
      union all
      select e.date, 0, 0, 0, 0, 0, 0, 0, 0, e.amount, case when e.mode = 'Cash' then e.amount else 0 end, 0
        from public.expenses e
       where e.business_id = p_business and e.status = 'Active' and e.date between p_from and p_to
    ), d as (
      select d, sum(bills) as bills, sum(sales) as sales, sum(revenue) as revenue, round(sum(cogs), 2) as cogs,
             sum(cash_in) as cash_in, sum(upi_in) as upi_in, sum(other_in) as other_in, sum(cash_out) as cash_out,
             sum(expenses) as expenses, sum(cash_expenses) as cash_expenses, sum(balance) as balance
        from x group by d
    )
    select jsonb_build_object(
      'days', coalesce((select jsonb_agg(jsonb_build_object(
                 'date', d, 'bills', bills, 'sales', sales, 'cash_in', cash_in, 'upi_in', upi_in, 'other_in', other_in,
                 'balance', balance, 'expenses', expenses, 'cash_in_hand', cash_in - cash_out - cash_expenses,
                 'profit', revenue - cogs - expenses) order by d) from d), '[]'::jsonb),
      'bills', coalesce((select sum(bills) from d), 0),
      'sales', coalesce((select sum(sales) from d), 0),
      'cash_in', coalesce((select sum(cash_in) from d), 0),
      'upi_in', coalesce((select sum(upi_in) from d), 0),
      'other_in', coalesce((select sum(other_in) from d), 0),
      'balance', coalesce((select sum(balance) from d), 0),
      'expenses', coalesce((select sum(expenses) from d), 0),
      'cash_expenses', coalesce((select sum(cash_expenses) from d), 0),
      'cash_out', coalesce((select sum(cash_out) from d), 0),
      'cash_in_hand', coalesce((select sum(cash_in - cash_out - cash_expenses) from d), 0),
      'cogs', coalesce((select sum(cogs) from d), 0),
      'profit', coalesce((select sum(revenue - cogs - expenses) from d), 0)
    )
  );
end $$;

commit;
