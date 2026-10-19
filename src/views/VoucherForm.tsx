import { useState } from 'react';
import { useStore, type SaleLine, type Voucher } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';
import { Plus, Trash2, ShoppingCart, Receipt, Pencil, Search } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';

interface VoucherFormProps {
  kind: 'Sale' | 'Purchase';
}

const statusStyles: Record<string, string> = {
  Paid: 'bg-emerald-50 text-emerald-700',
  Pending: 'bg-amber-50 text-amber-700',
};

export default function VoucherForm({ kind }: VoucherFormProps) {
  const { items, parties, vouchers, addVoucher, deleteVoucher, setVoucherStatus } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const partyType = kind === 'Sale' ? 'Customer' : 'Supplier';
  const eligibleParties = parties.filter((p) => p.type === partyType);

  const [open, setOpen] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<'Paid' | 'Pending'>('Paid');
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [query, setQuery] = useState('');

  const addLine = () => {
    const first = items[0];
    if (!first) { notify('Add items in Inventory first', 'error'); return; }
    setLines([...lines, { itemId: first.id, name: first.name, qty: 1, price: kind === 'Sale' ? first.salePrice : first.purchasePrice, gstRate: first.gstRate, discount: 0 }]);
  };

  const updateLine = (idx: number, patch: Partial<SaleLine>) =>
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const removeLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx));

  const onItemChange = (idx: number, itemId: string) => {
    const it = items.find((i) => i.id === itemId)!;
    updateLine(idx, { itemId, name: it.name, price: kind === 'Sale' ? it.salePrice : it.purchasePrice, gstRate: it.gstRate });
  };

  const totals = lines.reduce(
    (acc, l) => {
      const base = l.qty * l.price;
      const disc = (base * l.discount) / 100;
      const taxable = base - disc;
      const gst = (taxable * l.gstRate) / 100;
      acc.subtotal += base; acc.discount += disc; acc.gst += gst; acc.total += taxable + gst;
      return acc;
    },
    { subtotal: 0, discount: 0, gst: 0, total: 0 },
  );

  const reset = () => { setPartyId(''); setStatus('Paid'); setLines([]); };

  const submit = () => {
    if (!partyId) { notify(`Select a ${partyType.toLowerCase()}`, 'error'); return; }
    if (lines.length === 0) { notify('Add at least one line item', 'error'); return; }
    const invalid = lines.find((l) => l.qty <= 0 || l.price < 0);
    if (invalid) { notify('Quantity must be > 0 and price cannot be negative', 'error'); return; }
    const party = parties.find((p) => p.id === partyId)!;
    addVoucher({ kind, partyId, partyName: party.name, date, lines, status, subtotal: totals.subtotal, discount: totals.discount, gst: totals.gst, total: totals.total } as Omit<Voucher, 'id' | 'number'>);
    setOpen(false);
    reset();
    notify(`${kind === 'Sale' ? 'Sale' : 'Purchase'} recorded and stock updated`);
  };

  const removeVoucher = async (v: Voucher) => {
    const ok = await confirm({ title: `Delete ${v.number}?`, message: 'This voucher will be removed. Stock adjustments from this voucher will not be reversed.', confirmLabel: 'Delete' });
    if (ok) { deleteVoucher(v.id); notify('Voucher deleted', 'info'); }
  };

  const myVouchers = vouchers.filter((v) => v.kind === kind)
    .filter((v) => `${v.number} ${v.partyName}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">{kind === 'Sale' ? <ShoppingCart className="h-5 w-5" /> : <Receipt className="h-5 w-5" />}</span>
            <div><p className="text-sm text-slate-500">Total {kind === 'Sale' ? 'Sales' : 'Purchases'}</p><p className="text-2xl font-semibold text-slate-900">{formatINR(myVouchers.reduce((s, v) => s + v.total, 0))}</p></div>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Vouchers</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">{myVouchers.length}</p>
        </div>
        <div className="bg-white rounded-2xl p-5 border border-slate-200">
          <p className="text-sm text-slate-500">Pending</p>
          <p className="text-2xl font-semibold text-amber-600 mt-1">{formatINR(myVouchers.filter((v) => v.status === 'Pending').reduce((s, v) => s + v.total, 0))}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{kind === 'Sale' ? 'Sales' : 'Purchase'} Vouchers</h3>
            <p className="text-xs text-slate-500">{kind === 'Sale' ? 'Record new sales invoices' : 'Record purchase orders'}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative w-40 sm:w-56">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search vouchers..." className={`${inputClass} pl-9`} />
            </div>
            <button onClick={() => { reset(); setOpen(true); }} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition whitespace-nowrap">
              <Plus className="h-4 w-4" /> New {kind === 'Sale' ? 'Sale' : 'Purchase'}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-5 py-3 font-medium">Number</th>
                <th className="px-5 py-3 font-medium">{partyType}</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium text-right">Subtotal</th>
                <th className="px-5 py-3 font-medium text-right">GST</th>
                <th className="px-5 py-3 font-medium text-right">Total</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {myVouchers.length === 0 && (
                <tr><td colSpan={8} className="px-5 py-8 text-center text-slate-400">No {kind.toLowerCase()}s recorded yet. Click "New {kind === 'Sale' ? 'Sale' : 'Purchase'}" to begin.</td></tr>
              )}
              {myVouchers.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50 transition">
                  <td className="px-5 py-3 font-medium text-slate-800">{v.number}</td>
                  <td className="px-5 py-3 text-slate-600">{v.partyName}</td>
                  <td className="px-5 py-3 text-slate-500">{new Date(v.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</td>
                  <td className="px-5 py-3 text-right text-slate-600">{formatINR(v.subtotal - v.discount)}</td>
                  <td className="px-5 py-3 text-right text-slate-600">{formatINR(v.gst)}</td>
                  <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatINR(v.total)}</td>
                  <td className="px-5 py-3">
                    <button onClick={() => { setVoucherStatus(v.id, v.status === 'Paid' ? 'Pending' : 'Paid'); notify(`Marked ${v.status === 'Paid' ? 'Pending' : 'Paid'}`); }} className={`text-xs font-medium px-2 py-1 rounded-full ${statusStyles[v.status]}`}>
                      {v.status}
                    </button>
                  </td>
                  <td className="px-5 py-3">
                    <button onClick={() => removeVoucher(v)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={open}
        title={`New ${kind === 'Sale' ? 'Sale' : 'Purchase'}`}
        subtitle="Add items, quantity, discount and GST. Totals update automatically."
        size="lg"
        onClose={() => setOpen(false)}
        footer={
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="text-sm text-slate-600">Total: <span className="text-base font-semibold text-slate-900">{formatINR(totals.total)}</span></div>
            <div className="flex gap-2">
              <button onClick={() => setOpen(false)} className="px-4 py-2 text-sm rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
              <button onClick={submit} className="px-4 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium">Save {kind === 'Sale' ? 'Sale' : 'Purchase'}</button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Field label={partyType}>
            <select className={inputClass} value={partyId} onChange={(e) => setPartyId(e.target.value)}>
              <option value="">Select {partyType.toLowerCase()}...</option>
              {eligibleParties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Payment Status">
            <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as 'Paid' | 'Pending')}>
              <option value="Paid">Paid</option>
              <option value="Pending">Pending</option>
            </select>
          </Field>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium text-right">Qty</th>
                <th className="px-3 py-2 font-medium text-right">Price</th>
                <th className="px-3 py-2 font-medium text-right">Disc%</th>
                <th className="px-3 py-2 font-medium text-right">GST%</th>
                <th className="px-3 py-2 font-medium text-right">Line Total</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((l, idx) => {
                const base = l.qty * l.price;
                const disc = (base * l.discount) / 100;
                const gst = ((base - disc) * l.gstRate) / 100;
                return (
                  <tr key={idx}>
                    <td className="px-3 py-2">
                      <select className={inputClass} value={l.itemId} onChange={(e) => onItemChange(idx, e.target.value)}>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2 w-20"><input type="number" min={1} className={inputClass} value={l.qty} onChange={(e) => updateLine(idx, { qty: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-28"><input type="number" min={0} className={inputClass} value={l.price} onChange={(e) => updateLine(idx, { price: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-20"><input type="number" min={0} max={100} className={inputClass} value={l.discount} onChange={(e) => updateLine(idx, { discount: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-20"><input type="number" min={0} className={inputClass} value={l.gstRate} onChange={(e) => updateLine(idx, { gstRate: +e.target.value })} /></td>
                    <td className="px-3 py-2 text-right font-medium text-slate-800">{formatINR(base - disc + gst)}</td>
                    <td className="px-3 py-2"><button onClick={() => removeLine(idx)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                );
              })}
              {lines.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">No items added yet.</td></tr>}
            </tbody>
          </table>
        </div>

        <button onClick={addLine} className="mt-3 flex items-center gap-1.5 text-sm text-emerald-600 hover:text-emerald-700 font-medium">
          <Plus className="h-4 w-4" /> Add line
        </button>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Subtotal</p><p className="font-semibold text-slate-800">{formatINR(totals.subtotal)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">Discount</p><p className="font-semibold text-rose-600">{formatINR(totals.discount)}</p></div>
          <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">GST</p><p className="font-semibold text-amber-600">{formatINR(totals.gst)}</p></div>
          <div className="rounded-xl bg-emerald-50 p-3"><p className="text-xs text-slate-500">Total</p><p className="font-semibold text-emerald-700">{formatINR(totals.total)}</p></div>
        </div>
      </Modal>
    </div>
  );
}
