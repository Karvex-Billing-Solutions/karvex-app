import { useState } from 'react';
import { useStore, type Item } from '@/store/StoreContext';
import { formatINR, round2 } from '@/lib/format';
import { GST_RATES } from '@/lib/gst';
import { Plus, Pencil, Trash2, Package, AlertTriangle, IndianRupee, Search } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import ExportButtons from '@/components/ExportButtons';
import { type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';

type ItemForm = Omit<Item, 'id'>;
const emptyForm: ItemForm = { name: '', sku: '', hsn: '', unit: 'Box', purchasePrice: 0, salePrice: 0, gstRate: 5, stock: 0, reorderLevel: 5 };

export default function Inventory() {
  const { items, lowStock, preferences, saveItem, deleteItem } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<ItemForm>(emptyForm);
  const [query, setQuery] = useState('');

  const filtered = items
    .filter((i) => `${i.name} ${i.sku} ${i.hsn}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const openAdd = () => { setEditId(null); setForm(emptyForm); setModalOpen(true); };
  const openEdit = (it: Item) => {
    setEditId(it.id);
    setForm({ name: it.name, sku: it.sku, hsn: it.hsn, unit: it.unit, purchasePrice: it.purchasePrice, salePrice: it.salePrice, gstRate: it.gstRate, stock: it.stock, reorderLevel: it.reorderLevel });
    setModalOpen(true);
  };

  const save = () => run(async () => {
    const res = await saveItem(form, editId ?? undefined);
    if (!res.ok) { notify(res.error, 'error'); return; }
    notify(editId ? 'Item updated' : 'Item added');
    setModalOpen(false);
  });

  const remove = async (it: Item) => {
    const ok = await confirm({ title: 'Delete item?', message: `"${it.name}" will be removed from inventory.`, confirmLabel: 'Delete' });
    if (!ok) return;
    const res = await run(() => deleteItem(it.id));
    if (!res) return;
    if (res.ok) notify('Item deleted', 'info'); else notify(res.error, 'error');
  };

  const totalValue = round2(items.reduce((s, i) => s + i.stock * i.purchasePrice, 0));

  const exportDoc = (): ExportDoc => ({
    title: 'Inventory',
    subtitle: query ? `Filtered by "${query}"` : undefined,
    filename: 'inventory',
    tables: [{
      name: 'Inventory',
      columns: [
        { header: 'Item' }, { header: 'SKU' }, { header: 'HSN' }, { header: 'Purchase', kind: 'money' }, { header: 'Sale', kind: 'money' },
        { header: 'GST %', kind: 'num' }, { header: 'Stock', kind: 'num' }, { header: 'Unit' }, { header: 'Value', kind: 'money' }, { header: 'Status' },
      ],
      rows: filtered.map((i) => [i.name, i.sku, i.hsn, i.purchasePrice, i.salePrice, i.gstRate, i.stock, i.unit, round2(i.stock * i.purchasePrice), i.stock <= i.reorderLevel ? 'Low' : 'OK']),
      footer: ['Total', '', '', '', '', '', '', '', round2(filtered.reduce((s, i) => s + i.stock * i.purchasePrice, 0)), ''],
    }],
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Total Items</p><p className="stat-value text-slate-900">{items.length}</p></div>
            <span className="text-slate-500"><Package className="h-4 w-4" /></span>
          </div>
        </div>
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Stock Value (at cost)</p><p className="stat-value text-slate-900">{formatINR(totalValue)}</p></div>
            <span className="text-slate-500"><IndianRupee className="h-4 w-4" /></span>
          </div>
        </div>
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Low Stock</p><p className={`stat-value ${lowStock.length ? 'text-rose-700' : 'text-slate-900'}`}>{lowStock.length}</p></div>
            <span className="text-slate-500"><AlertTriangle className="h-4 w-4" /></span>
          </div>
        </div>
      </div>

      {preferences.lowStockAlerts && lowStock.length > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 border-l-4 border-l-amber-600">
          <p className="text-sm font-semibold text-amber-900">Low stock — reorder soon:</p>
          <p className="text-xs text-amber-900 mt-1">{lowStock.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(' · ')}</p>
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
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items..." className={`${inputClass} pl-9`} />
            </div>
            <ExportButtons build={exportDoc} />
            <button onClick={openAdd} className="btn btn-primary">
              <Plus className="h-4 w-4" /> Add Item
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>HSN</th>
                <th className="text-right">Purchase</th>
                <th className="text-right">Sale</th>
                <th>GST</th>
                <th className="text-right">Stock</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={8} className="empty-state">{items.length ? 'No items match your search.' : 'No items yet. Click "Add Item" to create your first one.'}</td></tr>
              )}
              {filtered.map((i) => {
                const low = i.stock <= i.reorderLevel;
                return (
                  <tr key={i.id}>
                    <td className="text-slate-800">{i.name}{i.sku && <span className="block text-xs text-slate-500">{i.sku}</span>}</td>
                    <td className="text-slate-500">{i.hsn || '—'}</td>
                    <td className="text-right text-slate-600">{formatINR(i.purchasePrice)}</td>
                    <td className="text-right text-slate-600">{formatINR(i.salePrice)}</td>
                    <td className="text-slate-500">{i.gstRate}%</td>
                    <td className="text-right font-medium text-slate-800 whitespace-nowrap">{i.stock} {i.unit}</td>
                    <td><span className={`pill ${low ? 'pill-danger' : 'pill-success'}`}>{low ? 'Low' : 'OK'}</span></td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openEdit(i)} aria-label={`Edit ${i.name}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => remove(i)} aria-label={`Delete ${i.name}`} className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editId ? 'Edit Item' : 'Add Item'}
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
          <Field label="Name" className="sm:col-span-2"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="SKU / Code (optional)"><input className={inputClass} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
          <Field label="HSN / SAC Code"><input className={inputClass} value={form.hsn} placeholder="e.g. 0302" onChange={(e) => setForm({ ...form, hsn: e.target.value })} /></Field>
          <Field label="Unit"><input className={inputClass} value={form.unit} placeholder="Box, Kg, Nos" onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="GST Rate">
            <select className={inputClass} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: +e.target.value })}>
              {[...new Set([...GST_RATES, form.gstRate])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}
            </select>
          </Field>
          <Field label="Purchase Price (₹, before GST)"><input type="number" min={0} step="0.01" className={inputClass} value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: +e.target.value })} /></Field>
          <Field label="Sale Price (₹, before GST)"><input type="number" min={0} step="0.01" className={inputClass} value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: +e.target.value })} /></Field>
          <Field label={editId ? 'Current Stock (correct only if counted)' : 'Opening Stock'}><input type="number" min={0} step="any" className={inputClass} value={form.stock} onChange={(e) => setForm({ ...form, stock: +e.target.value })} /></Field>
          <Field label="Reorder Level"><input type="number" min={0} step="any" className={inputClass} value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: +e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
