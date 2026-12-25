-- KARVEX Shop (medicine shop) reports: say how much of the money received was balance paid later.
-- Cash and UPI on a day are every payment received that day: what was paid at the counter on that day's
-- bills, plus balance customers paid later on bills left on balance (often from earlier days). The second
-- part made "Cash received" look bigger than the day's sales. The report now also returns that part:
-- balance_received (all modes) and balance_received_cash / _upi / _other, for each day and in total.
-- Nothing else changes (from 20261224000002).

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
                                             and p.auto and p.kind = 'In' and p.status = 'Active'), 0), 0) as balance,
             0::numeric as bal_cash, 0::numeric as bal_upi, 0::numeric as bal_other
        from public.vouchers v
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      select v.date, 0, 0, 0, l.qty * l.cost, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        from public.voucher_lines l join public.vouchers v on v.id = l.voucher_id
       where v.business_id = p_business and v.kind = 'Sale' and v.status = 'Active' and v.date between p_from and p_to
      union all
      -- Money received. "auto" is what was paid at the counter on the bill itself; any other money received
      -- is balance paid later.
      select p.date, 0, 0, 0, 0,
             case when p.kind = 'In' and p.mode = 'Cash' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode = 'UPI' then p.amount else 0 end,
             case when p.kind = 'In' and p.mode not in ('Cash', 'UPI') then p.amount else 0 end,
             case when p.kind = 'Out' and p.mode = 'Cash' then p.amount else 0 end, 0, 0, 0,
             case when p.kind = 'In' and not p.auto and p.mode = 'Cash' then p.amount else 0 end,
             case when p.kind = 'In' and not p.auto and p.mode = 'UPI' then p.amount else 0 end,
             case when p.kind = 'In' and not p.auto and p.mode not in ('Cash', 'UPI') then p.amount else 0 end
        from public.payments p
       where p.business_id = p_business and p.status = 'Active' and p.date between p_from and p_to
      union all
      select e.date, 0, 0, 0, 0, 0, 0, 0, 0, e.amount, case when e.mode = 'Cash' then e.amount else 0 end, 0, 0, 0, 0
        from public.expenses e
       where e.business_id = p_business and e.status = 'Active' and e.date between p_from and p_to
    ), d as (
      select d, sum(bills) as bills, sum(sales) as sales, sum(revenue) as revenue, round(sum(cogs), 2) as cogs,
             sum(cash_in) as cash_in, sum(upi_in) as upi_in, sum(other_in) as other_in, sum(cash_out) as cash_out,
             sum(expenses) as expenses, sum(cash_expenses) as cash_expenses, sum(balance) as balance,
             sum(bal_cash) as bal_cash, sum(bal_upi) as bal_upi, sum(bal_other) as bal_other
        from x group by d
    )
    select jsonb_build_object(
      'days', coalesce((select jsonb_agg(jsonb_build_object(
                 'date', d, 'bills', bills, 'sales', sales, 'cash_in', cash_in, 'upi_in', upi_in, 'other_in', other_in,
                 'balance', balance, 'expenses', expenses, 'cash_in_hand', cash_in - cash_out - cash_expenses,
                 'profit', revenue - cogs - expenses,
                 'balance_received', bal_cash + bal_upi + bal_other, 'balance_received_cash', bal_cash,
                 'balance_received_upi', bal_upi, 'balance_received_other', bal_other) order by d) from d), '[]'::jsonb),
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
      'profit', coalesce((select sum(revenue - cogs - expenses) from d), 0),
      'balance_received', coalesce((select sum(bal_cash + bal_upi + bal_other) from d), 0),
      'balance_received_cash', coalesce((select sum(bal_cash) from d), 0),
      'balance_received_upi', coalesce((select sum(bal_upi) from d), 0),
      'balance_received_other', coalesce((select sum(bal_other) from d), 0)
    )
  );
end $$;

commit;
