import { useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';

export default function Ledger() {
  const { ledger, partyBalances } = useStore();
  const [filter, setFilter] = useState<'all' | 'Customer' | 'Supplier'>('all');

  const totalDebit = ledger.reduce((s, e) => s + e.debit, 0);
  const totalCredit = ledger.reduce((s, e) => s + e.credit, 0);
  const balance = totalCredit - totalDebit;

  const filteredBalances = partyBalances.filter((p) => filter === 'all' || p.type === filter);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Total Debit</p>
          <p className="text-2xl font-semibold text-rose-600 mt-1">{formatINR(totalDebit)}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Total Credit</p>
          <p className="text-2xl font-semibold text-emerald-600 mt-1">{formatINR(totalCredit)}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Closing Balance</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">{formatINR(balance)}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Party Balances</h3>
            <p className="text-xs text-slate-500">Customer & supplier running balances</p>
          </div>
          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg text-sm">
            {(['all', 'Customer', 'Supplier'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-md font-medium transition ${filter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {f === 'all' ? 'All' : f === 'Customer' ? 'Customers' : 'Suppliers'}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-5 py-3 font-medium">Party</th>
                <th className="px-5 py-3 font-medium">Type</th>
                <th className="px-5 py-3 font-medium text-right">Debit</th>
                <th className="px-5 py-3 font-medium text-right">Credit</th>
                <th className="px-5 py-3 font-medium text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBalances.map((p) => (
                <tr key={p.partyId} className="hover:bg-slate-50 transition">
                  <td className="px-5 py-3 font-medium text-slate-800">{p.name}</td>
                  <td className="px-5 py-3">
                    <span className={`text-xs font-medium px-2 py-1 rounded-full ${p.type === 'Customer' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'}`}>{p.type}</span>
                  </td>
                  <td className="px-5 py-3 text-right text-rose-600 font-medium">{p.debit ? formatINR(p.debit) : '—'}</td>
                  <td className="px-5 py-3 text-right text-emerald-600 font-medium">{p.credit ? formatINR(p.credit) : '—'}</td>
                  <td className="px-5 py-3 text-right font-semibold text-slate-900">{p.balance ? formatINR(Math.abs(p.balance)) : 'Cleared'}{p.balance !== 0 && <span className={`ml-1 text-xs ${p.balance >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{p.balance >= 0 ? 'Cr' : 'Dr'}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h3 className="text-base font-semibold text-slate-900">General Ledger</h3>
          <p className="text-xs text-slate-500">All entries with running balance</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">Account</th>
                <th className="px-5 py-3 font-medium">Description</th>
                <th className="px-5 py-3 font-medium text-right">Debit</th>
                <th className="px-5 py-3 font-medium text-right">Credit</th>
                <th className="px-5 py-3 font-medium text-right">Running</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.length === 0 && (
                <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">No ledger entries yet. Record sales, purchases or expenses to populate the ledger.</td></tr>
              )}
              {ledger.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50 transition">
                  <td className="px-5 py-3 text-slate-500">{new Date(e.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</td>
                  <td className="px-5 py-3 font-medium text-slate-800">{e.account}</td>
                  <td className="px-5 py-3 text-slate-500">{e.description}</td>
                  <td className="px-5 py-3 text-right text-rose-600 font-medium">{e.debit ? formatINR(e.debit) : '—'}</td>
                  <td className="px-5 py-3 text-right text-emerald-600 font-medium">{e.credit ? formatINR(e.credit) : '—'}</td>
                  <td className="px-5 py-3 text-right font-medium text-slate-700">{formatINR(e.running)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold text-slate-800">
                <td className="px-5 py-3" colSpan={3}>Total</td>
                <td className="px-5 py-3 text-right text-rose-700">{formatINR(totalDebit)}</td>
                <td className="px-5 py-3 text-right text-emerald-700">{formatINR(totalCredit)}</td>
                <td className="px-5 py-3 text-right text-slate-800">{formatINR(balance)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
