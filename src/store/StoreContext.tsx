import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { computeTotals } from '@/lib/voucher';
import { formatINR, round2, todayISO, EMAIL_RE, PHONE_RE } from '@/lib/format';
import { gstinError } from '@/lib/gst';
import { buildSampleData } from '@/lib/sampleData';
import * as remote from '@/lib/remote';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type PayMode = 'Cash' | 'UPI' | 'Bank' | 'Cheque';
export type VoucherKind = 'Sale' | 'Purchase';
export type PartyType = 'Customer' | 'Supplier';

export interface Item {
  id: string;
  name: string;
  sku: string;
  hsn: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  gstRate: number;
  stock: number;
  reorderLevel: number;
}

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  state: string; // state code, e.g. "27"
  /** Amount owed at the start: by the customer to us, or by us to the supplier. */
  openingBalance: number;
}

export interface SaleLine {
  itemId: string;
  name: string;
  hsn: string;
  unit: string;
  qty: number;
  price: number;
  gstRate: number;
  discount: number; // percent
  /** Purchase price per unit when the line was saved, used for profit. */
  cost: number;
}

export interface Voucher {
  id: string;
  number: string;
  kind: VoucherKind;
  partyId: string;
  partyName: string;
  date: string;
  dueDate: string;
  placeOfSupply: string; // state code
  interState: boolean;
  vehicleNumber: string;
  boxes: number;
  notes: string;
  lines: SaleLine[];
  subtotal: number;
  discount: number;
  taxable: number;
  gst: number;
  roundOff: number;
  total: number;
  createdAt: string;
}

export interface Payment {
  id: string;
  kind: 'In' | 'Out'; // In = received from a customer, Out = paid to a supplier
  partyId: string;
  partyName: string;
  date: string;
  amount: number;
  mode: PayMode;
  reference: string;
  note: string;
  /** Bill this payment settles, or '' for an on-account payment. */
  voucherId: string;
  /** True when it was entered as "amount paid" on the bill itself. */
  auto: boolean;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  mode: PayMode;
}

export interface Company {
  name: string;
  gstin: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
  terms: string;
  salePrefix: string;
  purchasePrefix: string;
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  role: string;
  city: string;
  avatarInitials: string;
}

export interface Preferences {
  lowStockAlerts: boolean;
  fiscalYearStart: string; // MM-DD
}

export interface Data {
  items: Item[];
  parties: Party[];
  vouchers: Voucher[];
  payments: Payment[];
  expenses: Expense[];
  company: Company;
}

export type BillStatus = 'Paid' | 'Partial' | 'Unpaid' | 'Overdue';
export interface BillState { paid: number; balance: number; status: BillStatus }

export interface PartyBalance {
  partyId: string;
  name: string;
  type: PartyType;
  opening: number;
  billed: number;
  paid: number;
  /** Positive: customer owes us / we owe the supplier. Negative: advance. */
  balance: number;
}

export interface VoucherInput {
  number: string;
  kind: VoucherKind;
  partyName: string;
  date: string;
  dueDate: string;
  placeOfSupply: string;
  vehicleNumber: string;
  boxes: number;
  notes: string;
  lines: SaleLine[];
  paidNow: number;
  payMode: PayMode;
}

export interface PaymentInput {
  kind: 'In' | 'Out';
  partyId: string;
  date: string;
  amount: number;
  mode: PayMode;
  reference: string;
  note: string;
  voucherId: string;
}

export type Result = { ok: true; id: string; number?: string } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

/* ------------------------------------------------------------------ */
/* Defaults and persistence                                            */
/* ------------------------------------------------------------------ */

export const defaultCompany: Company = {
  name: '', gstin: '', address: '', city: '', state: '', pincode: '', phone: '', email: '',
  bankName: '', accountNumber: '', ifsc: '', upiId: '',
  terms: 'Goods once sold will not be taken back.',
  salePrefix: 'INV-', purchasePrefix: 'PUR-',
};

