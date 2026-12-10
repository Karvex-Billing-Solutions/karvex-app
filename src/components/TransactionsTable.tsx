import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useStore } from '@/store/StoreContext';
import { formatINR, fmtShort } from '@/lib/format';
import type { ViewKey } from './Sidebar';

export interface Activity {
  id: string;
  date: string;
  sortKey: string;
  party: string;
  category: 'Sale' | 'Purchase' | 'Payment In' | 'Payment Out' | 'Expense';
  detail: string;
  amount: number;
  direction: 'in' | 'out' | 'none';
  view: ViewKey;
}

/** Latest sales, purchases, payments and expenses, newest first. */
export function useActivity(): Activity[] {
  const { vouchers, payments, expenses, bills } = useStore();
  const rows: Activity[] = [
    ...vouchers.map((v) => ({
      id: v.id, date: v.date, sortKey: `${v.date}${v.createdAt}`, party: v.partyName,
      category: v.kind, detail: `${v.number} · ${bills[v.id]?.status ?? ''}`, amount: v.total, direction: 'none' as const,
      view: (v.kind === 'Sale' ? 'sales' : 'purchases') as ViewKey,
    })),
    ...payments.map((p) => ({
      id: p.id, date: p.date, sortKey: p.date, party: p.partyName,
      category: (p.kind === 'In' ? 'Payment In' : 'Payment Out') as Activity['category'], detail: p.mode,
      amount: p.amount, direction: (p.kind === 'In' ? 'in' : 'out') as Activity['direction'],
      view: (p.kind === 'In' ? 'paymentIn' : 'paymentOut') as ViewKey,
    })),
    ...expenses.map((e) => ({
      id: e.id, date: e.date, sortKey: e.date, party: e.description, category: 'Expense' as const,
      detail: `${e.category} · ${e.mode}`, amount: e.amount, direction: 'out' as const, view: 'expenses' as ViewKey,
    })),
  ];
  return rows.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}

export default function TransactionsTable({ limit = 8, onNavigate }: { limit?: number; onNavigate?: (v: ViewKey) => void }) {
  const rows = useActivity().slice(0, limit);
  return (
    <div className="card overflow-hidden">
      <div className="card-header !flex-row">
        <div>
          <h3 className="card-title">Recent Activity</h3>
          <p className="text-xs text-slate-500">Latest bills, payments and expenses</p>
        </div>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Party / Description</th>
              <th>Type</th>
              <th>Details</th>
              <th>Date</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={5} className="empty-state">Nothing recorded yet. Start with Inventory, then add a sale or purchase.</td></tr>
            )}
            {rows.map((t) => (
              <tr key={`${t.category}-${t.id}`} className={onNavigate ? 'cursor-pointer' : ''} onClick={() => onNavigate?.(t.view)}>
                <td>
                  <div className="flex items-center gap-2">
                    <span className={`h-6 w-6 shrink-0 rounded-full flex items-center justify-center ${t.direction === 'in' ? 'bg-emerald-50 text-emerald-800' : t.direction === 'out' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-600'}`}>
                      {t.direction === 'out' ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownLeft className="h-4 w-4" />}
                    </span>
                    <span className="font-medium text-slate-800">{t.party}</span>
                  </div>
                </td>
                <td className="text-slate-500">{t.category}</td>
                <td className="text-slate-500">{t.detail}</td>
                <td className="text-slate-500 whitespace-nowrap">{fmtShort(t.date)}</td>
                <td className={`text-right font-semibold whitespace-nowrap ${t.direction === 'in' ? 'text-emerald-700' : t.direction === 'out' ? 'text-rose-700' : 'text-slate-900'}`}>
                  {t.direction === 'in' ? '+ ' : t.direction === 'out' ? '− ' : ''}{formatINR(t.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
