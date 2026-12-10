import { useState } from 'react';
import { Plus, Pencil, Trash2, Search, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useStore, type Payment, type PayMode } from '@/store/StoreContext';
import { formatINR, fmtDay, todayISO, round2 } from '@/lib/format';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';

const MODES: PayMode[] = ['Cash', 'UPI', 'Bank', 'Cheque'];

interface PaymentsProps {
  kind: 'In' | 'Out';
}

export default function Payments({ kind }: PaymentsProps) {
  const { parties, payments, vouchers, bills, partyBalances, savePayment, deletePayment } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();

  const isIn = kind === 'In';
  const partyType = isIn ? 'Customer' : 'Supplier';
  const eligible = parties.filter((p) => p.type === partyType).sort((a, b) => a.name.localeCompare(b.name));
  const label = isIn ? 'Payment In' : 'Payment Out';

  const blank = { partyId: '', date: todayISO(), amount: 0, mode: 'Cash' as PayMode, reference: '', note: '', voucherId: '' };
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Payment | null>(null);
  const [form, setForm] = useState(blank);
  const [query, setQuery] = useState('');

  const numberOf = (voucherId: string) => vouchers.find((v) => v.id === voucherId)?.number ?? '';

  const mine = payments
    .filter((p) => p.kind === kind)
    .filter((p) => `${p.partyName} ${p.reference} ${p.note} ${numberOf(p.voucherId)}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  const total = round2(mine.reduce((s, p) => s + p.amount, 0));

  const exportDoc = (): ExportDoc => ({
    title: label,
    subtitle: query ? `Filtered by "${query}"` : undefined,
    filename: isIn ? 'payment-in' : 'payment-out',
    tables: [{
      name: label,
      columns: [{ header: 'Date' }, { header: partyType }, { header: 'Bill' }, { header: 'Mode' }, { header: 'Reference' }, { header: 'Note' }, { header: 'Amount', kind: 'money' }],
      rows: mine.map((p) => [fmtDate(p.date), p.partyName, numberOf(p.voucherId) || 'On account', p.mode, p.reference, p.note, p.amount]),
      footer: ['Total', '', '', '', '', '', total],
    }],
  });

  const monthPrefix = todayISO().slice(0, 7);
  const thisMonth = round2(mine.filter((p) => p.date.startsWith(monthPrefix)).reduce((s, p) => s + p.amount, 0));
  const outstanding = round2(partyBalances.filter((b) => b.type === partyType).reduce((s, b) => s + Math.max(b.balance, 0), 0));

  const selectedBalance = partyBalances.find((b) => b.partyId === form.partyId)?.balance;
  // Bills of the selected party that still have something due (plus the one this payment already settles).
  const openBills = vouchers
    .filter((v) => v.partyId === form.partyId && v.kind === (isIn ? 'Sale' : 'Purchase'))
    .filter((v) => (bills[v.id]?.balance ?? 0) > 0 || v.id === editing?.voucherId)
    .sort((a, b) => a.date.localeCompare(b.date));

  const openAdd = () => { setEditing(null); setForm({ ...blank, date: todayISO() }); setOpen(true); };
  const openEdit = (p: Payment) => {
    setEditing(p);
    setForm({ partyId: p.partyId, date: p.date, amount: p.amount, mode: p.mode, reference: p.reference, note: p.note, voucherId: p.voucherId });
    setOpen(true);
  };

  const save = () => run(async () => {
    const res = await savePayment({ kind, ...form }, editing?.id);
    if (!res.ok) { notify(res.error, 'error'); return; }
    notify(`${label} ${editing ? 'updated' : 'saved'}`);
    setOpen(false);
  });

  const remove = async (p: Payment) => {
    const ok = await confirm({
      title: `Delete ${label.toLowerCase()}?`,
      message: `${formatINR(p.amount)} ${isIn ? 'from' : 'to'} ${p.partyName} will be removed and their balance will go back up.`,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    const res = await run(() => deletePayment(p.id));
    if (!res) return;
    if (res.ok) notify(`${label} deleted`, 'info'); else notify(res.error, 'error');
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
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search payments..." className={`${inputClass} pl-9`} />
            </div>
            <ExportButtons build={exportDoc} />
            <button onClick={openAdd} className="btn btn-primary">
              <Plus className="h-4 w-4" /> New {label}
            </button>
          </div>
        </div>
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
              {mine.length === 0 && (
                <tr><td colSpan={7} className="empty-state">No {label.toLowerCase()} entries yet. Click "New {label}" to add one.</td></tr>
              )}
              {mine.map((p) => (
                <tr key={p.id}>
                  <td className="text-slate-500 whitespace-nowrap">{fmtDay(p.date)}</td>
                  <td className="text-slate-800">{p.partyName}</td>
                  <td className="text-slate-600 whitespace-nowrap">{numberOf(p.voucherId) || <span className="text-slate-400">On account</span>}</td>
                  <td className="text-slate-600">{p.mode}</td>
                  <td className="text-slate-600">{p.reference || p.note || '—'}</td>
                  <td className={`text-right font-semibold ${accent}`}>{formatINR(p.amount)}</td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEdit(p)} title="Edit" aria-label="Edit payment" className="icon-btn"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => remove(p)} title="Delete" aria-label="Delete payment" className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
          <Field label={partyType} className="sm:col-span-2">
            <select className={inputClass} value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value, voucherId: '' })}>
              <option value="">Select {partyType.toLowerCase()}...</option>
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
                const due = bills[id]?.balance;
                setForm({ ...form, voucherId: id, amount: id && !form.amount && due ? due : form.amount });
              }}
            >
              <option value="">On account (not linked to a bill)</option>
              {openBills.map((v) => (
                <option key={v.id} value={v.id}>{v.number} · {fmtDay(v.date)} · {formatINR(Math.max(bills[v.id]?.balance ?? 0, 0))} due</option>
              ))}
            </select>
          </Field>
          <Field label="Date"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Amount"><input type="number" min={0} step="0.01" className={inputClass} value={form.amount || ''} placeholder="0" onChange={(e) => setForm({ ...form, amount: +e.target.value })} /></Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as PayMode })}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Reference (UPI / cheque no.)"><input className={inputClass} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          <Field label="Note" className="sm:col-span-2"><input className={inputClass} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