const defaultUser: UserProfile = { name: 'Owner', email: '', phone: '', role: 'Owner', city: '', avatarInitials: 'O' };
const defaultPrefs: Preferences = { lowStockAlerts: true, fiscalYearStart: '04-01' };

const emptyData = (): Data => ({ items: [], parties: [], vouchers: [], payments: [], expenses: [], company: { ...defaultCompany } });

const DATA_KEY = 'karvex_data_v1';

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Fills in missing fields so older saves and backup files still load. Throws on unusable input. */
export function normalizeData(raw: unknown): Data {
  if (!raw || typeof raw !== 'object') throw new Error('This is not a valid backup file');
  const d = raw as Partial<Data>;
  return {
    items: arr<Partial<Item>>(d.items).map((i) => ({ sku: '', hsn: '', unit: 'Nos', reorderLevel: 0, purchasePrice: 0, salePrice: 0, gstRate: 0, stock: 0, ...i }) as Item),
    parties: arr<Partial<Party>>(d.parties).map((p) => ({ phone: '', email: '', gstin: '', address: '', city: '', state: '', openingBalance: 0, ...p }) as Party),
    vouchers: arr<Partial<Voucher>>(d.vouchers).map((v) => ({
      dueDate: '', placeOfSupply: '', interState: false, vehicleNumber: '', boxes: 0, notes: '', roundOff: 0, createdAt: '',
      ...v,
      taxable: typeof v.taxable === 'number' ? v.taxable : round2((v.subtotal || 0) - (v.discount || 0)),
      lines: arr<Partial<SaleLine>>(v.lines).map((l) => ({ hsn: '', unit: '', cost: 0, discount: 0, ...l }) as SaleLine),
    }) as Voucher),
    payments: arr<Partial<Payment>>(d.payments).map((p) => ({ reference: '', note: '', voucherId: '', auto: false, ...p }) as Payment),
    expenses: arr<Expense>(d.expenses),
    company: { ...defaultCompany, ...(d.company ?? {}) },
  };
}

function loadData(): Data {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) return normalizeData(JSON.parse(raw));
  } catch {
    /* fall through to an empty book */
  }
  return emptyData();
}

function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

interface StoreValue extends Data {
  /** 'cloud' when records live in Supabase, 'local' when they live in this browser. */
  mode: 'cloud' | 'local';
  /** Re-reads everything from the server (cloud mode). */
  reload: () => Promise<void>;
  user: UserProfile;
  preferences: Preferences;
  bills: Record<string, BillState>;
  partyBalances: PartyBalance[];
  lowStock: Item[];
  isEmpty: boolean;
  saveVoucher: (input: VoucherInput, editId?: string) => Promise<Result>;
  deleteVoucher: (id: string) => Promise<Result>;
  savePayment: (input: PaymentInput, editId?: string) => Promise<Result>;
  deletePayment: (id: string) => Promise<Result>;
  saveItem: (item: Omit<Item, 'id'>, editId?: string) => Promise<Result>;
  deleteItem: (id: string) => Promise<Result>;
  saveParty: (party: Omit<Party, 'id'>, editId?: string) => Promise<Result>;
  deleteParty: (id: string) => Promise<Result>;
  saveExpense: (e: Omit<Expense, 'id'>, editId?: string) => Promise<Result>;
  deleteExpense: (id: string) => Promise<Result>;
  updateCompany: (patch: Partial<Company>) => Promise<Result>;
  updateUser: (patch: Partial<UserProfile>) => void;
  updatePreferences: (patch: Partial<Preferences>) => void;
  replaceData: (d: Data) => void;
  resetData: () => void;
  loadSampleData: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

interface StoreProviderProps {
  children: ReactNode;
  /** Supabase business to load. Without it, records are kept in this browser. */
  businessId?: string;
  /** Signed-in account, used for the profile shown in the app. */
  account?: { email: string; name: string; role: string };
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

export function StoreProvider({ children, businessId, account }: StoreProviderProps) {
  const cloud = Boolean(businessId);
  const [data, setData] = useState<Data>(() => (cloud ? emptyData() : loadData()));
  const [loaded, setLoaded] = useState(!cloud);
  const [loadError, setLoadError] = useState('');
  const [storedUser, setUser] = useState<UserProfile>(() => loadPersisted('bkh_user', defaultUser));
  const [preferences, setPreferences] = useState<Preferences>(() => loadPersisted('bkh_prefs', defaultPrefs));

  const user: UserProfile = account
    ? { ...storedUser, email: account.email, role: account.role, name: storedUser.name && storedUser.name !== defaultUser.name ? storedUser.name : account.name }
    : storedUser;

  useEffect(() => {
    if (cloud) return; // cloud records are never cached in the browser
    try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ }
  }, [data, cloud]);

