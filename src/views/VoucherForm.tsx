import { useEffect, useRef, useState } from 'react';
import { PAY_MODES, type BillDetail, type BillRow, type BillStatus, type ItemForm, type PayMode, type SaleLine } from '@/lib/types';
import { formatINR, fmtShort, todayISO, round2 } from '@/lib/format';
import { computeTotals, lineAmounts, lineError } from '@/lib/voucher';
import { amountError, billError, dateError, itemError } from '@/lib/validation';
import { GST_RATES, STATES, stateName } from '@/lib/gst';
import { printVoucher } from '@/lib/invoicePrint';
import { statusStyles } from '@/lib/status';
import { useBusy } from '@/lib/useBusy';
import { useDebounced, requestKey, usePage } from '@/lib/hooks';
import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import * as api from '@/lib/api';
import { useBills, useItemOptions, usePartyOptions, useSave } from '@/lib/queries';
import { useBusiness } from '@/store/session';
import { Plus, Trash2, ShoppingCart, Receipt, Pencil, Search, Printer, IndianRupee, Ban, Undo2 } from 'lucide-react';
import { CreditNoteModal, CreditNotesCard } from '@/components/CreditNotes';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';

interface VoucherFormProps {
  kind: 'Sale' | 'Purchase';
}

const PAGE = 50;

interface Draft {
  number: string; partyName: string; date: string; dueDate: string; pos: string; vehicleNo: string; boxes: number;
  notes: string; lines: SaleLine[]; paidNow: number; payMode: PayMode;
}

