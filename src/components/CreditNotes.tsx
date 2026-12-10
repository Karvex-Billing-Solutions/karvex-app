// Credit notes against sales invoices: the form to issue one, and the list with print and cancel.
// The database works out and checks every amount; the form only previews them.
import { useState } from 'react';
import { Ban, Printer, Search } from 'lucide-react';
import * as api from '@/lib/api';
import type { BillRow } from '@/lib/types';
import { formatINR, fmtShort, round2, todayISO } from '@/lib/format';
import { reasonError } from '@/lib/validation';
import { computeTotals } from '@/lib/voucher';
import { printCreditNote } from '@/lib/invoicePrint';
import { requestKey, useDebounced, usePage } from '@/lib/hooks';
import { useBusy } from '@/lib/useBusy';
import { useCreditableLines, useCreditNotes, useSave } from '@/lib/queries';
import { useBusiness } from '@/store/session';
import Modal from './Modal';
import Field, { inputClass } from './Field';
import Pager from './Pager';
import { LoadError } from './QueryState';
import { useToast } from './toast-context';
import { useConfirm } from './confirm-context';

const PAGE = 20;

interface Row { qty: number; price: number }

/** Render with key={bill.id}, so each invoice starts with an empty form and a new request key. */
export function CreditNoteModal({ bill, onClose }: { bill: BillRow | null; onClose: () => void }) {
  const { notify } = useToast();
  const [busy, run] = useBusy();
  const linesQ = useCreditableLines(bill?.id ?? null);
  const save = useSave('creditNote', (b, a: { input: api.CreditNoteInput; key: string }) => api.saveCreditNote(b, a.input, a.key));
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [restock, setRestock] = useState(true);
  const [date, setDate] = useState(todayISO);
  const [reason, setReason] = useState('');
  const [key] = useState(requestKey);

  const lines = linesQ.data ?? [];
  const chosen = lines
    .map((l) => ({ l, r: rows[l.lineNo] ?? { qty: 0, price: l.price } }))
    .filter(({ r }) => r.qty > 0);
  const totals = computeTotals(chosen.map(({ l, r }) => ({ qty: r.qty, price: r.price, discount: l.discount, gstRate: l.gstRate })), !!bill?.interState);
  const setRow = (lineNo: number, patch: Partial<Row>, price: number) =>
    setRows((prev) => ({ ...prev, [lineNo]: { ...(prev[lineNo] ?? { qty: 0, price }), ...patch } }));

  const submit = () => run(async () => {
    if (!bill) return;
    if (chosen.length === 0) { notify('Enter a quantity for at least one item', 'error'); return; }
    const reasonProblem = reasonError(reason, 'reason for the credit note');
    if (reasonProblem) { notify(reasonProblem, 'error'); return; }
    try {
      const r = await save.mutateAsync({
        key,
        input: { voucherId: bill.id, date, reason: reason.trim(), restock, lines: chosen.map(({ l, r }) => ({ invoiceLine: l.lineNo, qty: r.qty, price: r.price })) },
      });
      notify(`Credit note ${r.number} issued against ${bill.number}`);
      onClose();
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  return (
    <Modal
      open={!!bill}
      size="lg"
      title={bill ? `Credit note against ${bill.number}` : 'Credit note'}
      subtitle={bill ? `${bill.partyName} · invoice total ${formatINR(bill.total)}. The invoice itself stays as issued.` : ''}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-700">Credit total <span className="font-semibold text-slate-900">{formatINR(totals.total)}</span></p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn btn-secondary">Cancel</button>
            <button onClick={submit} disabled={busy || !linesQ.data} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Issue Credit Note'}</button>
          </div>
        </div>
      }
    >
      {linesQ.isError && <LoadError error={linesQ.error} onRetry={() => linesQ.refetch()} />}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Item</th><th className="text-right">Invoiced</th><th className="text-right">Already credited</th><th className="text-right">Quantity</th><th className="text-right">Rate (₹)</th></tr>
          </thead>
          <tbody>
            {linesQ.isPending && <tr><td colSpan={5} className="empty-state">Loading…</td></tr>}
            {lines.map((l) => {
              const r = rows[l.lineNo] ?? { qty: 0, price: l.price };
              return (
                <tr key={l.lineNo}>
                  <td className="text-slate-800">{l.name}<span className="block text-xs text-slate-500">{l.gstRate}% GST{l.discount ? ` · ${l.discount}% discount` : ''}</span></td>
                  <td className="text-right whitespace-nowrap">{l.qty} {l.unit} × {formatINR(l.price)}</td>
                  <td className="text-right whitespace-nowrap text-slate-600">
                    {l.creditedTaxable ? formatINR(l.creditedTaxable) : '—'}{l.returnedQty ? <span className="block text-xs">{l.returnedQty} {l.unit} returned</span> : null}
                  </td>
                  <td className="text-right"><input aria-label={`Quantity of ${l.name}`} type="number" min={0} max={l.qty} step="any" className={`${inputClass} !w-24 text-right`} value={r.qty || ''} onChange={(e) => setRow(l.lineNo, { qty: +e.target.value }, l.price)} /></td>
                  <td className="text-right"><input aria-label={`Rate of ${l.name}`} type="number" min={0} max={l.price} step="0.01" className={`${inputClass} !w-28 text-right`} value={r.price || ''} placeholder="0" onChange={(e) => setRow(l.lineNo, { price: +e.target.value }, l.price)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
        <Field required label="Date"><input type="date" className={inputClass} value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field required label="Reason" className="sm:col-span-2"><input className={inputClass} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged goods returned" /></Field>
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
        <span>Goods were returned: add the quantities back to stock. Untick for a price reduction without a return.</span>
      </label>
      <p className="mt-2 text-xs text-slate-500">
        Taxable {formatINR(totals.taxable)} · GST {formatINR(totals.gst)}{totals.roundOff ? ` · round off ${formatINR(round2(totals.roundOff))}` : ''}.
        Rate is per unit, at most the invoice rate; the invoice's discount and GST rate apply.
      </p>
    </Modal>
  );
}

export function CreditNotesCard() {
  const { company, canWrite, businessId } = useBusiness();
  const { notify } = useToast();
  const { ask } = useConfirm();
  const [busy, run] = useBusy();
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [page, setPage] = usePage(search);
  const q = useCreditNotes(search, page, PAGE);
  const cancel = useSave('creditNote', (b, a: { id: string; reason: string }) => api.cancelCreditNote(b, a.id, a.reason));

  const print = (id: string) => run(async () => {
    try {
      const cn = await api.getCreditNote(businessId, id);
      const party = await api.getParty(businessId, cn.bill.partyId);
      printCreditNote(cn.bill, company, party ?? undefined, cn);
    } catch (e) {
      notify(e instanceof api.ApiError ? e.message : 'Could not open the print window', 'error');
    }
  });

  const cancelNote = async (n: api.CreditNoteRow) => {
    const reason = await ask({
      title: `Cancel ${n.number}?`,
      message: `The credit note stays on record marked Cancelled and its number is not reused. ${n.restock ? 'Returned stock is taken out again and ' : ''}${n.invoiceNumber} is due in full again.`,
      confirmLabel: 'Cancel credit note',
      inputLabel: 'Reason for cancelling',
      required: true,
    });
    if (reason === null) return;
    await run(async () => {
      try {
        await cancel.mutateAsync({ id: n.id, reason });
        notify(`${n.number} cancelled`, 'info');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const rows = q.data?.rows ?? [];
  if (q.data && q.data.count === 0 && !search) return null;
  return (
    <div className="card overflow-hidden">
      <div className="card-header">
        <div>
          <h3 className="card-title">Credit Notes</h3>
          <p className="text-xs text-slate-500">Returns and price reductions against invoices{q.data ? ` · ${formatINR(q.data.total)} active` : ''}</p>
        </div>
        <div className="relative w-40 sm:w-56">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder="Search credit notes..." className={`${inputClass} pl-9`} />
        </div>
      </div>
      {q.isError && <div className="p-3"><LoadError error={q.error} onRetry={() => q.refetch()} /></div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Credit Note No.</th><th>Invoice</th><th>Customer</th><th>Date</th><th>Reason</th><th className="text-right">Total</th><th>Status</th><th className="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {q.isPending && <tr><td colSpan={8} className="empty-state">Loading…</td></tr>}
            {q.data && rows.length === 0 && <tr><td colSpan={8} className="empty-state">No credit notes match your search.</td></tr>}
            {rows.map((n) => {
              const active = n.recordStatus === 'Active';
              return (
                <tr key={n.id} className={active ? '' : 'opacity-60'}>
                  <td className={`text-slate-800 whitespace-nowrap ${active ? '' : 'line-through'}`}>{n.number}</td>
                  <td className="text-slate-600 whitespace-nowrap">{n.invoiceNumber}</td>
                  <td className="text-slate-600">{n.partyName}</td>
                  <td className="text-slate-500 whitespace-nowrap">{fmtShort(n.date)}</td>
                  <td className="text-slate-600">{n.reason}{n.restock ? '' : <span className="block text-xs text-slate-500">No goods returned</span>}</td>
                  <td className="text-right font-semibold text-slate-900">{formatINR(n.total)}</td>
                  <td><span className={`pill ${active ? 'pill-info' : 'pill-neutral'}`} title={n.cancelReason || undefined}>{active ? 'Active' : 'Cancelled'}</span></td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => print(n.id)} disabled={busy} title="Print" aria-label={`Print ${n.number}`} className="icon-btn"><Printer className="h-4 w-4" /></button>
                      {canWrite && active && (
                        <button onClick={() => cancelNote(n)} disabled={busy} title="Cancel credit note" aria-label={`Cancel ${n.number}`} className="icon-btn icon-btn-danger"><Ban className="h-4 w-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={page} size={PAGE} count={q.data?.count ?? 0} onPage={setPage} loading={q.isFetching} />
    </div>
  );
}
