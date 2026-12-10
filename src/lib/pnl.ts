import type { Expense, Voucher } from '@/store/StoreContext';
import { round2 } from './format';

export { toISODate, parseISODate } from './format';

export interface PnL {
  revenue: number; // sales, after discount, before GST
  cogs: number; // purchase cost of the goods actually sold
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  purchases: number; // all purchases in the period, for reference
  gstOut: number;
  gstIn: number;
  salesCount: number;
  purchaseCount: number;
  expenseCount: number;
}

/** Profit & loss for vouchers/expenses dated within [from, to] (inclusive, YYYY-MM-DD). */
export function computePnL(vouchers: Voucher[], expenses: Expense[], from: string, to: string): PnL {
  const inRange = (d: string) => d >= from && d <= to;
  const sales = vouchers.filter((v) => v.kind === 'Sale' && inRange(v.date));
  const purchases = vouchers.filter((v) => v.kind === 'Purchase' && inRange(v.date));
  const exp = expenses.filter((e) => inRange(e.date));

  const revenue = round2(sales.reduce((s, v) => s + v.taxable, 0));
  // Cost uses the purchase price saved on each sale line, so unsold stock is not counted as a cost.
  const cogs = round2(sales.reduce((s, v) => s + v.lines.reduce((a, l) => a + l.qty * (l.cost || 0), 0), 0));
  const operatingExpenses = round2(exp.reduce((s, e) => s + e.amount, 0));
  const grossProfit = round2(revenue - cogs);

  return {
    revenue,
    cogs,
    grossProfit,
    operatingExpenses,
    netProfit: round2(grossProfit - operatingExpenses),
    purchases: round2(purchases.reduce((s, v) => s + v.taxable, 0)),
    gstOut: round2(sales.reduce((s, v) => s + v.gst, 0)),
    gstIn: round2(purchases.reduce((s, v) => s + v.gst, 0)),
    salesCount: sales.length,
    purchaseCount: purchases.length,
    expenseCount: exp.length,
  };
}
