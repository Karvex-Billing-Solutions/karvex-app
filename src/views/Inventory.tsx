import { useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';
import { Plus, Pencil, Trash2, Package, AlertTriangle, IndianRupee } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';

const emptyForm = {
  name: '',
  sku: '',
  unit: 'Pkt',
  purchasePrice: 0,
  salePrice: 0,
  gstRate: 5,
  stock: 0,
  reorderLevel: 5,
};

export default function Inventory() {
  const { items, addItem, updateItem, deleteItem } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [query, setQuery] = useState('');

  const lowStock = items.filter((i) => i.stock <= i.reorderLevel);
  const filtered = items.filter(
    (i) => i.name.toLowerCase().includes(query.toLowerCase()) || i.sku.toLowerCase().includes(query.toLowerCase()),
  );

  const openAdd = () => {
    setEditId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };
  const openEdit = (id: string) => {
    const it = items.find((i) => i.id === id)!;
    setEditId(id);
    setForm({
      name: it.name,
      sku: it.sku,
      unit: it.unit,
      purchasePrice: it.purchasePrice,
      salePrice: it.salePrice,
      gstRate: it.gstRate,
      stock: it.stock,
      reorderLevel: it.reorderLevel,
    });
    setModalOpen(true);
  };

  const save = () => {
    if (!form.name.trim()) { notify('Item name is required', 'error'); return; }
    if (form.salePrice < 0 || form.purchasePrice < 0 || form.stock < 0) { notify('Prices and stock cannot be negative', 'error'); return; }
    if (editId) { updateItem(editId, form); notify('Item updated'); }
    else { addItem(form); notify('Item added'); }
    setModalOpen(false);
  };

  const remove = async (id: string, name: string) => {
    const ok = await confirm({ title: 'Delete item?', message: `"${name}" will be removed from inventory.`, confirmLabel: 'Delete' });
    if (ok) { deleteItem(id); notify('Item deleted', 'info'); }
  };

  const totalValue = items.reduce((s, i) => s + i.stock * i.purchasePrice, 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center"><Package className="h-5 w-5" /></span>
            <div><p className="text-sm text-slate-500">Total Items</p><p className="text-2xl font-semibold text-slate-900">{items.length}</p></div>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><IndianRupee /></span>
            <div><p className="text-sm text-slate-500">Stock Value</p><p className="text-2xl font-semibold text-slate-900">{formatINR(totalValue)}</p></div>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><AlertTriangle className="h-5 w-5" /></span>
            <div><p className="text-sm text-slate-500">Low Stock Alerts</p><p className="text-2xl font-semibold text-rose-600">{lowStock.length}</p></div>
          </div>
        </div>
      </div>

      {lowStock.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
          <p className="text-sm font-medium text-amber-800">Low stock — reorder soon:</p>
          <p className="text-xs text-amber-700 mt-1">{lowStock.map((i) => `${i.name} (${i.stock} ${i.unit})`).join(' · ')}</p>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Inventory</h3>
            <p className="text-xs text-slate-500">Manage items and stock levels</p>
          </div>
          <div className="flex items-center gap-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items..." className={`${inputClass} w-40 sm:w-56`} />
            <button onClick={openAdd} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition whitespace-nowrap">
              <Plus className="h-4 w-4" /> Add Item
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-5 py-3 font-medium">Item</th>
                <th className="px-5 py-3 font-medium">SKU</th>
                <th className="px-5 py-3 font-medium text-right">Purchase</th>
                <th className="px-5 py-3 font-medium text-right">Sale</th>
                <th className="px-5 py-3 font-medium">GST</th>
                <th className="px-5 py-3 font-medium text-right">Stock</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((i) => {
                const low = i.stock <= i.reorderLevel;
                return (
                  <tr key={i.id} className="hover:bg-slate-50 transition">
                    <td className="px-5 py-3 font-medium text-slate-800">{i.name}</td>
                    <td className="px-5 py-3 text-slate-500">{i.sku}</td>
                    <td className="px-5 py-3 text-right text-slate-600">{formatINR(i.purchasePrice)}</td>
                    <td className="px-5 py-3 text-right text-slate-600">{formatINR(i.salePrice)}</td>
                    <td className="px-5 py-3 text-slate-500">{i.gstRate}%</td>
                    <td className="px-5 py-3 text-right font-medium text-slate-800">{i.stock} {i.unit}</td>
                    <td className="px-5 py-3">
                      <span className={`text-xs font-medium px-2 py-1 rounded-full ${low ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                        {low ? 'Low' : 'OK'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => openEdit(i.id)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button onClick={() => remove(i.id, i.name)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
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
        subtitle="Stock level and pricing details"
        onClose={() => setModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setModalOpen(false)} className="px-4 py-2 text-sm rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
            <button onClick={save} className="px-4 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium">Save</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name" className="sm:col-span-2"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="SKU"><input className={inputClass} value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
          <Field label="Unit"><input className={inputClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="Purchase Price (₹)"><input type="number" className={inputClass} value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: +e.target.value })} /></Field>
          <Field label="Sale Price (₹)"><input type="number" className={inputClass} value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: +e.target.value })} /></Field>
          <Field label="GST Rate (%)"><input type="number" className={inputClass} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: +e.target.value })} /></Field>
          <Field label="Reorder Level"><input type="number" className={inputClass} value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: +e.target.value })} /></Field>
          <Field label="Stock" className="sm:col-span-2"><input type="number" className={inputClass} value={form.stock} onChange={(e) => setForm({ ...form, stock: +e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
