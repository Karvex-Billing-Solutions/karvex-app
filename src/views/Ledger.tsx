import { useMemo, useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR, fmtDay, round2 } from '@/lib/format';
import ExportButtons from '@/components/ExportButtons';
import { inputClass } from '@/components/Field';
import { fmtDate, type ExportDoc } from '@/lib/exporter';

interface Row { key: string; date: string; type: string; ref: string; bill: number; paid: number; balance: number }

export default function Ledger() {
  const { parties, vouchers, payments, partyBalances } = useStore();
  const [filter, setFilter] = useState<'all' | 'Customer' | 'Supplier'>('all');
  const [partyId, setPartyId] = useState('');

  const filteredBalances = partyBalances
    .filter((p) => filter === 'all' || p.type === filter)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  const receivable = round2(partyBalances.filter((p) => p.type === 'Customer').reduce((s, p) => s + Math.max(p.balance, 0), 0));
  const payable = round2(partyBalances.filter((p) => p.type === 'Supplier').reduce((s, p) => s + Math.max(p.balance, 0), 0));

  const party = parties.find((p) => p.id === partyId);
  const statement = useMemo<Row[]>(() => {
    if (!party) return [];
    const isCustomer = party.type === 'Customer';
    const raw: Omit<Row, 'balance'>[] = [];
    vouchers
      .filter((v) => v.partyId === party.id && v.kind === (isCustomer ? 'Sale' : 'Purchase'))
      .forEach((v) => raw.push({ key: v.id, date: v.date, type: isCustomer ? 'Sale' : 'Purchase', ref: v.number, bill: v.total, paid: 0 }));
    payments
      .filter((p) => p.partyId === party.id && p.kind === (isCustomer ? 'In' : 'Out'))
      .forEach((p) => raw.push({
        key: p.id, date: p.date, type: isCustomer ? 'Payment received' : 'Payment made',
        ref: [vouchers.find((v) => v.id === p.voucherId)?.number, p.mode, p.reference].filter(Boolean).join(' · '),
        bill: 0, paid: p.amount,
      }));
    raw.sort((a, b) => a.date.localeCompare(b.date) || b.bill - a.bill);
    let running = party.openingBalance || 0;
    const rows: Row[] = party.openingBalance ? [{ key: 'opening', date: '', type: 'Opening balance', ref: '', bill: 0, paid: 0, balance: running }] : [];
    raw.forEach((r) => { running = round2(running + r.bill - r.paid); rows.push({ ...r, balance: running }); });
    return rows;
  }, [party, vouchers, payments]);

  const balanceLabel = (n: number, type: string) =>
    n === 0 ? 'Settled' : `${formatINR(Math.abs(n))} ${n < 0 ? 'advance' : type === 'Customer' ? 'to receive' : 'to pay'}`;

  const exportDoc = (): ExportDoc => ({
    title: party ? `Statement: ${party.name}` : 'Party Balances',
    subtitle: filter === 'all' ? undefined : `${filter}s`,
    filename: party ? `statement-${party.name}` : 'party-balances',
    tables: [
      ...(party ? [{
        name: 'Statement',
        columns: [{ header: 'Date' }, { header: 'Type' }, { header: 'Reference' }, { header: party.type === 'Customer' ? 'Billed' : 'Bill', kind: 'money' as const }, { header: 'Paid', kind: 'money' as const }, { header: 'Balance', kind: 'money' as const }],
        rows: statement.map((r) => [r.date ? fmtDate(r.date) : '', r.type, r.ref, r.bill, r.paid, r.balance]),
      }] : []),
      {
        name: 'Party Balances',
        columns: [{ header: 'Party' }, { header: 'Type' }, { header: 'Opening', kind: 'money' }, { header: 'Billed', kind: 'money' }, { header: 'Paid', kind: 'money' }, { header: 'Balance', kind: 'money' }],
        rows: filteredBalances.map((p) => [p.name, p.type, p.opening, p.billed, p.paid, p.balance]),
      },
    ],
  });

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ExportButtons build={exportDoc} /></div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <p className="stat-label">To Receive (customers)</p>
          <p className="stat-value text-emerald-700">{formatINR(receivable)}</p>
        </div>
        <div className="stat">
          <p className="stat-label">To Pay (suppliers)</p>
          <p className="stat-value text-rose-700">{formatINR(payable)}</p>
        </div>
        <div className="stat">
          <p className="stat-label">Net Position</p>
          <p className="stat-value text-slate-900">{formatINR(receivable - payable)}</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Party Statement</h3>
            <p className="text-xs text-slate-500">Every bill and payment for one party, with running balance</p>
          </div>
          <select className={`${inputClass} !w-auto min-w-[14rem]`} value={partyId} onChange={(e) => setPartyId(e.target.value)} aria-label="Party">
            <option value="">Select a customer or supplier...</option>
            {parties.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
          </select>
        </div>
        {party && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Reference</th>
                  <th className="text-right">Bill</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {statement.length === 0 && <tr><td colSpan={6} className="empty-state">No bills or payments for {party.name} yet.</td></tr>}
                {statement.map((r) => (
                  <tr key={r.key}>
                    <td className="text-slate-500 whitespace-nowrap">{r.date ? fmtDay(r.date) : '—'}</td>
                    <td className="text-slate-800">{r.type}</td>
                    <td className="text-slate-500">{r.ref || '—'}</td>
                    <td className="text-right text-slate-700">{r.bill ? formatINR(r.bill) : '—'}</td>
                    <td className="text-right text-emerald-700">{r.paid ? formatINR(r.paid) : '—'}</td>
                    <td className="text-right font-medium text-slate-900 whitespace-nowrap">{formatINR(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
              {statement.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={5}>Closing balance</td>
                    <td className="text-right whitespace-nowrap">{balanceLabel(statement[statement.length - 1].balance, party.type)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Party Balances</h3>
            <p className="text-xs text-slate-500">Opening balance + bills − payments</p>
          </div>
          <div className="flex gap-1 bg-slate-100 p-0.5 rounded-md text-sm">
            {(['all', 'Customer', 'Supplier'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded font-medium transition ${filter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                {f === 'all' ? 'All' : f === 'Customer' ? 'Customers' : 'Suppliers'}
              </button>
            ))}
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Party</th>
                <th>Type</th>
                <th className="text-right">Opening</th>
                <th className="text-right">Billed</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {filteredBalances.length === 0 && <tr><td colSpan={6} className="empty-state">No parties yet.</td></tr>}
              {filteredBalances.map((p) => (
                <tr key={p.partyId} className="cursor-pointer" onClick={() => setPartyId(p.partyId)}>
                  <td className="text-slate-800">{p.name}</td>
                  <td><span className="pill pill-neutral">{p.type}</span></td>
                  <td className="text-right text-slate-600">{p.opening ? formatINR(p.opening) : '—'}</td>
                  <td className="text-right text-slate-600">{p.billed ? formatINR(p.billed) : '—'}</td>
                  <td className="text-right text-emerald-700">{p.paid ? formatINR(p.paid) : '—'}</td>
                  <td className="text-right font-semibold text-slate-900 whitespace-nowrap">{balanceLabel(p.balance, p.type)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