  const reload = async () => {
    if (!businessId) return;
    try {
      setData(await remote.loadBusinessData(businessId));
      setLoadError('');
      setLoaded(true);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  };

  useEffect(() => {
    if (!businessId) return;
    reload();
    // Pick up changes made on another device when the user comes back to this tab.
    const onFocus = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId]);

  /** Runs a server change, then refreshes records. */
  const viaServer = async (op: () => Promise<{ id?: string; number?: string } | void>): Promise<Result> => {
    try {
      const out = (await op()) || {};
      await reload();
      return { ok: true, id: out.id ?? '', number: out.number };
    } catch (e) {
      return fail(errorMessage(e));
    }
  };

  const { items, parties, vouchers, payments, expenses, company } = data;

  /* ---------- derived state ---------- */

  const bills = useMemo(() => {
    const paidBy = new Map<string, number>();
    payments.forEach((p) => { if (p.voucherId) paidBy.set(p.voucherId, (paidBy.get(p.voucherId) ?? 0) + p.amount); });
    const today = todayISO();
    const out: Record<string, BillState> = {};
    vouchers.forEach((v) => {
      const paid = round2(paidBy.get(v.id) ?? 0);
      const balance = round2(v.total - paid);
      let status: BillStatus = balance <= 0.009 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      if (status !== 'Paid' && v.dueDate && v.dueDate < today) status = 'Overdue';
      out[v.id] = { paid, balance, status };
    });
    return out;
  }, [vouchers, payments]);

  const partyBalances = useMemo<PartyBalance[]>(() => parties.map((p) => {
    const kind: VoucherKind = p.type === 'Customer' ? 'Sale' : 'Purchase';
    const payKind = p.type === 'Customer' ? 'In' : 'Out';
    const billed = round2(vouchers.filter((v) => v.partyId === p.id && v.kind === kind).reduce((s, v) => s + v.total, 0));
    const paid = round2(payments.filter((x) => x.partyId === p.id && x.kind === payKind).reduce((s, x) => s + x.amount, 0));
    const opening = p.openingBalance || 0;
    return { partyId: p.id, name: p.name, type: p.type, opening, billed, paid, balance: round2(opening + billed - paid) };
  }), [parties, vouchers, payments]);

  const lowStock = useMemo(() => items.filter((i) => i.stock <= i.reorderLevel), [items]);

  /* ---------- helpers ---------- */

  const nextNumber = (kind: VoucherKind): string => {
    const prefix = (kind === 'Sale' ? company.salePrefix : company.purchasePrefix) || (kind === 'Sale' ? 'INV-' : 'PUR-');
    const used = new Set(vouchers.filter((v) => v.kind === kind).map((v) => v.number.toLowerCase()));
    let seq = vouchers.filter((v) => v.kind === kind).length + 1;
    while (used.has(`${prefix}${String(seq).padStart(4, '0')}`.toLowerCase())) seq++;
    return `${prefix}${String(seq).padStart(4, '0')}`;
  };

  /** Stock change per item. Returns an error if any item would go below zero. */
  const checkStock = (delta: Map<string, number>): string => {
    for (const [itemId, d] of delta) {
      if (d >= 0) continue;
      const it = items.find((i) => i.id === itemId);
      if (it && round2(it.stock + d) < 0) {
        return `Not enough stock for ${it.name}: only ${it.stock} ${it.unit} available`;
      }
    }
    return '';
  };

  const applyStock = (list: Item[], delta: Map<string, number>): Item[] =>
    list.map((it) => (delta.get(it.id) ? { ...it, stock: round2(it.stock + (delta.get(it.id) ?? 0)) } : it));

  const effect = (v: { kind: VoucherKind; lines: SaleLine[] }, delta: Map<string, number>, factor: 1 | -1) => {
    const sign = v.kind === 'Sale' ? -1 : 1;
    v.lines.forEach((l) => delta.set(l.itemId, (delta.get(l.itemId) ?? 0) + sign * factor * l.qty));
  };

  /* ---------- bills ---------- */

  const saveVoucher: StoreValue['saveVoucher'] = async (input, editId) => {
    if (businessId) return viaServer(() => remote.saveVoucherRemote(businessId, editId, input));
    const old = editId ? vouchers.find((v) => v.id === editId) : undefined;
    if (editId && !old) return fail('This bill no longer exists');
    const { kind } = input;
    const partyType: PartyType = kind === 'Sale' ? 'Customer' : 'Supplier';
    const name = input.partyName.trim();
    if (!name) return fail(`Enter the ${partyType.toLowerCase()} name`);
    if (!input.date) return fail('Select the bill date');
    if (input.dueDate && input.dueDate < input.date) return fail('Due date cannot be before the bill date');
    if (input.lines.length === 0) return fail('Add at least one item');
    for (const l of input.lines) {
      if (!items.some((i) => i.id === l.itemId)) return fail('An item on this bill no longer exists in Inventory');
      if (!(l.qty > 0)) return fail(`Quantity for ${l.name} must be more than 0`);
      if (!(l.price >= 0)) return fail(`Price for ${l.name} cannot be negative`);
      if (!(l.discount >= 0 && l.discount <= 100)) return fail(`Discount for ${l.name} must be between 0 and 100%`);
      if (!(l.gstRate >= 0 && l.gstRate <= 100)) return fail(`GST rate for ${l.name} is not valid`);
    }
    if (!(input.boxes >= 0)) return fail('Number of boxes cannot be negative');

    const existing = parties.find((p) => p.type === partyType && p.name.trim().toLowerCase() === name.toLowerCase());

    const typed = input.number.trim();
    const duplicate = typed !== '' && vouchers.some((v) =>
      v.kind === kind && v.id !== editId && v.number.toLowerCase() === typed.toLowerCase() &&
      (kind === 'Sale' || v.partyId === existing?.id));
    if (duplicate) return fail(`${kind === 'Sale' ? 'Invoice' : 'Bill'} number ${typed} is already used${kind === 'Sale' ? '' : ' for this supplier'}`);
    const number = typed || old?.number || nextNumber(kind);

    if (old && existing?.id !== old.partyId && payments.some((p) => p.voucherId === old.id && !p.auto)) {
      return fail('Delete the payments recorded against this bill before changing its party');
    }

    const interState = !!(input.placeOfSupply && company.state && input.placeOfSupply !== company.state);
    const lines: SaleLine[] = input.lines.map((l) => {
      const item = items.find((i) => i.id === l.itemId)!;
      const oldLine = old?.lines.find((o) => o.itemId === l.itemId);
      return {
        ...l,
        name: item.name,
        hsn: l.hsn || item.hsn,
        unit: l.unit || item.unit,
        cost: kind === 'Sale' ? (oldLine?.cost ?? item.purchasePrice) : l.price,
      };
    });
    const totals = computeTotals(lines, interState);

    const paidNow = round2(input.paidNow || 0);
    if (paidNow < 0) return fail('Amount paid cannot be negative');
    const otherPaid = old ? payments.filter((p) => p.voucherId === old.id && !p.auto).reduce((s, p) => s + p.amount, 0) : 0;
    if (round2(otherPaid + paidNow) > totals.total + 0.009) {
      return fail(`Payments (${formatINR(otherPaid + paidNow)}) are more than the bill total (${formatINR(totals.total)})`);
    }

    const delta = new Map<string, number>();
    effect({ kind, lines }, delta, 1);
    if (old) effect(old, delta, -1);
    const stockErr = checkStock(delta);
    if (stockErr) return fail(stockErr);

    let nextParties = parties;
    let partyId = existing?.id ?? '';
    if (!existing) {
      partyId = newId();
      nextParties = [...parties, { id: partyId, name, type: partyType, phone: '', email: '', gstin: '', address: '', city: '', state: input.placeOfSupply, openingBalance: 0 }];
    }

    const voucher: Voucher = {
      id: old?.id ?? newId(),
      number,
      kind,
      partyId,
      partyName: existing?.name ?? name,
      date: input.date,
      dueDate: input.dueDate,
      placeOfSupply: input.placeOfSupply,
      interState,
      vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
      boxes: input.boxes || 0,
      notes: input.notes.trim(),
      lines,
      subtotal: totals.subtotal,
      discount: totals.discount,
      taxable: totals.taxable,
      gst: totals.gst,
      roundOff: totals.roundOff,
      total: totals.total,
      createdAt: old?.createdAt || new Date().toISOString(),
    };

    let nextPayments = payments;
    const auto = old ? payments.find((p) => p.voucherId === old.id && p.auto) : undefined;
    if (paidNow > 0) {
      const p: Payment = {
        id: auto?.id ?? newId(),
        kind: kind === 'Sale' ? 'In' : 'Out',
        partyId,
        partyName: voucher.partyName,
        date: voucher.date,
        amount: paidNow,
        mode: input.payMode,
        reference: auto?.reference ?? '',
        note: `Paid on ${number}`,
        voucherId: voucher.id,
        auto: true,
      };
      nextPayments = auto ? payments.map((x) => (x.id === auto.id ? p : x)) : [p, ...payments];
    } else if (auto) {
      nextPayments = payments.filter((x) => x.id !== auto.id);
    }
    nextPayments = nextPayments.map((x) => (x.voucherId === voucher.id ? { ...x, partyId, partyName: voucher.partyName } : x));

    setData({
      ...data,
      parties: nextParties,
      vouchers: old ? vouchers.map((v) => (v.id === old.id ? voucher : v)) : [voucher, ...vouchers],
      items: applyStock(items, delta),
      payments: nextPayments,
    });
    return { ok: true, id: voucher.id, number };
  };

  const deleteVoucher: StoreValue['deleteVoucher'] = async (id) => {
    if (businessId) return viaServer(() => remote.deleteVoucherRemote(businessId, id));
    const v = vouchers.find((x) => x.id === id);
    if (!v) return fail('This bill no longer exists');
    const delta = new Map<string, number>();
    effect(v, delta, -1);
    const stockErr = checkStock(delta);
    if (stockErr) return fail(`Cannot delete ${v.number}. ${stockErr}`);
    setData({
      ...data,
      vouchers: vouchers.filter((x) => x.id !== id),
      items: applyStock(items, delta),
      payments: payments
        .filter((p) => !(p.voucherId === id && p.auto))
        .map((p) => (p.voucherId === id ? { ...p, voucherId: '' } : p)),
    });
    return { ok: true, id };
  };

  /* ---------- payments ---------- */

  const savePayment: StoreValue['savePayment'] = async (input, editId) => {
    if (businessId) return viaServer(async () => ({ id: await remote.savePaymentRemote(businessId, editId, input) }));
    const old = editId ? payments.find((p) => p.id === editId) : undefined;
    if (editId && !old) return fail('This payment no longer exists');
    const partyType: PartyType = input.kind === 'In' ? 'Customer' : 'Supplier';
    const party = parties.find((p) => p.id === input.partyId && p.type === partyType);
    if (!party) return fail(`Select a ${partyType.toLowerCase()}`);
    if (!input.date) return fail('Select the payment date');
    const amount = round2(input.amount);
    if (!(amount > 0)) return fail('Amount must be greater than zero');
    if (input.voucherId) {
      const v = vouchers.find((x) => x.id === input.voucherId);
      if (!v || v.partyId !== party.id) return fail('The selected bill does not belong to this party');
      const due = round2((bills[v.id]?.balance ?? v.total) + (old?.voucherId === v.id ? old.amount : 0));
      if (amount > due + 0.009) return fail(`Only ${formatINR(due)} is due on ${v.number}`);
    }
    const p: Payment = {
      id: old?.id ?? newId(),
      kind: input.kind,
      partyId: party.id,
      partyName: party.name,
      date: input.date,
      amount,
      mode: input.mode,
      reference: input.reference.trim(),
      note: input.note.trim(),
      voucherId: input.voucherId,
      auto: !!old?.auto && old.voucherId === input.voucherId,
    };
    setData({ ...data, payments: old ? payments.map((x) => (x.id === old.id ? p : x)) : [p, ...payments] });
    return { ok: true, id: p.id };
  };

  const deletePayment: StoreValue['deletePayment'] = async (id) => {
    if (businessId) return viaServer(() => remote.deletePaymentRemote(businessId, id));
    setData({ ...data, payments: payments.filter((p) => p.id !== id) });
    return { ok: true, id };
  };

  /* ---------- items ---------- */

  const saveItem: StoreValue['saveItem'] = async (form, editId) => {
    const name = form.name.trim();
    if (!name) return fail('Item name is required');
    if (items.some((i) => i.id !== editId && i.name.trim().toLowerCase() === name.toLowerCase())) return fail(`An item named ${name} already exists`);
    if (form.purchasePrice < 0 || form.salePrice < 0) return fail('Prices cannot be negative');
    if (form.stock < 0) return fail('Stock cannot be negative');
    if (form.reorderLevel < 0) return fail('Reorder level cannot be negative');
    if (!(form.gstRate >= 0 && form.gstRate <= 100)) return fail('GST rate is not valid');
    const item: Item = { ...form, id: editId ?? newId(), name, sku: form.sku.trim(), hsn: form.hsn.trim(), unit: form.unit.trim() || 'Nos' };
    if (businessId) return viaServer(async () => ({ id: await remote.saveItemRemote(businessId, editId, item) }));
    setData({
      ...data,
      items: editId ? items.map((i) => (i.id === editId ? item : i)) : [...items, item],
      // Keep saved bills showing the current item name.
      vouchers: editId ? vouchers.map((v) => (v.lines.some((l) => l.itemId === editId) ? { ...v, lines: v.lines.map((l) => (l.itemId === editId ? { ...l, name } : l)) } : v)) : vouchers,
    });
    return { ok: true, id: item.id };
  };

  const deleteItem: StoreValue['deleteItem'] = async (id) => {
    const used = vouchers.find((v) => v.lines.some((l) => l.itemId === id));
    if (used) return fail(`This item is used on ${used.number}. Items on saved bills cannot be deleted.`);
    if (businessId) return viaServer(() => remote.deleteRowRemote('items', businessId, id));
    setData({ ...data, items: items.filter((i) => i.id !== id) });
    return { ok: true, id };
  };

  /* ---------- parties ---------- */

  const saveParty: StoreValue['saveParty'] = async (form, editId) => {
    const name = form.name.trim();
    if (!name) return fail('Name is required');
    if (parties.some((p) => p.id !== editId && p.type === form.type && p.name.trim().toLowerCase() === name.toLowerCase())) {
      return fail(`A ${form.type.toLowerCase()} named ${name} already exists`);
    }
    if (form.phone && !PHONE_RE.test(form.phone)) return fail('Enter a valid phone number');
    if (form.email && !EMAIL_RE.test(form.email)) return fail('Enter a valid email address');
    const gstErr = gstinError(form.gstin);
    if (gstErr) return fail(gstErr);
    if (!Number.isFinite(form.openingBalance)) return fail('Opening balance is not valid');
    const party: Party = { ...form, id: editId ?? newId(), name, gstin: form.gstin.trim().toUpperCase(), openingBalance: round2(form.openingBalance || 0) };
    if (businessId) return viaServer(async () => ({ id: await remote.saveEntityRemote('parties', businessId, editId, remote.partyRow(party)) }));
    setData({
      ...data,
      parties: editId ? parties.map((p) => (p.id === editId ? party : p)) : [...parties, party],
      vouchers: editId ? vouchers.map((v) => (v.partyId === editId ? { ...v, partyName: name } : v)) : vouchers,
      payments: editId ? payments.map((p) => (p.partyId === editId ? { ...p, partyName: name } : p)) : payments,
    });
    return { ok: true, id: party.id };
  };

  const deleteParty: StoreValue['deleteParty'] = async (id) => {
    if (vouchers.some((v) => v.partyId === id) || payments.some((p) => p.partyId === id)) {
      return fail('This party has bills or payments, so it cannot be deleted');
    }
    if (businessId) return viaServer(() => remote.deleteRowRemote('parties', businessId, id));
    setData({ ...data, parties: parties.filter((p) => p.id !== id) });
    return { ok: true, id };
  };

  /* ---------- expenses ---------- */

  const saveExpense: StoreValue['saveExpense'] = async (form, editId) => {
    if (!form.date) return fail('Select a date');
    if (!form.description.trim()) return fail('Description is required');
    const amount = round2(form.amount);
    if (!(amount > 0)) return fail('Amount must be greater than zero');
    const e: Expense = { ...form, amount, description: form.description.trim(), id: editId ?? newId() };
    if (businessId) return viaServer(async () => ({ id: await remote.saveEntityRemote('expenses', businessId, editId, remote.expenseRow(e)) }));
    setData({ ...data, expenses: editId ? expenses.map((x) => (x.id === editId ? e : x)) : [e, ...expenses] });
    return { ok: true, id: e.id };
  };

  const deleteExpense: StoreValue['deleteExpense'] = async (id) => {
    if (businessId) return viaServer(() => remote.deleteRowRemote('expenses', businessId, id));
    setData({ ...data, expenses: expenses.filter((e) => e.id !== id) });
    return { ok: true, id };
  };

  /* ---------- settings ---------- */

  const updateCompany: StoreValue['updateCompany'] = async (patch) => {
    const next = { ...company, ...patch };
    if (businessId) return viaServer(() => remote.updateCompanyRemote(businessId, next));
    setData({ ...data, company: next });
    return { ok: true, id: '' };
  };

  const updateUser: StoreValue['updateUser'] = (patch) => {
    const next = { ...storedUser, ...patch };
    if (patch.name) {
      const parts = patch.name.trim().split(/\s+/);
      next.avatarInitials = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || user.avatarInitials;
    }
    setUser(next);
    try { localStorage.setItem('bkh_user', JSON.stringify(next)); } catch { /* ignore */ }
  };

  const updatePreferences: StoreValue['updatePreferences'] = (patch) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    try { localStorage.setItem('bkh_prefs', JSON.stringify(next)); } catch { /* ignore */ }
  };

