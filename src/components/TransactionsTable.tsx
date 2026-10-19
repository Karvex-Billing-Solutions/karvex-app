import { transactions, formatINR } from '@/data/mockData';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';

const statusStyles: Record<string, string> = {
  Paid: 'bg-emerald-50 text-emerald-700',
  Pending: 'bg-amber-50 text-amber-700',
  Overdue: 'bg-rose-50 text-rose-700',
};

export default function TransactionsTable({ limit }: { limit?: number }) {
  const rows = limit ? transactions.slice(0, limit) : transactions;
  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Recent Transactions</h3>
          <p className="text-xs text-slate-500">Latest credits and debits</p>
        </div>
        <button className="text-sm text-emerald-600 hover:text-emerald-700 font-medium">View all</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
              <th className="px-5 py-3 font-medium">Party</th>
              <th className="px-5 py-3 font-medium">Category</th>
              <th className="px-5 py-3 font-medium">Mode</th>
              <th className="px-5 py-3 font-medium">Date</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50 transition">
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-7 w-7 rounded-full flex items-center justify-center ${
                        t.type === 'credit'
                          ? 'bg-emerald-50 text-emerald-600'
                          : 'bg-rose-50 text-rose-600'
                      }`}
                    >
                      {t.type === 'credit' ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </span>
                    <span className="font-medium text-slate-800">{t.party}</span>
                  </div>
                </td>
                <td className="px-5 py-3 text-slate-500">{t.category}</td>
                <td className="px-5 py-3 text-slate-500">{t.mode}</td>
                <td className="px-5 py-3 text-slate-500">
                  {new Date(t.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                </td>
                <td className="px-5 py-3">
                  <span className={`text-xs font-medium px-2 py-1 rounded-full ${statusStyles[t.status]}`}>
                    {t.status}
                  </span>
                </td>
                <td
                  className={`px-5 py-3 text-right font-semibold ${
                    t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {t.type === 'credit' ? '+' : '−'} {formatINR(t.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
