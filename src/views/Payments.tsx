import { useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Search, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { PAY_MODES, type Payment, type PayMode } from '@/lib/types';
import { formatINR, fmtDay, todayISO } from '@/lib/format';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';
import { paymentError } from '@/lib/validation';
import { requestKey, useDebounced, usePage } from '@/lib/hooks';
import * as api from '@/lib/api';
import { useBalances, useOpenBills, useParty, usePartyOptions, usePayments, useSave } from '@/lib/queries';
import { useBusiness } from '@/store/session';

interface PaymentsProps {
  kind: 'In' | 'Out';
}

const PAGE = 50;

export default function Payments({ kind }: PaymentsProps) {
  const { canWrite, businessId } = useBusiness();
  const { notify } = useToast();
  const { ask } = useConfirm();
  const [busy, run] = useBusy();

  const isIn = kind === 'In';
  const partyType = isIn ? 'Customer' : 'Supplier';
  const label = isIn ? 'Payment In' : 'Payment Out';
  const partiesQ = usePartyOptions();
  const eligible = (partiesQ.data ?? []).filter((p) => p.type === partyType);

  const blank = { partyId: '', date: todayISO(), amount: 0, mode: 'Cash' as PayMode, reference: '', note: '', voucherId: '' };
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [form, setForm] = useState(blank);
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [page, setPage] = usePage(`${kind}|${search}`);
  const key = useRef(requestKey());

  const list = usePayments(kind, search, page, PAGE);
  const balances = useBalances();
  const selected = useParty(open ? form.partyId : '');
  const openBillsQ = useOpenBills(open ? form.partyId : '', editing?.voucherId);
  const openBills = openBillsQ.data ?? [];

  const savePayment = useSave('payment', (b, a: { id?: string; key: string; input: Parameters<typeof api.savePayment>[2] }) => api.savePayment(b, a.id, a.input, a.key));
  const cancelPayment = useSave('payment', (b, a: { id: string; reason: string }) => api.cancelPayment(b, a.id, a.reason));

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const thisMonth = list.data?.thisMonth ?? 0;
  const outstanding = isIn ? balances.data?.receivable ?? 0 : balances.data?.payable ?? 0;

  const exportDoc = async (): Promise<ExportDoc> => {
    const all: Payment[] = [];
    for (let offset = 0; ; offset += 500) {
      const p = await api.listPayments(businessId, kind, search, 500, offset);
      all.push(...p.rows);
      if (p.rows.length < 500 || all.length >= 20000) break;
    }
    return {
      title: label,
      subtitle: search ? `Filtered by "${search}"` : undefined,
      filename: isIn ? 'payment-in' : 'payment-out',
      tables: [{
        name: label,
        columns: [{ header: 'Date' }, { header: partyType }, { header: 'Bill' }, { header: 'Mode' }, { header: 'Reference' }, { header: 'Note' }, { header: 'Amount', kind: 'money' }],
        rows: all.map((p) => [fmtDate(p.date), p.partyName, p.billNumber || 'On account', p.mode, p.reference, p.note, p.amount]),
        footer: ['Total', '', '', '', '', '', total],
      }],
    };
  };

  const selectedBalance = form.partyId ? selected.data?.balance : undefined;

  const openAdd = () => { setEditing(null); setForm({ ...blank, date: todayISO() }); key.current = requestKey(); setOpen(true); };
  const openEdit = (p: Payment) => {
    setEditing(p);
    setForm({ partyId: p.partyId, date: p.date, amount: p.amount, mode: p.mode, reference: p.reference, note: p.note, voucherId: p.voucherId });
    key.current = requestKey();
    setOpen(true);
  };

  const save = () => run(async () => {
    const problem = paymentError(form, partyType);
    if (problem) { notify(problem, 'error'); return; }
    try {
      await savePayment.mutateAsync({ id: editing?.id, key: key.current, input: { kind, ...form } });
      notify(`${label} ${editing ? 'updated' : 'saved'}`);
      setOpen(false);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const remove = async (p: Payment) => {
    const reason = await ask({
      title: `Delete ${label.toLowerCase()}?`,
      message: `${formatINR(p.amount)} ${isIn ? 'from' : 'to'} ${p.partyName} will be removed from the list and their balance will go back up. A record is kept for your accountant.`,
      confirmLabel: 'Delete',
      inputLabel: 'Reason for deleting',
      placeholder: 'e.g. Entered twice',
      required: true,
    });
    if (reason === null) return;
    await run(async () => {
      try {
        await cancelPayment.mutateAsync({ id: p.id, reason });
        notify(`${label} deleted`, 'info');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const accent = isIn ? 'text-emerald-700' : 'text-rose-700';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="stat-label">Total {isIn ? 'Received' : 'Paid'}</p>
              <p className={`stat-value ${accent}`}>{formatINR(total)}</p>
            </div>
            <span className="text-slate-500">{isIn ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span>
          </div>
        </div>
        <div className="stat">
          <p className="stat-label">This month</p>
          <p className="stat-value text-slate-900">{formatINR(thisMonth)}</p>
        </div>
        <div className="stat">
          <p className="stat-label">{isIn ? 'Still to receive' : 'Still to pay'}</p>
          <p className="stat-value text-amber-700">{formatINR(outstanding)}</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">{label}</h3>
            <p className="text-xs text-slate-500">{isIn ? 'Money received from customers' : 'Money paid to suppliers'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-40 sm:w-56">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder="Search payments..." className={`${inputClass} pl-9`} />
            </div>
            <ExportButtons build={exportDoc} />
            {canWrite && (
              <button onClick={openAdd} className="btn btn-primary">
                <Plus className="h-4 w-4" /> New {label}
              </button>
            )}
          </div>
        </div>
        {list.isError && <div className="p-3"><LoadError error={list.error} onRetry={() => list.refetch()} /></div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>{partyType}</th>
                <th>Bill</th>
                <th>Mode</th>
                <th>Reference</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.isPending && <tr><td colSpan={7} className="empty-state">Loading…</td></tr>}
              {list.isSuccess && rows.length === 0 && (
                <tr><td colSpan={7} className="empty-state">
                  {search ? 'No payments match your search.' : `No ${label.toLowerCase()} entries yet.${canWrite ? ` Click "New ${label}" to add one.` : ''}`}
                </td></tr>
              )}
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="text-slate-500 whitespace-nowrap">{fmtDay(p.date)}</td>
                  <td className="text-slate-800">{p.partyName}</td>
                  <td className="text-slate-600 whitespace-nowrap">{p.billNumber || <span className="text-slate-400">On account</span>}</td>
                  <td className="text-slate-600">{p.mode}</td>
                  <td className="text-slate-600">{p.reference || p.note || '—'}</td>
                  <td className={`text-right font-semibold ${accent}`}>{formatINR(p.amount)}</td>
                  <td>
                    {canWrite && (
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openEdit(p)} title="Edit" aria-label="Edit payment" className="icon-btn"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => remove(p)} disabled={busy} title="Delete" aria-label="Delete payment" className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} size={PAGE} count={list.data?.count ?? 0} onPage={setPage} loading={list.isFetching} />
      </div>

      <Modal
        open={open}
        title={editing ? `Edit ${label}` : `New ${label}`}
        subtitle={isIn ? 'Record money received from a customer.' : 'Record money paid to a supplier.'}
        onClose={() => setOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="btn btn-secondary">Cancel</button>
            <button onClick={save} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : `${editing ? 'Update' : 'Save'} ${label}`}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field required label={partyType} className="sm:col-span-2">
            <select className={inputClass} value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value, voucherId: '' })}>
              <option value="">{partiesQ.isPending ? 'Loading…' : `Select ${partyType.toLowerCase()}...`}</option>
              {eligible.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {selectedBalance !== undefined && (
              <p className="text-xs text-slate-500 mt-1">
                {selectedBalance >= 0 ? (isIn ? 'Currently owes you' : 'You currently owe') : 'Advance paid'}: <span className="font-medium text-slate-700">{formatINR(Math.abs(selectedBalance))}</span>
              </p>
            )}
          </Field>
          <Field label="Against Bill" className="sm:col-span-2">
            <select
              className={inputClass}
              value={form.voucherId}
              disabled={!form.partyId}
              onChange={(e) => {
                const id = e.target.value;
                const due = openBills.find((b) => b.id === id)?.balance;
                setForm({ ...form, voucherId: id, amount: id && !form.amount && due ? due : form.amount });
              }}
            >
              <option value="">On account (not linked to a bill)</option>
              {openBills.map((v) => (
                <option key={v.id} value={v.id}>{v.number} · {fmtDay(v.date)} · {formatINR(Math.max(v.balance, 0))} due</option>
              ))}
            </select>
          </Field>
          <Field required label="Date"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field required label="Amount"><input type="number" min={0} step="0.01" className={inputClass} value={form.amount || ''} placeholder="0" onChange={(e) => setForm({ ...form, amount: +e.target.value })} /></Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as PayMode })}>
              {PAY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Reference (UPI / cheque no.)"><input className={inputClass} maxLength={100} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          <Field label="Note" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
