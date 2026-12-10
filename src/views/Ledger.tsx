import { usePage } from '@/lib/hooks';
import { useState } from 'react';
import { formatINR, fmtDay, round2 } from '@/lib/format';
import ExportButtons from '@/components/ExportButtons';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import { inputClass } from '@/components/Field';
import { fmtDate, type ExportDoc } from '@/lib/exporter';
import * as api from '@/lib/api';
import { useBalances, useParties, usePartyOptions, useStatement } from '@/lib/queries';
import { useBusiness } from '@/store/session';

const PAGE = 50;
const STATEMENT_PAGE = 100;

/** Bills net of credit notes, for the balances table (opening + billed − paid = balance). */
const netBilled = (p: { billed: number; credited?: number }) => round2(p.billed - (p.credited ?? 0));

export default function Ledger() {
  const { businessId } = useBusiness();
  const [filter, setFilter] = useState<'all' | 'Customer' | 'Supplier'>('all');
  const [partyId, setPartyId] = useState('');
  const [page, setPage] = usePage(filter);

  const type = filter === 'all' ? undefined : filter;
  const balancesQ = useParties({ type, sort: 'balance', page, size: PAGE });
  const filteredBalances = balancesQ.data?.rows ?? [];
  const totals = useBalances();
  const receivable = totals.data?.receivable ?? 0;
  const payable = totals.data?.payable ?? 0;
  const options = usePartyOptions();
  const parties = options.data ?? [];

  const party = parties.find((p) => p.id === partyId);
  const [stmtPage, setStmtPage] = usePage(partyId);
  const statementQ = useStatement(partyId, stmtPage, STATEMENT_PAGE);
  const sd = statementQ.data;
  // Page 1 starts from the opening balance; later pages from the balance brought forward.
  const firstRow = !sd ? [] : stmtPage === 0
    ? (sd.opening ? [{ key: 'opening', date: '', type: 'Opening balance', ref: '', bill: 0, paid: 0, balance: sd.opening }] : [])
    : [{ key: 'forward', date: '', type: 'Brought forward', ref: '', bill: 0, paid: 0, balance: sd.pageOpening }];
  const statement = [...firstRow, ...(sd?.rows ?? [])];

  const balanceLabel = (n: number, type: string) =>
    n === 0 ? 'Settled' : `${formatINR(Math.abs(n))} ${n < 0 ? 'advance' : type === 'Customer' ? 'to receive' : 'to pay'}`;

  const exportDoc = async (): Promise<ExportDoc> => {
    const all = await api.listAllParties(businessId, { type, sort: 'balance' });
    // The export always has the whole statement, not just the page on screen.
    const full = party ? await api.partyStatementAll(businessId, party.id) : null;
    const fullRows = full ? [
      ...(full.opening ? [{ date: '', type: 'Opening balance', ref: '', bill: 0, paid: 0, balance: full.opening }] : []),
      ...full.rows,
    ] : [];
    return {
    title: party ? `Statement: ${party.name}` : 'Party Balances',
    subtitle: filter === 'all' ? undefined : `${filter}s`,
    filename: party ? `statement-${party.name}` : 'party-balances',
    tables: [
      ...(party ? [{
        name: 'Statement',
        columns: [{ header: 'Date' }, { header: 'Type' }, { header: 'Reference' }, { header: party.type === 'Customer' ? 'Billed' : 'Bill', kind: 'money' as const }, { header: 'Paid', kind: 'money' as const }, { header: 'Balance', kind: 'money' as const }],
        rows: fullRows.map((r) => [r.date ? fmtDate(r.date) : '', r.type, r.ref, r.bill, r.paid, r.balance]),
      }] : []),
      {
        name: 'Party Balances',
        columns: [{ header: 'Party' }, { header: 'Type' }, { header: 'Opening', kind: 'money' }, { header: 'Billed', kind: 'money' }, { header: 'Paid', kind: 'money' }, { header: 'Balance', kind: 'money' }],
        rows: all.map((p) => [p.name, p.type, p.openingBalance, netBilled(p), p.paid, p.balance]),
      },
    ],
    };
  };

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
          <p className="stat-value text-slate-900">{formatINR(round2(receivable - payable))}</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Party Statement</h3>
            <p className="text-xs text-slate-500">Every bill, credit note and payment for one party, with running balance</p>
          </div>
          <select className={`${inputClass} !w-auto min-w-[14rem]`} value={partyId} onChange={(e) => setPartyId(e.target.value)} aria-label="Party">
            <option value="">Select a customer or supplier...</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.type})</option>)}
          </select>
        </div>
        {party && statementQ.isError && <div className="p-3"><LoadError error={statementQ.error} onRetry={() => statementQ.refetch()} /></div>}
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
                {statementQ.isPending && <tr><td colSpan={6} className="empty-state">Loading…</td></tr>}
                {statementQ.isSuccess && statement.length === 0 && <tr><td colSpan={6} className="empty-state">No bills or payments for {party.name} yet.</td></tr>}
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
                    <td className="text-right whitespace-nowrap">{balanceLabel(sd?.closing ?? statement[statement.length - 1].balance, party.type)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        {party && (sd?.count ?? 0) > STATEMENT_PAGE && (
          <Pager page={stmtPage} size={STATEMENT_PAGE} count={sd?.count ?? 0} onPage={setStmtPage} loading={statementQ.isFetching} />
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Party Balances</h3>
            <p className="text-xs text-slate-500">Opening balance + bills (less credit notes) − payments</p>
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
        {balancesQ.isError && <div className="p-3"><LoadError error={balancesQ.error} onRetry={() => balancesQ.refetch()} /></div>}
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
              {balancesQ.isPending && <tr><td colSpan={6} className="empty-state">Loading…</td></tr>}
              {balancesQ.isSuccess && filteredBalances.length === 0 && <tr><td colSpan={6} className="empty-state">No parties yet.</td></tr>}
              {filteredBalances.map((p) => (
                <tr key={p.id} className="cursor-pointer" onClick={() => setPartyId(p.id)}>
                  <td className="text-slate-800">{p.name}</td>
                  <td><span className="pill pill-neutral">{p.type}</span></td>
                  <td className="text-right text-slate-600">{p.openingBalance ? formatINR(p.openingBalance) : '—'}</td>
                  <td className="text-right text-slate-600">{netBilled(p) ? formatINR(netBilled(p)) : '—'}</td>
                  <td className="text-right text-emerald-700">{p.paid ? formatINR(p.paid) : '—'}</td>
                  <td className="text-right font-semibold text-slate-900 whitespace-nowrap">{balanceLabel(p.balance, p.type)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} size={PAGE} count={balancesQ.data?.count ?? 0} onPage={setPage} loading={balancesQ.isFetching} />
      </div>
    </div>
  );
}
