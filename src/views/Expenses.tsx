import { useState } from 'react';
import { useStore, type Expense } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';

const CATEGORIES = ['Rent', 'Salaries', 'Utilities', 'Transport', 'Marketing', 'Maintenance', 'Misc'];
const MODES: Expense['mode'][] = ['Cash', 'UPI', 'Bank', 'Cheque'];

const empty = { date: new Date().toISOString().slice(0, 10), category: 'Misc', description: '', amount: 0, mode: 'Cash' as Expense['mode'] };

export default function Expenses() {
  const { expenses, addExpense, updateExpense, deleteExpense } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(empty);
  const [filter, setFilter] = useState('All');

  const openAdd = () => { setEditId(null); setForm(empty); setOpen(true); };
  const openEdit = (e: Expense) => { setEditId(e.id); setForm({ date: e.date, category: e.category, description: e.description, amount: e.amount, mode: e.mode }); setOpen(true); };

  const save = () => {
    if (!form.description.trim()) { notify('Description is required', 'error'); return; }
    if (form.amount <= 0) { notify('Amount must be greater than zero', 'error'); return; }
    if (editId) { updateExpense(editId, form); notify('Expense updated'); }
    else { addExpense(form); notify('Expense added'); }
    setOpen(false);
  };

  const remove = async (e: Expense) => {
    const ok = await confirm({ title: 'Delete expense?', message: `"${e.description}" (${formatINR(e.amount)}) will be removed.`, confirmLabel: 'Delete' });
    if (ok) { deleteExpense(e.id); notify('Expense deleted', 'info'); }
  };

  const filtered = filter === 'All' ? expenses : expenses.filter((e) => e.category === filter);
  const total = filtered.reduce((s, e) => s + e.amount, 0);
  const byCategory = CATEGORIES.map((c) => ({ c, total: expenses.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0) })).filter((x) => x.total > 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Total Expenses</p>
          <p className="text-2xl font-semibold text-rose-600 mt-1">{formatINR(expenses.reduce((s, e) => s + e.amount, 0))}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Categories Used</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">{byCategory.length}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Top Category</p>
          <p className="text-lg font-semibold text-slate-900 mt-1">{byCategory.sort((a, b) => b.total - a.total)[0]?.c ?? '—'}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Expenses</h3>
            <p className="text-xs text-slate-500">Add, edit and delete categorized expenses</p>
          </div>
          <div className="flex items-center gap-2">
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className={`${inputClass} w-40`}>
              <option value="All">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <button onClick={openAdd} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition whitespace-nowrap">
              <Plus className="h-4 w-4" /> Add Expense
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="px-5 py-3 font-medium">Description</th>
                <th className="px-5 py-3 font-medium">Mode</th>
                <th className="px-5 py-3 font-medium text-right">Amount</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50 transition">
                  <td className="px-5 py-3 text-slate-500">{new Date(e.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</td>
                  <td className="px-5 py-3"><span className="text-xs font-medium px-2 py-1 rounded-full bg-slate-100 text-slate-700">{e.category}</span></td>
                  <td className="px-5 py-3 text-slate-600">{e.description}</td>
                  <td className="px-5 py-3 text-slate-500">{e.mode}</td>
                  <td className="px-5 py-3 text-right font-semibold text-rose-600">{formatINR(e.amount)}</td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEdit(e)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => remove(e)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 font-semibold text-slate-800">
                <td className="px-5 py-3" colSpan={4}>Total</td>
                <td className="px-5 py-3 text-right text-rose-700">{formatINR(total)}</td>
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
            <button onClick={() => setOpen(false)} className="px-4 py-2 text-sm rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
            <button onClick={save} className="px-4 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium">Save</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Date"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Category">
            <select className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Description" className="sm:col-span-2"><input className={inputClass} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Amount (₹)"><input type="number" className={inputClass} value={form.amount} onChange={(e) => setForm({ ...form, amount: +e.target.value })} /></Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Expense['mode'] })}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
