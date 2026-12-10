import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useActivity } from '@/lib/queries';
import { formatINR, fmtShort } from '@/lib/format';
import type { Activity } from '@/lib/api';
import { LoadError } from './QueryState';
import type { ViewKey } from './Sidebar';

const viewOf: Record<Activity['category'], ViewKey> = {
  Sale: 'sales', Purchase: 'purchases', 'Payment In': 'paymentIn', 'Payment Out': 'paymentOut', Expense: 'expenses',
};

/** Latest sales, purchases, payments and expenses, newest first (from the server). */
export default function TransactionsTable({ limit = 8, onNavigate }: { limit?: number; onNavigate?: (v: ViewKey) => void }) {
  const q = useActivity(limit);
  const rows = q.data ?? [];
  return (
    <div className="card overflow-hidden">
      <div className="card-header !flex-row">
        <div>
          <h3 className="card-title">Recent Activity</h3>
          <p className="text-xs text-slate-500">Latest bills, payments and expenses</p>
        </div>
      </div>
      {q.isError && <div className="p-3"><LoadError error={q.error} onRetry={() => q.refetch()} /></div>}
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
            {q.isPending && <tr><td colSpan={5} className="empty-state">Loading…</td></tr>}
            {q.isSuccess && rows.length === 0 && (
              <tr><td colSpan={5} className="empty-state">Nothing recorded yet. Start with Inventory, then add a sale or purchase.</td></tr>
            )}
            {rows.map((t) => (
              <tr key={`${t.category}-${t.id}`} className={onNavigate ? 'cursor-pointer' : ''} onClick={() => onNavigate?.(viewOf[t.category])}>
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