export default function VoucherForm({ kind }: VoucherFormProps) {
  const { company, canWrite, userId, businessId } = useBusiness();
  const { notify } = useToast();
  const { confirm, ask } = useConfirm();
  const [busy, run] = useBusy();
  const isSale = kind === 'Sale';
  const partyType = isSale ? 'Customer' : 'Supplier';
  const numberLabel = isSale ? 'Invoice Number' : 'Bill Number';
  const paidLabel = isSale ? 'Received' : 'Paid';
  const draftName = `voucher-${kind}`;

  const itemsQ = useItemOptions();
  const partiesQ = usePartyOptions();
  const items = itemsQ.data ?? [];
  const saveItem = useSave('item', (b, form: ItemForm) => api.saveItem(b, undefined, form));
  /** Purchases only: an item typed into the bill, created in Inventory with 0 stock when added. */
  const [newItem, setNewItem] = useState<ItemForm | null>(null);
  /** The bill line the new item replaces; null adds a new line. */
  const [newItemLine, setNewItemLine] = useState<number | null>(null);
  const [newQty, setNewQty] = useState(1);
  const NEW_ITEM = '__new__';
  const blankItem = (): ItemForm => ({ name: '', sku: '', hsn: '', unit: 'Nos', purchasePrice: 0, salePrice: 0, gstRate: 5, stock: 0, reorderLevel: 0 });
  const eligibleParties = (partiesQ.data ?? []).filter((p) => p.type === partyType);

  // List filters
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const [statusFilter, setStatusFilter] = useState<'All' | BillStatus>('All');
  const [page, setPage] = usePage(`${kind}|${search}|${statusFilter}`);
  const billsQ = useBills({ kind, search, status: statusFilter, limit: PAGE, offset: page * PAGE });

  const saveBill = useSave('voucher', (b, a: { id?: string; input: Parameters<typeof api.saveVoucher>[2]; key: string }) => api.saveVoucher(b, a.id, a.input, a.key));
  const cancelBill = useSave('voucher', (b, a: { id: string; reason: string }) => api.cancelVoucher(b, a.id, a.reason));
  const savePay = useSave('payment', (b, a: { input: Parameters<typeof api.savePayment>[2]; key: string }) => api.savePayment(b, undefined, a.input, a.key));

  // Bill form
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BillDetail | null>(null);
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
  // One key per form: a retried or double-clicked save is applied once by the server.
  const saveKey = useRef(requestKey());

  // Payment against a bill
  const [payFor, setPayFor] = useState<BillRow | null>(null);
  const [creditFor, setCreditFor] = useState<BillRow | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(todayISO());
  const [payMode2, setPayMode2] = useState<PayMode>('Cash');
  const [payRef, setPayRef] = useState('');
  const payKey = useRef(requestKey());

  const interState = !!(pos && company.state && pos !== company.state);
  const totals = computeTotals(lines, interState);

  // Keep an unsaved new bill in this tab, so a refresh or an expired session does not lose it.
  useEffect(() => {
    if (!open || editing) return;
    const d: Draft = { number, partyName, date, dueDate, pos, vehicleNo, boxes, notes, lines, paidNow, payMode };
    if (partyName || lines.length || notes || vehicleNo) saveDraft(userId, businessId, draftName, d);
  }, [open, editing, number, partyName, date, dueDate, pos, vehicleNo, boxes, notes, lines, paidNow, payMode, userId, businessId, draftName]);

  const fill = (d: Draft) => {
    setNumber(d.number); setPartyName(d.partyName); setDate(d.date); setDueDate(d.dueDate); setPos(d.pos);
    setVehicleNo(d.vehicleNo); setBoxes(d.boxes); setNotes(d.notes); setLines(d.lines); setPaidNow(d.paidNow); setPayMode(d.payMode);
  };

  const reset = () => {
    setEditing(null);
    fill({ number: '', partyName: '', date: todayISO(), dueDate: '', pos: company.state, vehicleNo: '', boxes: 0, notes: '', lines: [], paidNow: 0, payMode: 'Cash' });
    saveKey.current = requestKey();
  };

  const openNew = () => {
    reset();
    const d = loadDraft<Draft>(userId, businessId, draftName);
    if (d && Array.isArray(d.lines)) {
      fill(d);
      notify('Your unsaved bill was restored', 'info');
    }
    setOpen(true);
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
    if (!first) {
      if (itemsQ.isPending) { notify('Items are still loading', 'error'); return; }
      if (!isSale) { setNewItemLine(null); setNewQty(1); setNewItem(blankItem()); return; }
      notify('Add items in Inventory first', 'error'); return;
    }
    setLines([...lines, newLine(first.id)!]);
  };

  const updateLine = (idx: number, patch: Partial<SaleLine>) =>
    setLines(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const addNewItem = () => run(async () => {
    if (!newItem) return;
    const form = { ...newItem, name: newItem.name.trim(), hsn: newItem.hsn.trim(), unit: newItem.unit.trim() || 'Nos' };
    const problem = itemError(form, { isNew: true }) || (!(newQty > 0) ? 'Enter the quantity' : '');
    if (problem) { notify(problem, 'error'); return; }
    if (items.some((i) => i.name.trim().toLowerCase() === form.name.toLowerCase())) { notify('An item with this name already exists. Pick it from the list.', 'error'); return; }
    try {
      const id = await saveItem.mutateAsync(form);
      const line: SaleLine = { itemId: id, name: form.name, hsn: form.hsn, unit: form.unit, qty: newQty, price: form.purchasePrice, gstRate: form.gstRate, discount: 0, cost: 0 };
      setLines((ls) => newItemLine !== null && ls[newItemLine] ? ls.map((l, i) => (i === newItemLine ? line : l)) : [...ls, line]);
      setNewItem(null);
      notify(`${form.name} added to Inventory`, 'success');
    } catch (e) { notify(api.friendlyError(e).message, 'error'); }
  });
  const removeLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx));
  const onItemChange = (idx: number, itemId: string) => {
    if (itemId === NEW_ITEM) { setNewItemLine(idx); setNewQty(lines[idx]?.qty || 1); setNewItem(blankItem()); return; }
    const l = newLine(itemId);
    if (l) updateLine(idx, { ...l, qty: lines[idx].qty });
  };

  /** Stock that can still be sold for this item on the bill being edited (as last loaded; the server checks again). */
  const available = (itemId: string) => {
    const it = items.find((i) => i.id === itemId);
    if (!it) return 0;
    const back = editing && editing.kind === 'Sale' ? editing.lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.qty, 0) : 0;
    return round2(it.stock + back);
  };
  const qtyInForm = (itemId: string) => lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + (l.qty || 0), 0);

  const startEdit = (row: BillRow) => run(async () => {
    try {
      const v = await api.getBill(businessId, row.id);
      reset();
      setEditing(v);
      fill({
        number: v.number, partyName: v.partyName, date: v.date, dueDate: v.dueDate, pos: v.placeOfSupply, vehicleNo: v.vehicleNumber,
        boxes: v.boxes, notes: v.notes, lines: v.lines.map((l) => ({ ...l })), paidNow: v.autoPayment?.amount ?? 0, payMode: v.autoPayment?.mode ?? 'Cash',
      });
      setOpen(true);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const close = () => { setOpen(false); reset(); };
  const discard = () => {
    if (!editing) clearDraft(userId, businessId, draftName);
    close();
  };

  const submit = () => run(async () => {
    const bad = billError({ kind, partyName, date, dueDate, lineCount: lines.length, vehicleNumber: vehicleNo, notes, boxes, paidNow })
      || lines.map((l) => lineError(l)).find(Boolean);
    if (bad) { notify(bad, 'error'); return; }
    try {
      const res = await saveBill.mutateAsync({
        id: editing?.id,
        key: saveKey.current,
        input: { number, kind, partyName, date, dueDate, placeOfSupply: pos, vehicleNumber: vehicleNo, boxes, notes, lines, paidNow, payMode },
      });
      if (!editing) clearDraft(userId, businessId, draftName);
      notify(editing ? `${res.number} updated` : `${kind} ${res.number} saved`);
      close();
    } catch (e) {
      // Same key on retry unless the server rejected the content, so a lost reply is never saved twice.
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const cancelVoucher = async (v: BillRow) => {
    const reason = await ask({
      title: `Cancel ${v.number}?`,
      message: `The bill stays on record marked Cancelled, its number is not reused, and stock is restored. The amount ${paidLabel.toLowerCase()} with the bill is cancelled; other payments stay on the ${partyType.toLowerCase()}'s account.`,
      confirmLabel: 'Cancel bill',
      inputLabel: 'Reason for cancelling',
      placeholder: 'e.g. Wrong party selected',
      required: true,
    });
    if (reason === null) return;
    await run(async () => {
      try {
        await cancelBill.mutateAsync({ id: v.id, reason });
        notify(`${v.number} cancelled`, 'info');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const openPay = (v: BillRow) => {
    setPayFor(v);
    setPayAmount(Math.max(v.balance, 0));
    setPayDate(todayISO());
    setPayMode2('Cash');
    setPayRef('');
    payKey.current = requestKey();
  };

  const submitPay = () => run(async () => {
    if (!payFor) return;
    const payProblem = dateError(payDate, 'payment date') || amountError(payAmount) || (payRef.length > 50 ? 'Reference is too long (50 characters at most)' : '');
    if (payProblem) { notify(payProblem, 'error'); return; }
    try {
      await savePay.mutateAsync({
        key: payKey.current,
        input: { kind: isSale ? 'In' : 'Out', partyId: payFor.partyId, date: payDate, amount: payAmount, mode: payMode2, reference: payRef, note: '', voucherId: payFor.id },
      });
      notify(`${formatINR(payAmount)} recorded against ${payFor.number}`);
      setPayFor(null);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const print = (row: BillRow) => run(async () => {
    try {
      const [v, party] = await Promise.all([api.getBill(businessId, row.id), api.getParty(businessId, row.partyId)]);
      printVoucher(v, company, party ?? undefined);
    } catch (e) {
      notify(e instanceof api.ApiError ? e.message : 'Could not open the print window', 'error');
    }
  });

  const data = billsQ.data;
  const rows = data?.rows ?? [];
  const t = data?.totals ?? { taxable: 0, gst: 0, total: 0, paid: 0, due: 0, boxes: 0 };

  const exportDoc = async (): Promise<ExportDoc> => {
    const all = await api.listAllBills(businessId, { kind, search, status: statusFilter });
    return {
      title: isSale ? 'Sales' : 'Purchases',
      subtitle: [search && `Search "${search}"`, statusFilter !== 'All' && `Status: ${statusFilter}`].filter(Boolean).join(' · ') || undefined,
      filename: isSale ? 'sales' : 'purchases',
      tables: [{
        name: isSale ? 'Sales' : 'Purchases',
        columns: [
          { header: numberLabel }, { header: partyType }, { header: 'Date' }, { header: 'Due' }, { header: 'Vehicle No.' },
          { header: 'Boxes', kind: 'num' }, { header: 'Taxable', kind: 'money' }, { header: 'GST', kind: 'money' },
          { header: 'Total', kind: 'money' }, { header: paidLabel, kind: 'money' }, { header: 'Balance', kind: 'money' }, { header: 'Status' },
        ],
        rows: all.map((v) => [v.number, v.partyName, fmtDate(v.date), v.dueDate ? fmtDate(v.dueDate) : '', v.vehicleNumber, v.boxes || 0,
          v.taxable, v.gst, v.total, v.paid, v.balance, v.status]),
        // Totals from the server cover active bills only; cancelled bills are listed but not counted.
        footer: ['Total (excluding cancelled)', '', '', '', '', t.boxes, t.taxable, t.gst, t.total, t.paid, t.due, ''],
      }],
    };
  };

  const otherPaid = editing?.otherPaid ?? 0;
  const balanceAfter = round2(totals.total - paidNow - otherPaid);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat">
          <div className="flex items-start justify-between gap-2">
            <div><p className="stat-label">Total {isSale ? 'Sales' : 'Purchases'}</p><p className="stat-value text-slate-900">{formatINR(t.total)}</p></div>
            <span className="text-slate-500">{isSale ? <ShoppingCart className="h-4 w-4" /> : <Receipt className="h-4 w-4" />}</span>
          </div>
          <p className="stat-caption">{data?.activeCount ?? 0} {(data?.activeCount ?? 0) === 1 ? 'bill' : 'bills'}</p>
        </div>
        <div className="stat">
          <p className="stat-label">{paidLabel}</p>
          <p className="stat-value text-emerald-700">{formatINR(t.paid)}</p>
        </div>
        <div className="stat">
          <p className="stat-label">{isSale ? 'To receive' : 'To pay'}</p>
          <p className="stat-value text-amber-700">{formatINR(t.due)}</p>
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
              <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder="Search bills..." className={`${inputClass} pl-9`} />
            </div>
            <select aria-label="Status" className={`${inputClass} !w-auto`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'All' | BillStatus)}>
              {(['All', 'Unpaid', 'Partial', 'Overdue', 'Paid', 'Cancelled'] as const).map((s) => <option key={s} value={s}>{s === 'All' ? 'All statuses' : s}</option>)}
            </select>
            <ExportButtons build={exportDoc} />
            {canWrite && (
              <button onClick={openNew} className="btn btn-primary">
                <Plus className="h-4 w-4" /> New {isSale ? 'Sale' : 'Purchase'}
              </button>
            )}
          </div>
        </div>
        {billsQ.isError && <div className="p-3"><LoadError error={billsQ.error} onRetry={() => billsQ.refetch()} /></div>}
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
              {billsQ.isPending && <tr><td colSpan={9} className="empty-state">Loading…</td></tr>}
              {data && rows.length === 0 && (
                <tr><td colSpan={9} className="empty-state">
                  {data.any ? 'No bills match your search.' : `No ${isSale ? 'sales' : 'purchases'} yet.${canWrite ? ` Click "New ${isSale ? 'Sale' : 'Purchase'}" to begin.` : ''}`}
                </td></tr>
              )}
              {rows.map((v) => {
                const active = v.recordStatus === 'Active';
                return (
                  <tr key={v.id} className={active ? '' : 'opacity-60'}>
                    <td className={`text-slate-800 whitespace-nowrap ${active ? '' : 'line-through'}`}>{v.number}</td>
                    <td className="text-slate-600">{v.partyName}</td>
                    <td className="text-slate-500 whitespace-nowrap">{fmtShort(v.date)}</td>
                    <td className="text-slate-600 whitespace-nowrap">{v.vehicleNumber || '—'}</td>
                    <td className="text-right text-slate-600">{v.boxes || '—'}</td>
                    <td className="text-right font-semibold text-slate-900">{formatINR(v.total)}</td>
                    <td className="text-right text-slate-700">{active && v.balance > 0 ? formatINR(v.balance) : '—'}</td>
                    <td><span className={`pill ${statusStyles[v.status]}`} title={v.cancelReason || undefined}>{v.status}</span></td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => print(v)} disabled={busy} title="Print" aria-label={`Print ${v.number}`} className="icon-btn"><Printer className="h-4 w-4" /></button>
                        {canWrite && active && v.balance > 0 && (
                          <button onClick={() => openPay(v)} title={isSale ? 'Receive payment' : 'Make payment'} aria-label={`Record payment for ${v.number}`} className="icon-btn"><IndianRupee className="h-4 w-4" /></button>
                        )}
                        {canWrite && active && isSale && (
                          <button onClick={() => setCreditFor(v)} disabled={busy} title="Credit note (return or price reduction)" aria-label={`Credit note for ${v.number}`} className="icon-btn"><Undo2 className="h-4 w-4" /></button>
                        )}
                        {/* An invoice with a credit note stays as issued (the database refuses changes). */}
                        {canWrite && active && !v.credited && (
                          <>
                            <button onClick={() => startEdit(v)} disabled={busy} title="Edit" aria-label={`Edit ${v.number}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
                            <button onClick={() => cancelVoucher(v)} disabled={busy} title="Cancel bill" aria-label={`Cancel ${v.number}`} className="icon-btn icon-btn-danger"><Ban className="h-4 w-4" /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager page={page} size={PAGE} count={data?.count ?? 0} onPage={setPage} loading={billsQ.isFetching} />
      </div>

      {isSale && <CreditNotesCard />}
      {isSale && <CreditNoteModal key={creditFor?.id ?? ''} bill={creditFor} onClose={() => setCreditFor(null)} />}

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
              <button onClick={async () => {
                if (editing || (!partyName && lines.length === 0) || await confirm({ title: 'Discard this bill?', message: 'What you entered will be lost.', confirmLabel: 'Discard' })) discard();
              }} className="btn btn-secondary">Cancel</button>
              <button onClick={submit} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : `${editing ? 'Update' : 'Save'} ${kind}`}</button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Field label={numberLabel}>
            <input
              className={inputClass}
              value={number}
              maxLength={isSale ? 16 : 30}
              readOnly={!!editing && isSale}
              title={editing && isSale ? 'An invoice number cannot be changed after it is saved' : undefined}
              placeholder={editing ? editing.number : 'Blank = automatic'}
              onChange={(e) => setNumber(e.target.value)}
            />
          </Field>
          <Field required label={partyType}>
            <input className={inputClass} maxLength={200} list={`party-names-${kind}`} value={partyName} placeholder={`Type or pick a ${partyType.toLowerCase()}`} onChange={(e) => onPartyChange(e.target.value)} />
            <datalist id={`party-names-${kind}`}>
              {eligibleParties.map((p) => <option key={p.id} value={p.name} />)}
            </datalist>
          </Field>
          <Field required label="Date"><input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Due Date (optional)"><input type="date" className={inputClass} value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} /></Field>
          <Field label="Place of Supply">
            <select className={inputClass} value={pos} onChange={(e) => setPos(e.target.value)}>
              <option value="">Not set</option>
              {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
            </select>
          </Field>
          <Field label="Vehicle Number"><input className={`${inputClass} uppercase`} maxLength={20} placeholder="e.g. KA 20 AB 1234" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} /></Field>
          <Field label="No. of Boxes"><input type="number" min={0} className={inputClass} value={boxes || ''} placeholder="0" onChange={(e) => setBoxes(+e.target.value)} /></Field>
          <Field label="Notes" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={notes} placeholder="Optional" onChange={(e) => setNotes(e.target.value)} /></Field>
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
                const known = items.some((i) => i.id === l.itemId);
                return (
                  <tr key={idx}>
                    <td className="px-3 py-2 min-w-[11rem]">
                      <select className={inputClass} value={l.itemId} onChange={(e) => onItemChange(idx, e.target.value)}>
                        {!known && <option value={l.itemId}>{l.name}</option>}
                        {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                        {!isSale && <option value={NEW_ITEM}>+ New item…</option>}
                      </select>
                      <p className={`text-[11px] mt-0.5 ${short ? 'text-red-700 font-medium' : 'text-slate-500'}`}>
                        {l.hsn && `HSN ${l.hsn} · `}{isSale ? `${avail} ${l.unit} in stock` : l.unit}
                      </p>
                    </td>
                    <td className="px-3 py-2 w-24 min-w-[5rem]"><input type="number" min={0} step="any" className={inputClass} value={l.qty || ''} placeholder="0" onChange={(e) => updateLine(idx, { qty: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-28 min-w-[6rem]"><input type="number" min={0} step="0.01" className={inputClass} value={l.price || ''} placeholder="0" onChange={(e) => updateLine(idx, { price: +e.target.value })} /></td>
                    <td className="px-3 py-2 w-24 min-w-[5rem]"><input type="number" min={0} max={100} className={inputClass} value={l.discount || ''} placeholder="0" onChange={(e) => updateLine(idx, { discount: +e.target.value })} /></td>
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

        {newItem && (
          <div className="mt-3 rounded-xl border border-slate-200 p-3">
            <p className="text-sm font-medium text-slate-800 mb-2">New item</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Item name" required className="col-span-2 sm:col-span-1"><input className={inputClass} maxLength={200} value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} /></Field>
              <Field label="Unit"><input className={inputClass} maxLength={20} value={newItem.unit} placeholder="Box, Kg, Nos" onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} /></Field>
              <Field label="Qty" required><input type="number" min={0} step="any" className={inputClass} value={newQty || ''} placeholder="0" onChange={(e) => setNewQty(+e.target.value)} /></Field>
              <Field label="Purchase price"><input type="number" min={0} step="0.01" className={inputClass} value={newItem.purchasePrice || ''} placeholder="0" onChange={(e) => setNewItem({ ...newItem, purchasePrice: +e.target.value })} /></Field>
              <Field label="GST %">
                <select className={inputClass} value={newItem.gstRate} onChange={(e) => setNewItem({ ...newItem, gstRate: +e.target.value })}>
                  {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
              </Field>
              <div>
                <p className="field-label">Amount</p>
                <p className="py-2 font-medium text-slate-800">{formatINR(lineAmounts({ qty: newQty || 0, price: newItem.purchasePrice || 0, gstRate: newItem.gstRate, discount: 0 }).amount)}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button onClick={addNewItem} disabled={busy} className="btn-primary">Add item</button>
              <button onClick={() => setNewItem(null)} className="btn-secondary">Cancel</button>
            </div>
          </div>
        )}

        <button onClick={addLine} className="mt-3 flex items-center gap-1.5 text-sm text-brand-700 hover:text-brand-800 font-medium hover:underline">
          <Plus className="h-4 w-4" /> Add item
        </button>

        {isSale && (<>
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
          {' '}The server recalculates and stores these amounts when you save.
        </p>
        </>)}

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Field label={`Amount ${paidLabel.toLowerCase()} now`}>
            <div className="flex gap-2">
              <input type="number" min={0} step="0.01" className={inputClass} value={paidNow || ''} placeholder="0" onChange={(e) => setPaidNow(+e.target.value)} />
              <button type="button" className="btn btn-secondary whitespace-nowrap" onClick={() => setPaidNow(Math.max(round2(balanceAfter + paidNow), 0))}>Full</button>
            </div>
          </Field>
          <Field label="Payment Mode">
            <select className={inputClass} value={payMode} onChange={(e) => setPayMode(e.target.value as PayMode)}>
              {PAY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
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
        subtitle={payFor ? `${payFor.number} · ${payFor.partyName} · ${formatINR(payFor.balance)} due` : ''}
        onClose={() => setPayFor(null)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setPayFor(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={submitPay} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save Payment'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field required label="Amount"><input type="number" min={0} step="0.01" className={inputClass} value={payAmount || ''} onChange={(e) => setPayAmount(+e.target.value)} /></Field>
          <Field required label="Date"><input type="date" className={inputClass} value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
          <Field label="Mode">
            <select className={inputClass} value={payMode2} onChange={(e) => setPayMode2(e.target.value as PayMode)}>
              {PAY_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Reference (UPI / cheque no.)"><input className={inputClass} maxLength={100} value={payRef} onChange={(e) => setPayRef(e.target.value)} /></Field>
        </div>
      </Modal>
    </div>
  );
}
