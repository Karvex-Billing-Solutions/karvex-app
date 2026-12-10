import { useRef, useState } from 'react';
import { PAY_MODES, type Expense, type PayMode } from '@/lib/types';
import { formatINR, fmtShort, todayISO } from '@/lib/format';
import { Plus, Pencil, Ban } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import * as api from '@/lib/api';
import { useExpenses, useSave } from '@/lib/queries';
import { requestKey, usePage } from '@/lib/hooks';
import { useBusiness } from '@/store/session';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';
import { expenseError } from '@/lib/validation';

const CATEGORIES = ['Rent', 'Salaries', 'Utilities', 'Transport', 'Marketing', 'Maintenance', 'Misc'];
const PAGE = 50;

const blank = () => ({ date: todayISO(), category: 'Misc', description: '', amount: 0, mode: 'Cash' as PayMode });

export default function Expenses() {
  const { canWrite, businessId } = useBusiness();
  const { notify } = useToast();
  const { ask } = useConfirm();
  const [busy, run] = useBusy();
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(blank);
  const [filter, setFilter] = useState('All');
  const [page, setPage] = usePage(filter);
  const key = useRef(requestKey());
  const list = useExpenses({ category: filter, page, size: PAGE });
  const saveExpense = useSave('expense', (b, a: { id?: string; key: string; form: typeof form }) => api.saveExpense(b, a.id, a.form, a.key));
  const cancelExpense = useSave('expense', (b, a: { id: string; reason: string }) => api.cancelExpense(b, a.id, a.reason));

  const openAdd = () => { setEditId(null); setForm(blank()); key.current = requestKey(); setOpen(true); };
  const openEdit = (e: Expense) => { setEditId(e.id); setForm({ date: e.date, category: e.category, description: e.description, amount: e.amount, mode: e.mode }); key.current = requestKey(); setOpen(true); };

  const save = () => run(async () => {
    const problem = expenseError(form);
    if (problem) { notify(problem, 'error'); return; }
    try {
      await saveExpense.mutateAsync({ id: editId ?? undefined, key: key.current, form });
      notify(editId ? 'Expense updated' : 'Expense added');
      setOpen(false);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const remove = async (e: Expense) => {
    const reason = await ask({
      title: 'Cancel expense?',
      message: `"${e.description}" (${formatINR(e.amount)}) will be marked cancelled and left out of totals. It stays in the audit trail.`,
      confirmLabel: 'Cancel expense', inputLabel: 'Reason for cancelling', placeholder: 'e.g. Entered twice', required: true,
    });
    if (reason === null) return;
    await run(async () => {
      try {
        await cancelExpense.mutateAsync({ id: e.id, reason });
        notify('Expense cancelled', 'info');
      } catch (err) {
        notify(api.friendlyError(err).message, 'error');
      }
    });
  };

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const byCategory = (list.data?.byCategory ?? []).filter((x) => x.total > 0).map((x) => ({ c: x.category, total: x.total }));
  const categories = [...new Set([...CATEGORIES, ...byCategory.map((x) => x.c), ...(filter !== 'All' ? [filter] : [])])];

  const exportDoc = async (): Promise<ExportDoc> => {
    const all = await api.listAllExpenses(businessId, { category: filter });
    return {
      title: 'Expenses',
      subtitle: filter === 'All' ? undefined : `Category: ${filter}`,
      filename: 'expenses',
      tables: [{
        name: 'Expenses',
        columns: [{ header: 'Date' }, { header: 'Category' }, { header: 'Description' }, { header: 'Mode' }, { header: 'Amount', kind: 'money' }],
        rows: all.map((e) => [fmtDate(e.date), e.category, e.description, e.mode, e.amount]),
        footer: ['Total', '', '', '', total],
      }],
    };
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <p className="stat-label">Total Expenses</p>
          <p className="stat-value text-rose-700">{formatINR(list.data?.allTotal ?? 0)}</p>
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
            {canWrite && (
              <button onClick={openAdd} className="btn btn-primary">
                <Plus className="h-4 w-4" /> Add Expense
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
                <th>Category</th>
                <th>Description</th>
                <th>Mode</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.isPending && <tr><td colSpan={6} className="empty-state">Loading…</td></tr>}
              {list.isSuccess && rows.length === 0 && (
                <tr><td colSpan={6} className="empty-state">{filter !== 'All' ? 'No expenses in this category.' : `No expenses yet.${canWrite ? ' Click "Add Expense" to record one.' : ''}`}</td></tr>
              )}
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="text-slate-500 whitespace-nowrap">{fmtShort(e.date)}</td>
                  <td><span className="pill pill-neutral">{e.category}</span></td>
                  <td className="text-slate-600">{e.description}</td>
                  <td className="text-slate-500">{e.mode}</td>
                  <td className="text-right font-semibold text-rose-700">{formatINR(e.amount)}</td>
                  <td>
                    {canWrite && (
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openEdit(e)} aria-label="Edit expense" className="icon-btn"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => remove(e)} disabled={busy} aria-label="Cancel expense" title="Cancel" className="icon-btn icon-btn-danger"><Ban className="h-4 w-4" /></button>
                      </div>
                    )}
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
        <Pager page={page} size={PAGE} count={list.data?.count ?? 0} onPage={setPage} loading={list.isFetching} />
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
          <Field required label="Date"><input type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field required label="Category">
            <select className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field required label="Description" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field required label="Amount (₹)"><input type="number" min={0} step="0.01" className={inputClass} value={form.amount || ''} placeholder="0" onChange={(e) => setForm({ ...form, amount: +e.target.value })} /></Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as PayMode })}>
              {PAY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}