  const value: StoreValue = {
    ...data,
    mode: cloud ? 'cloud' : 'local',
    reload,
    user,
    preferences,
    bills,
    partyBalances,
    lowStock,
    isEmpty: items.length + parties.length + vouchers.length + payments.length + expenses.length === 0,
    saveVoucher,
    deleteVoucher,
    savePayment,
    deletePayment,
    saveItem,
    deleteItem,
    saveParty,
    deleteParty,
    saveExpense,
    deleteExpense,
    updateCompany,
    updateUser,
    updatePreferences,
    // Bulk replace is only for records kept in this browser.
    replaceData: (d) => { if (!cloud) setData(normalizeData(d)); },
    resetData: () => { if (!cloud) setData({ ...emptyData(), company }); },
    loadSampleData: () => { if (!cloud) setData(buildSampleData(company)); },
  };

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
        <div className="card p-6 max-w-sm w-full text-center space-y-3">
          {loadError ? (
            <>
              <p className="text-sm font-semibold text-slate-900">Could not load your records</p>
              <p className="text-sm text-slate-600">{loadError}</p>
              <button className="btn btn-primary" onClick={reload}>Try again</button>
            </>
          ) : (
            <p className="text-sm text-slate-600">Loading your records…</p>
          )}
        </div>
      </div>
    );
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
