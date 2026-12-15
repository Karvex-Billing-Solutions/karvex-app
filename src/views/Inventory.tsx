import { useRef, useState } from 'react';
import type { Item, ItemForm } from '@/lib/types';
import { formatINR, round2 } from '@/lib/format';
import { GST_RATES } from '@/lib/gst';
import { IS_SHOP } from '@/lib/config';
import { itemError, stockAdjustmentError } from '@/lib/validation';
import { Plus, Pencil, Trash2, Package, AlertTriangle, IndianRupee, Search, ArrowUpDown } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ExportButtons from '@/components/ExportButtons';
import { type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';
import { requestKey, useDebounced, usePage } from '@/lib/hooks';
import * as api from '@/lib/api';
import { useItems, useSave, useStockMovements } from '@/lib/queries';
import { useBusiness } from '@/store/session';

// KARVEX Shop items carry no GST.
const emptyForm: ItemForm = { name: '', sku: '', hsn: '', unit: IS_SHOP ? 'Nos' : 'Box', purchasePrice: 0, salePrice: 0, gstRate: IS_SHOP ? 0 : 5, stock: 0, reorderLevel: 5 };
const PAGE = 50;

export default function Inventory() {
  const { preferences, canWrite, businessId } = useBusiness();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const [form, setForm] = useState<ItemForm>(emptyForm);
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [page, setPage] = usePage(search);
  const list = useItems(search, page, PAGE);

  // Stock adjustment (the only way to change stock outside bills; recorded with a reason)
  const [adjusting, setAdjusting] = useState<Item | null>(null);
  const [change, setChange] = useState(0);
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [reason, setReason] = useState('');
  const adjustKey = useRef(requestKey());
  const movements = useStockMovements(adjusting?.id ?? null);

  const saveItem = useSave('item', (b, a: { id?: string; form: ItemForm; updatedAt?: string }) => api.saveItem(b, a.id, a.form, a.updatedAt));
  const deleteItem = useSave('item', (b, id: string) => api.deleteItem(b, id));
  const adjustStock = useSave('stock', (b, a: { id: string; change: number; reason: string; key: string }) => api.adjustStock(b, a.id, a.change, a.reason, a.key));

  const openAdd = () => { setEditing(null); setForm(emptyForm); setModalOpen(true); };
  const openEdit = (it: Item) => {
    setEditing(it);
    setForm({ name: it.name, sku: it.sku, hsn: it.hsn, unit: it.unit, purchasePrice: it.purchasePrice, salePrice: it.salePrice, gstRate: it.gstRate, stock: it.stock, reorderLevel: it.reorderLevel });
    setModalOpen(true);
  };

  const save = () => run(async () => {
    const problem = itemError(form, { isNew: !editing });
    if (problem) { notify(problem, 'error'); return; }
    try {
      await saveItem.mutateAsync({ id: editing?.id, form, updatedAt: editing?.updatedAt });
      notify(editing ? 'Item updated' : 'Item added');
      setModalOpen(false);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const remove = async (it: Item) => {
    const ok = await confirm({ title: 'Delete item?', message: `"${it.name}" will be deleted. Only items with 0 stock that are not on any active bill can be deleted. Deleted bills keep its name.`, confirmLabel: 'Delete' });
    if (!ok) return;
    await run(async () => {
      try {
        await deleteItem.mutateAsync(it.id);
        notify('Item deleted', 'info');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const openAdjust = (it: Item) => {
    setAdjusting(it);
    setChange(0);
    setDirection('add');
    setReason('');
    adjustKey.current = requestKey();
  };

  const submitAdjust = () => run(async () => {
    if (!adjusting) return;
    const problem = stockAdjustmentError(change, reason);
    if (problem) { notify(problem, 'error'); return; }
    try {
      const res = await adjustStock.mutateAsync({ id: adjusting.id, change: direction === 'add' ? change : -change, reason: reason.trim(), key: adjustKey.current });
      notify(`Stock of ${adjusting.name} is now ${res.stock} ${adjusting.unit}`);
      setAdjusting(null);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const data = list.data;
  const rows = data?.rows ?? [];
  const lowStock = data?.low ?? [];
  const lowCount = data?.lowCount ?? 0;

  const exportDoc = async (): Promise<ExportDoc> => {
    const all: Item[] = [];
    for (let offset = 0; ; offset += 500) {
      const p = await api.listItems(businessId, search, 500, offset);
      all.push(...p.rows);
      if (p.rows.length < 500 || all.length >= 20000) break;
    }
    return {
      title: 'Inventory',
      subtitle: search ? `Filtered by "${search}"` : undefined,
      filename: 'inventory',
      tables: [{
        name: 'Inventory',
        columns: [
          { header: 'Item' }, { header: 'SKU' }, { header: 'HSN' }, { header: 'Purchase', kind: 'money' }, { header: 'Sale', kind: 'money' },
          { header: 'GST %', kind: 'num' }, { header: 'Stock', kind: 'num' }, { header: 'Unit' }, { header: 'Value', kind: 'money' }, { header: 'Status' },
        ],
        rows: all.map((i) => [i.name, i.sku, i.hsn, i.purchasePrice, i.salePrice, i.gstRate, i.stock, i.unit, round2(i.stock * i.purchasePrice), i.stock <= i.reorderLevel ? 'Low' : 'OK']),
        footer: ['Total', '', '', '', '', '', '', '', data?.filteredValue ?? 0, ''],
      }],
    };
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Total Items</p><p className="stat-value text-slate-900">{data?.allCount ?? 0}</p></div>
            <span className="text-slate-500"><Package className="h-4 w-4" /></span>
          </div>
        </div>
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Stock Value (at cost)</p><p className="stat-value text-slate-900">{formatINR(data?.allValue ?? 0)}</p></div>
            <span className="text-slate-500"><IndianRupee className="h-4 w-4" /></span>
          </div>
        </div>
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Low Stock</p><p className={`stat-value ${lowCount ? 'text-rose-700' : 'text-slate-900'}`}>{lowCount}</p></div>
            <span className="text-slate-500"><AlertTriangle className="h-4 w-4" /></span>
          </div>
        </div>
      </div>

      {preferences.lowStockAlerts && lowStock.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 border-l-4 border-l-amber-600">
          <p className="text-sm font-semibold text-amber-900">Low stock — reorder soon:</p>
          <p className="text-xs text-amber-900 mt-1">
            {lowStock.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(' · ')}{lowCount > lowStock.length ? ` · and ${lowCount - lowStock.length} more` : ''}
          </p>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">Inventory</h3>
            <p className="text-xs text-slate-500">Stock goes down with sales and up with purchases</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-40 sm:w-56">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder="Search items..." className={`${inputClass} pl-9`} />
            </div>
            <ExportButtons build={exportDoc} />
            {canWrite && (
              <button onClick={openAdd} className="btn btn-primary">
                <Plus className="h-4 w-4" /> Add Item
              </button>
            )}
          </div>
        </div>
        {list.isError && <div className="p-3"><LoadError error={list.error} onRetry={() => list.refetch()} /></div>}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                {!IS_SHOP && <th>HSN</th>}
                <th className="text-right">Purchase</th>
                <th className="text-right">Sale</th>
                {!IS_SHOP && <th>GST</th>}
                <th className="text-right">Stock</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.isPending && <tr><td colSpan={IS_SHOP ? 6 : 8} className="empty-state">Loading…</td></tr>}
              {data && rows.length === 0 && (
                <tr><td colSpan={IS_SHOP ? 6 : 8} className="empty-state">{data.allCount ? 'No items match your search.' : `No items yet.${canWrite ? ' Click "Add Item" to create your first one.' : ''}`}</td></tr>
              )}
              {rows.map((i) => {
                const low = i.stock <= i.reorderLevel;
                return (
                  <tr key={i.id}>
                    <td className="text-slate-800">{i.name}{i.sku && <span className="block text-xs text-slate-500">{i.sku}</span>}</td>
                    {!IS_SHOP && <td className="text-slate-500">{i.hsn || '—'}</td>}
                    <td className="text-right text-slate-600">{formatINR(i.purchasePrice)}</td>
                    <td className="text-right text-slate-600">{formatINR(i.salePrice)}</td>
                    {!IS_SHOP && <td className="text-slate-500">{i.gstRate}%</td>}
                    <td className="text-right font-medium text-slate-800 whitespace-nowrap">{i.stock} {i.unit}</td>
                    <td><span className={`pill ${low ? 'pill-danger' : 'pill-success'}`}>{low ? 'Low' : 'OK'}</span></td>
                    <td>
                      {canWrite && (
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => openAdjust(i)} title="Adjust stock" aria-label={`Adjust stock of ${i.name}`} className="icon-btn"><ArrowUpDown className="h-4 w-4" /></button>
                          <button onClick={() => openEdit(i)} aria-label={`Edit ${i.name}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
                          <button onClick={() => remove(i)} disabled={busy} aria-label={`Delete ${i.name}`} className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager page={page} size={PAGE} count={data?.count ?? 0} onPage={setPage} loading={list.isFetching} />
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Item' : 'Add Item'}
        subtitle="Pricing, GST and stock"
        onClose={() => setModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setModalOpen(false)} className="btn btn-secondary">Cancel</button>
            <button onClick={save} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field required label="Name" className="sm:col-span-2"><input className={inputClass} maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="SKU / Code (optional)"><input className={inputClass} maxLength={50} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
          {!IS_SHOP && <Field label="HSN / SAC Code"><input className={inputClass} maxLength={10} value={form.hsn} placeholder="e.g. 0302" onChange={(e) => setForm({ ...form, hsn: e.target.value })} /></Field>}
          <Field label="Unit"><input className={inputClass} maxLength={20} value={form.unit} placeholder="Box, Kg, Nos" onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          {!IS_SHOP && <Field label="GST Rate">
            <select className={inputClass} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: +e.target.value })}>
              {[...new Set([...GST_RATES, form.gstRate])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}
            </select>
          </Field>}
          <Field label={IS_SHOP ? 'Purchase Price (₹)' : 'Purchase Price (₹, before GST)'}><input type="number" min={0} step="0.01" className={inputClass} value={form.purchasePrice || ''} placeholder="0" onChange={(e) => setForm({ ...form, purchasePrice: +e.target.value })} /></Field>
          <Field label={IS_SHOP ? 'Sale Price (₹)' : 'Sale Price (₹, before GST)'}><input type="number" min={0} step="0.01" className={inputClass} value={form.salePrice || ''} placeholder="0" onChange={(e) => setForm({ ...form, salePrice: +e.target.value })} /></Field>
          <Field label={editing ? 'Current Stock (use Adjust stock to change)' : 'Opening Stock'}>
            <input type="number" min={0} step="any" className={inputClass} value={editing ? form.stock : form.stock || ''} placeholder="0" readOnly={!!editing} onChange={(e) => setForm({ ...form, stock: +e.target.value })} />
          </Field>
          <Field label="Reorder Level"><input type="number" min={0} step="any" className={inputClass} value={form.reorderLevel || ''} placeholder="0" onChange={(e) => setForm({ ...form, reorderLevel: +e.target.value })} /></Field>
        </div>
      </Modal>

      <Modal
        open={!!adjusting}
        size="sm"
        title="Adjust Stock"
        subtitle={adjusting ? `${adjusting.name} · ${adjusting.stock} ${adjusting.unit} in stock` : ''}
        onClose={() => setAdjusting(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setAdjusting(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={submitAdjust} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save Adjustment'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field required label="Adjustment">
            <select className={inputClass} value={direction} onChange={(e) => setDirection(e.target.value as 'add' | 'remove')}>
              <option value="add">Add to stock</option>
              <option value="remove">Remove from stock</option>
            </select>
          </Field>
          <Field label={`Quantity${adjusting ? ` (${adjusting.unit})` : ''}`}>
            <input type="number" min={0} step="any" className={inputClass} value={change || ''} placeholder="0" onChange={(e) => setChange(+e.target.value)} />
          </Field>
          <Field required label="Reason" className="sm:col-span-2">
            <input className={inputClass} maxLength={200} value={reason} placeholder="e.g. Physical count, damaged, sample" onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Recent stock changes</p>
        <div className="mt-1 max-h-48 overflow-y-auto text-xs text-slate-600 divide-y divide-slate-100">
          {movements.isPending && <p className="py-2">Loading…</p>}
          {movements.isError && <p className="py-2 text-red-700">Could not load stock history.</p>}
          {movements.data?.length === 0 && <p className="py-2">No changes recorded yet.</p>}
          {movements.data?.map((m) => (
            <div key={m.id} className="py-1.5 flex justify-between gap-2">
              <span>{new Date(m.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · {m.kind}{m.reason ? ` · ${m.reason}` : ''}</span>
              <span className={`whitespace-nowrap font-medium ${m.change > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{m.change > 0 ? '+' : ''}{m.change} → {m.balanceAfter}</span>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
