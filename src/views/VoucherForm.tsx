import { useState } from 'react';
import { useStore, type PayMode, type SaleLine, type Voucher, type BillStatus } from '@/store/StoreContext';
import { formatINR, fmtShort, todayISO, round2 } from '@/lib/format';
import { computeTotals, lineAmounts } from '@/lib/voucher';
import { GST_RATES, STATES, stateName } from '@/lib/gst';
import { printVoucher } from '@/lib/invoicePrint';
import { statusStyles } from '@/lib/status';
import { useBusy } from '@/lib/useBusy';
import { Plus, Trash2, ShoppingCart, Receipt, Pencil, Search, Printer, IndianRupee } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';

interface VoucherFormProps {
  kind: 'Sale' | 'Purchase';
}

const MODES: PayMode[] = ['Cash', 'UPI', 'Bank', 'Cheque'];

export default function VoucherForm({ kind }: VoucherFormProps) {
  const { items, parties, vouchers, payments, company, bills, saveVoucher, deleteVoucher, savePayment } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const isSale = kind === 'Sale';
  const partyType = isSale ? 'Customer' : 'Supplier';
  const numberLabel = isSale ? 'Invoice Number' : 'Bill Number';
  const paidLabel = isSale ? 'Received' : 'Paid';
  const eligibleParties = parties.filter((p) => p.type === partyType);

  // List filters
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | BillStatus>('All');

  // Bill form
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Voucher | null>(null);
  const [number, setNumber] = useState('');
  const [partyName, setPartyName] = useState('');
  const [date, setDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState('');
  const [pos, setPos] = useState(company.state);
  const [vehicleNo, setVehicleNo] = useState('');
  const [boxes, setBoxes] = useState(0);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<SaleLine[]>([]);
  const [paidNow, setPaidNow] = useState(0);
  const [payMode, setPayMode] = useState<PayMode>('Cash');

  // Payment against a bill
  const [payFor, setPayFor] = useState<Voucher | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(todayISO());
  const [payMode2, setPayMode2] = useState<PayMode>('Cash');
  const [payRef, setPayRef] = useState('');

  const interState = !!(pos && company.state && pos !== company.state);
  const totals = computeTotals(lines, interState);

  const reset = () => {
    setEditing(null);
    setNumber('');
    setPartyName('');
    setDate(todayISO());
    setDueDate('');
    setPos(company.state);
    setVehicleNo('');
    setBoxes(0);
    setNotes('');
    setLines([]);
    setPaidNow(0);
    setPayMode('Cash');
  };

  const onPartyChange = (value: string) => {
    setPartyName(value);
    const match = eligibleParties.find((p) => p.name.trim().toLowerCase() === value.trim().toLowerCase());
    if (match?.state) setPos(match.state);
  };

  const newLine = (itemId: string): SaleLine | null => {
    const it = items.find((i) => i.id === itemId);
    if (!it) return null;
    return { itemId: it.id, name: it.name, hsn: it.hsn, unit: it.unit, qty: 1, price: isSale ? it.salePrice : it.purchasePrice, gstRate: it.gstRate, discount: 0, cost: 0 };
  };

  const addLine = () => {
    const first = items[0];
    if (!first) { notify('Add items in Inventory first', 'error'); return; }
    setLines([...lines, newLine(first.id)!]);
  };

  const updateLine = (idx: number, patch: Partial<SaleLine>) =>
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const removeLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx));
  const onItemChange = (idx: number, itemId: string) => {
    const l = newLine(itemId);
    if (l) updateLine(idx, { ...l, qty: lines[idx].qty });
  };

  /** Stock that can still be sold for this item on the bill being edited. */
  const available = (itemId: string) => {
    const it = items.find((i) => i.id === itemId);
    if (!it) return 0;
    const back = editing && editing.kind === 'Sale' ? editing.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0) : 0;
    return round2(it.stock + back);
  };
  const qtyInForm = (itemId: string) => lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + (l.qty || 0), 0);

  const startEdit = (v: Voucher) => {
    const auto = payments.find((p) => p.voucherId === v.id && p.auto);
    setEditing(v);
    setNumber(v.number);
    setPartyName(v.partyName);
    setDate(v.date);
    setDueDate(v.dueDate);
    setPos(v.placeOfSupply);
    setVehicleNo(v.vehicleNumber);
    setBoxes(v.boxes);
    setNotes(v.notes);
    setLines(v.lines.map((l) => ({ ...l })));
    setPaidNow(auto?.amount ?? 0);
    setPayMode(auto?.mode ?? 'Cash');
    setOpen(true);
  };

  const close = () => { setOpen(false); reset(); };

  const submit = () => run(async () => {
    const res = await saveVoucher({
      number, kind, partyName, date, dueDate, placeOfSupply: pos, vehicleNumber: vehicleNo, boxes, notes, lines, paidNow, payMode,
    }, editing?.id);
    if (!res.ok) { notify(res.error, 'error'); return; }
    notify(editing ? `${res.number} updated` : `${kind} ${res.number} saved`);
    close();
  });

  const removeVoucher = async (v: Voucher) => {
    const ok = await confirm({
      title: `Delete ${v.number}?`,
      message: `Stock will be adjusted back. The amount ${paidLabel.toLowerCase()} on the bill is removed; other payments stay on the ${partyType.toLowerCase()}'s account.`,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    const res = await run(() => deleteVoucher(v.id));
    if (!res) return;
    if (res.ok) notify(`${v.number} deleted`, 'info'); else notify(res.error, 'error');
  };

  const openPay = (v: Voucher) => {
    setPayFor(v);
    setPayAmount(Math.max(bills[v.id]?.balance ?? 0, 0));
    setPayDate(todayISO());
    setPayMode2('Cash');
    setPayRef('');
  };

  const submitPay = () => run(async () => {
    if (!payFor) return;
    const res = await savePayment({
      kind: isSale ? 'In' : 'Out', partyId: payFor.partyId, date: payDate, amount: payAmount, mode: payMode2,
      reference: payRef, note: '', voucherId: payFor.id,
    });
    if (!res.ok) { notify(res.error, 'error'); return; }
    notify(`${formatINR(payAmount)} recorded against ${payFor.number}`);
    setPayFor(null);
  });

  const print = (v: Voucher) => {
    try {
      printVoucher(v, company, parties.find((p) => p.id === v.partyId), bills[v.id]);
    } catch {
      notify('Could not open the print window', 'error');
    }
  };

  const myVouchers = vouchers
    .filter((v) => v.kind === kind)
    .filter((v) => statusFilter === 'All' || bills[v.id]?.status === statusFilter)
    .filter((v) => `${v.number} ${v.partyName} ${v.vehicleNumber}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const sum = (f: (v: Voucher) => number) => round2(myVouchers.reduce((s, v) => s + f(v), 0));
  const totalAmount = sum((v) => v.total);
  const totalPaid = sum((v) => bills[v.id]?.paid ?? 0);
  const totalDue = sum((v) => Math.max(bills[v.id]?.balance ?? 0, 0));

  const exportDoc = (): ExportDoc => ({
    title: isSale ? 'Sales' : 'Purchases',
    subtitle: [query && `Search "${query}"`, statusFilter !== 'All' && `Status: ${statusFilter}`].filter(Boolean).join(' · ') || undefined,
    filename: isSale ? 'sales' : 'purchases',
    tables: [{
      name: isSale ? 'Sales' : 'Purchases',
      columns: [
        { header: numberLabel }, { header: partyType }, { header: 'Date' }, { header: 'Due' }, { header: 'Vehicle No.' },
        { header: 'Boxes', kind: 'num' }, { header: 'Taxable', kind: 'money' }, { header: 'GST', kind: 'money' },
        { header: 'Total', kind: 'money' }, { header: paidLabel, kind: 'money' }, { header: 'Balance', kind: 'money' }, { header: 'Status' },
      ],
      rows: myVouchers.map((v) => [v.number, v.partyName, fmtDate(v.date), v.dueDate ? fmtDate(v.dueDate) : '', v.vehicleNumber, v.boxes || 0,
        v.taxable, v.gst, v.total, bills[v.id]?.paid ?? 0, bills[v.id]?.balance ?? 0, bills[v.id]?.status ?? '']),
      footer: ['Total', '', '', '', '', myVouchers.reduce((a, v) => a + (v.boxes || 0), 0), sum((v) => v.taxable), sum((v) => v.gst), totalAmount, totalPaid, totalDue, ''],
    }],
  });

  const balanceAfter = round2(totals.total - paidNow - (editing ? payments.filter((p) => p.voucherId === editing.id && !p.auto).reduce((s, p) => s + p.amount, 0) : 0));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Total {isSale ? 'Sales' : 'Purchases'}</p><p className="stat-value text-slate-900">{formatINR(totalAmount)}</p></div>
            <span className="text-slate-500">{isSale ? <ShoppingCart className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}</span>
          </div>
          <p className="stat-caption">{myVouchers.length} bills</p>
        </div>
        <div className="stat">
          <p className="stat-label">{paidLabel}</p>
          <p className="stat-value text-emerald-700">{formatINR(totalPaid)}</p>
        </div>
        <div className="stat">
          <p className="stat-label">{isSale ? 'To receive' : 'To pay'}</p>
          <p className="stat-value text-amber-700">{formatINR(totalDue)}</p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="card-header">
          <div>
            <h3 className="card-title">{isSale ? 'Sales Invoices' : 'Purchase Bills'}</h3>
            <p className="text-xs text-slate-500">{isSale ? 'Create, print and collect on invoices' : 'Record supplier bills and payments'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-40 sm:w-56">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search bills..." className={`${inputClass} pl-9`} />
            </div>
            <select aria-label="Status" className={`${inputClass} !w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'All' | BillStatus)}>
              {(['All', 'Unpaid', 'Partial', 'Overdue', 'Paid'] as const).map((s) => <option key={s} value={s}>{s === 'All' ? 'All statuses' : s}</option>)}
            </select>
            <ExportButtons build={exportDoc} />
            <button onClick={() => { reset(); setOpen(true); }} className="btn btn-primary">
              <Plus className="h-4 w-4" /> New {isSale ? 'Sale' : 'Purchase'}
            </button>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>{isSale ? 'Invoice No.' : 'Bill No.'}</th>
                <th>{partyType}</th>
                <th>Date</th>
                <th>Vehicle No.</th>
                <th className="text-right">Boxes</th>
                <th className="text-right">Total</th>
                <th className="text-right">Balance</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {myVouchers.length === 0 && (
                <tr><td colSpan={9} className="empty-state">
                  {vouchers.some((v) => v.kind === kind) ? 'No bills match your search.' : `No ${isSale ? 'sales' : 'purchases'} yet. Click "New ${isSale ? 'Sale' : 'Purchase'}" to begin.`}
                </td></tr>
              )}
              {myVouchers.map((v) => {
                const b = bills[v.id];
                return (
                  <tr key={v.id}>
                    <td className="text-slate-800 whitespace-nowrap">{v.number}</td>
                    <td className="text-slate-600">{v.partyName}</td>
                    <td className="text-slate-500 whitespace-nowrap">{fmtShort(v.date)}</td>
                    <td className="text-slate-600 whitespace-nowrap">{v.vehicleNumber || '—'}</td>
                    <td className="text-right text-slate-600">{v.boxes || '—'}</td>
                    <td className="text-right font-semibold text-slate-900">{formatINR(v.total)}</td>
                    <td className="text-right text-slate-700">{b && b.balance > 0 ? formatINR(b.balance) : '—'}</td>
                    <td>{b && <span className={`pill ${statusStyles[b.status]}`}>{b.status}</span>}</td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => print(v)} title="Print" aria-label={`Print ${v.number}`} className="icon-btn"><Printer className="h-4 w-4" /></button>
                        {b && b.balance > 0 && (
                          <button onClick={() => openPay(v)} title={isSale ? 'Receive payment' : 'Make payment'} aria-label={`Record payment for ${v.number}`} className="icon-btn"><IndianRupee className="h-4 w-4" /></button>
                        )}
                        <button onClick={() => startEdit(v)} title="Edit" aria-label={`Edit ${v.number}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => removeVoucher(v)} title="Delete" aria-label={`Delete ${v.number}`} className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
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
        open={open}
        title={editing ? `Edit ${editing.number}` : `New ${kind}`}
        subtitle={editing ? 'Stock is adjusted for the difference from the saved bill.' : 'Totals, GST and stock update automatically.'}
        size="lg"
        onClose={close}
        footer={
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="text-sm text-slate-600">Total: <span className="card-title">{formatINR(totals.total)}</span></div>
            <div className="flex gap-2">
              <button onClick={close} className="btn btn-secondary">Cancel</button>
              <button onClick={submit} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : `${editing ? 'Update' : 'Save'} ${kind}`}</button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Field label={numberLabel}>
            <input className={inputClass} value={number} placeholder={editing ? editing.number : 'Blank = automatic'} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label={partyType}>
            <input className={inputClass} list={`party-names-${kind}`} value={partyName} placeholder={`Type or pick a ${partyType.toLowerCase()}`} onChange={(e) => onPartyChange(e.target.value)} />
            <datalist id={`party-names-${kind}`}>
              {eligibleParties.map((p) => <option key={p.id} value={p.name} />)}
            </datalist>
          </Field>
          <Field label="Date"><input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Due Date (optional)"><input type="date" className={inputClass} value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} /></Field>
          <Field label="Place of Supply">
            <select className={inputClass} value={pos} onChange={(e) => setPos(e.target.value)}>
              <option value="">Not set</option>
              {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
            </select>
          </Field>
          <Field label="Vehicle Number"><input className={`${inputClass} uppercase`} placeholder="e.g. KA 20 AB 1234" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} /></Field>
          <Field label="No. of Boxes"><input type="number" min={0} className={inputClass} value={boxes || ''} placeholder="0" onChange={(e) => setBoxes(+e.target.value)} /></Field>
          <Field label="Notes" className="sm:col-span-2"><input className={inputClass} value={notes} placeholder="Optional" onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>

        {!company.state && (
          <p className="mb-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
            Set your company's state in Settings so the app can choose CGST + SGST or IGST correctly.
          </p>
        )}

        <div className="table-wrap border border-slate-200 rounded-xl">
          <table className="data-table">
            <thead>
              <tr>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium text-right">Qty</th>
                <th className="px-3 py-2 font-medium text-right">Price</th>
                <th className="px-3 py-2 font-medium text-right">Disc%</th>
                <th className="px-3 py-2 font-medium text-right">GST%</th>
                <th className="px-3 py-2 font-medium text-right">Amount</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => {
                const a = lineAmounts(l);
                const avail = available(l.itemId);
                const short = isSale && qtyInForm(l.itemId) > avail;
                return (
                  <tr key={idx}>
                    <td className="px-3 py-2 min-w-[11rem]">
                      <select className={inputClass} value={l.itemId} onChange={(e) => onItemChange(idx, e.target.value)}>
                        {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                      <p className={`text-[11px] mt-0.5 ${short ? 'text-red-700 font-medium' : 'text-slate-500'}`}>
                        {l.hsn && `HSN ${l.hsn} · `}{isSale ? `${avail} ${l.unit} in stock` : l.unit}
                      </p>
                    </td>
                    <td className="px-3 py-2 w-24 min-w-[5rem]"><input type="number" min={0} step="any" className={inputClass} value={l.qty} onChange={(e) => updateLine(idx, { qty: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-28 min-w-[6rem]"><input type="number" min={0} step="0.01" className={inputClass} value={l.price} onChange={(e) => updateLine(idx, { price: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-24 min-w-[5rem]"><input type="number" min={0} max={100} className={inputClass} value={l.discount} onChange={(e) => updateLine(idx, { discount: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-28 min-w-[6rem]">
                      <select className={inputClass} value={l.gstRate} onChange={(e) => updateLine(idx, { gstRate: +e.target.value })}>
                        {[...new Set([...GST_RATES, l.gstRate])].sort((x, y) => x - y).map((r) => <option key={r} value={r}>{r}%</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right font-medium text-slate-800 whitespace-nowrap">{formatINR(a.amount)}</td>
                    <td className="px-3 py-2"><button onClick={() => removeLine(idx)} aria-label="Remove item" className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                );
              })}
              {lines.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No items added yet.</td></tr>}
            </tbody>
          </table>
        </div>

        <button onClick={addLine} className="mt-3 flex items-center gap-1.5 text-sm text-brand-700 hover:text-brand-800 font-medium hover:underline">
          <Plus className="h-4 w-4" /> Add item
        </button>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="rounded-md bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-600">Taxable</p><p className="font-semibold text-slate-800">{formatINR(totals.taxable)}</p>
            {totals.discount > 0 && <p className="text-[11px] text-slate-500">after {formatINR(totals.discount)} discount</p>}</div>
          {interState ? (
            <div className="rounded-md bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-600">IGST</p><p className="font-semibold text-amber-700">{formatINR(totals.igst)}</p></div>
          ) : (
            <div className="rounded-md bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-600">CGST + SGST</p><p className="font-semibold text-amber-700">{formatINR(totals.cgst)} + {formatINR(totals.sgst)}</p></div>
          )}
          <div className="rounded-md bg-slate-50 border border-slate-200 p-3"><p className="text-xs text-slate-600">Round off</p><p className="font-semibold text-slate-800">{formatINR(totals.roundOff)}</p></div>
          <div className="rounded-md bg-slate-100 border border-slate-200 p-3"><p className="text-xs text-slate-600">Total</p><p className="font-semibold text-emerald-700">{formatINR(totals.total)}</p></div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {pos ? `Place of supply: ${stateName(pos)}. ` : ''}{interState ? 'Different state, so IGST applies.' : company.state ? 'Same state, so CGST and SGST apply.' : ''}
        </p>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Field label={`Amount ${paidLabel.toLowerCase()} now`}>
            <div className="flex gap-2">
              <input type="number" min={0} step="0.01" className={inputClass} value={paidNow || ''} placeholder="0" onChange={(e) => setPaidNow(+e.target.value)} />
              <button type="button" className="btn btn-secondary whitespace-nowrap" onClick={() => setPaidNow(Math.max(balanceAfter + paidNow, 0))}>Full</button>
            </div>
          </Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={payMode} onChange={(e) => setPayMode(e.target.value as PayMode)}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-sm">
            <p className="text-xs text-slate-600">Balance due</p>
            <p className={`font-semibold ${balanceAfter < 0 ? 'text-red-700' : 'text-slate-800'}`}>{formatINR(balanceAfter)}</p>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!payFor}
        size="sm"
        title={isSale ? 'Receive Payment' : 'Make Payment'}
        subtitle={payFor ? `${payFor.number} · ${payFor.partyName} · ${formatINR(bills[payFor.id]?.balance ?? 0)} due` : ''}
        onClose={() => setPayFor(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setPayFor(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={submitPay} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save Payment'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Amount"><input type="number" min={0} step="0.01" className={inputClass} value={payAmount || ''} onChange={(e) => setPayAmount(+e.target.value)} /></Field>
          <Field label="Date"><input type="date" className={inputClass} value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
          <Field label="Mode">
            <select className={inputClass} value={payMode2} onChange={(e) => setPayMode2(e.target.value as PayMode)}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Reference (UPI / cheque no.)"><input className={inputClass} value={payRef} onChange={(e) => setPayRef(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  );
}
