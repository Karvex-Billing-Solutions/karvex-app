import { useState } from 'react';
import { useStore, type Expense, type PayMode } from '@/store/StoreContext';
import { formatINR, fmtShort, todayISO, round2 } from '@/lib/format';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';

const CATEGORIES = ['Rent', 'Salaries', 'Utilities', 'Transport', 'Marketing', 'Maintenance', 'Misc'];
const MODES: PayMode[] = ['Cash', 'UPI', 'Bank', 'Cheque'];

const blank = () => ({ date: todayISO(), category: 'Misc', description: '', amount: 0, mode: 'Cash' as PayMode });

export default function Expenses() {
  const { expenses, saveExpense, deleteExpense } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(blank);
  const [filter, setFilter] = useState('All');

  const openAdd = () => { setEditId(null); setForm(blank()); setOpen(true); };
  const openEdit = (e: Expense) => { setEditId(e.id); setForm({ date: e.date, category: e.category, description: e.description, amount: e.amount, mode: e.mode }); setOpen(true); };

  const save = () => run(async () => {
    const res = await saveExpense(form, editId ?? undefined);
    if (!res.ok) { notify(res.error, 'error'); return; }
    notify(editId ? 'Expense updated' : 'Expense added');
    setOpen(false);
  });

  const remove = async (e: Expense) => {
    const ok = await confirm({ title: 'Delete expense?', message: `"${e.description}" (${formatINR(e.amount)}) will be removed.`, confirmLabel: 'Delete' });
    if (!ok) return;
    const res = await run(() => deleteExpense(e.id));
    if (!res) return;
    if (res.ok) notify('Expense deleted', 'info'); else notify(res.error, 'error');
  };

  const categories = [...new Set([...CATEGORIES, ...expenses.map((e) => e.category)])];
  const filtered = (filter === 'All' ? expenses : expenses.filter((e) => e.category === filter)).slice().sort((a, b) => b.date.localeCompare(a.date));
  const total = round2(filtered.reduce((s, e) => s + e.amount, 0));
  const byCategory = categories
    .map((c) => ({ c, total: expenses.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0) }))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total);

  const exportDoc = (): ExportDoc => ({
    title: 'Expenses',
    subtitle: filter === 'All' ? undefined : `Category: ${filter}`,
    filename: 'expenses',
    tables: [{
      name: 'Expenses',
      columns: [{ header: 'Date' }, { header: 'Category' }, { header: 'Description' }, { header: 'Mode' }, { header: 'Amount', kind: 'money' }],
      rows: filtered.map((e) => [fmtDate(e.date), e.category, e.description, e.mode, e.amount]),
      footer: ['Total', '', '', '', total],
    }],
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <p className="stat-label">Total Expenses</p>
          <p className="stat-value text-rose-700">{formatINR(expenses.reduce((s, e) => s + e.amount, 0))}</p>
        </div>
        <div className="stat">
          <p className="stat-label">Categories Used</p>
          <p className="stat-value text-slate-900">{byCategory.length}</p>
        </div>
        <div className="stat">
          <p className="stat-label">Top Category</p>
          <p className="text-lg font-semibold text-slate-900 mt-1">{byCategory[0] ? `${byCategory[0].c} · ${formatINR(byCategory[0].total)}` : '—'}</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Expenses</h3>
            <p className="text-xs text-slate-500">Rent, salaries, transport and other running costs</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputClass} w-40`} aria-label="Category">
              <option value="All">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <ExportButtons build={exportDoc} />
            <button onClick={openAdd} className="btn btn-primary">
              <Plus className="h-4 w-4" /> Add Expense
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Description</th>
                <th>Mode</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={6} className="empty-state">No expenses yet. Click "Add Expense" to record one.</td></tr>
              )}
              {filtered.map((e) => (
                <tr key={e.id}>
                  <td className="text-slate-500 whitespace-nowrap">{fmtShort(e.date)}</td>
                  <td><span className="pill pill-neutral">{e.category}</span></td>
                  <td className="text-slate-600">{e.description}</td>
                  <td className="text-slate-500">{e.mode}</td>
                  <td className="text-right font-semibold text-rose-700">{formatINR(e.amount)}</td>
                  <td>
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEdit(e)} aria-label="Edit expense" className="icon-btn"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => remove(e)} aria-label="Delete expense" className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total</td>
                <td className="text-right text-rose-700">{formatINR(total)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        title={editId ? 'Edit Expense' : 'Add Expense'}
        onClose={() => setOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="btn btn-secondary">Cancel</button>
            <button onClick={save} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Date"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Category">
            <select className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2"><input className={inputClass} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Amount (₹)"><input type="number" min={0} step="0.01" className={inputClass} value={form.amount || ''} placeholder="0" onChange={(e) => setForm({ ...form, amount: +e.target.value })} /></Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as PayMode })}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
