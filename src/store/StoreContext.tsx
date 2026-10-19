import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export interface Item {
  id: string;
  name: string;
  sku: string;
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
  type: 'Customer' | 'Supplier';
  city: string;
  phone: string;
  email: string;
  gstin: string;
}

export interface SaleLine {
  itemId: string;
  name: string;
  qty: number;
  price: number;
  gstRate: number;
  discount: number;
}

export interface Voucher {
  id: string;
  number: string;
  kind: 'Sale' | 'Purchase';
  partyId: string;
  partyName: string;
  date: string;
  lines: SaleLine[];
  status: 'Paid' | 'Pending';
  subtotal: number;
  discount: number;
  gst: number;
  total: number;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
}

export interface LedgerRow {
  id: string;
  date: string;
  account: string;
  description: string;
  debit: number;
  credit: number;
  running: number;
}

export interface UserProfile {
  name: string;
  email: string;
  phone: string;
  company: string;
  role: string;
  gstin: string;
  city: string;
  avatarInitials: string;
}

export interface Preferences {
  currency: string;
  gstEnabled: boolean;
  lowStockAlerts: boolean;
  emailNotifications: boolean;
  compactMode: boolean;
  fiscalYearStart: string;
}

interface StoreValue {
  items: Item[];
  parties: Party[];
  vouchers: Voucher[];
  expenses: Expense[];
  user: UserProfile;
  preferences: Preferences;
  addVoucher: (v: Omit<Voucher, 'id' | 'number'>) => void;
  deleteVoucher: (id: string) => void;
  setVoucherStatus: (id: string, status: 'Paid' | 'Pending') => void;
  addItem: (i: Omit<Item, 'id'>) => void;
  updateItem: (id: string, patch: Partial<Item>) => void;
  deleteItem: (id: string) => void;
  addParty: (p: Omit<Party, 'id'>) => void;
  updateParty: (id: string, patch: Partial<Party>) => void;
  deleteParty: (id: string) => void;
  addExpense: (e: Omit<Expense, 'id'>) => void;
  updateExpense: (id: string, patch: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;
  updateUser: (patch: Partial<UserProfile>) => void;
  updatePreferences: (patch: Partial<Preferences>) => void;
  ledger: LedgerRow[];
  partyBalances: { partyId: string; name: string; type: string; debit: number; credit: number; balance: number }[];
}

const StoreContext = createContext<StoreValue | null>(null);

let idCounter = 1000;
const nextId = (prefix: string) => `${prefix}${++idCounter}`;

const initialItems: Item[] = [
  { id: 'it1', name: 'Mackerel', sku: 'GRC-001', unit: 'Box', purchasePrice: 240, salePrice: 310, gstRate: 5, stock: 42, reorderLevel: 15 },
  { id: 'it2', name: 'Crab', sku: 'GRC-002', unit: 'Box', purchasePrice: 820, salePrice: 1050, gstRate: 5, stock: 18, reorderLevel: 10 },
  { id: 'it3', name: 'Cod', sku: 'OIL-010', unit: 'Box', purchasePrice: 145, salePrice: 185, gstRate: 5, stock: 8, reorderLevel: 12 },
  { id: 'it4', name: 'Salmon', sku: 'DAL-021', unit: 'Box', purchasePrice: 130, salePrice: 165, gstRate: 0, stock: 60, reorderLevel: 20 },
  { id: 'it5', name: 'Tuna', sku: 'GRC-003', unit: 'Box', purchasePrice: 44, salePrice: 54, gstRate: 5, stock: 5, reorderLevel: 15 },
  { id: 'it6', name: 'King fish', sku: 'BEV-110', unit: 'Box', purchasePrice: 220, salePrice: 280, gstRate: 5, stock: 25, reorderLevel: 10 },
  { id: 'it7', name: 'Squid', sku: 'HSH-301', unit: 'Box', purchasePrice: 180, salePrice: 235, gstRate: 18, stock: 14, reorderLevel: 8 },
  { id: 'it8', name: 'Prawns', sku: 'SNK-401', unit: 'Box', purchasePrice: 320, salePrice: 420, gstRate: 18, stock: 3, reorderLevel: 10 },
];

const initialParties: Party[] = [
  { id: 'c1', name: 'Sharma Traders', type: 'Customer', city: 'Mumbai', phone: '+91 98200 11234', email: 'accounts@sharma.co.in', gstin: '27ABCDE1234F1Z5' },
  { id: 'c2', name: 'Mehta Electronics', type: 'Customer', city: 'Pune', phone: '+91 98700 55678', email: 'billing@mehta.in', gstin: '27XYZAB5678C1Z2' },
  { id: 'c3', name: 'Iyer & Sons', type: 'Customer', city: 'Chennai', phone: '+91 98400 99100', email: 'iyerandsons@gmail.com', gstin: '33IYERS0987K1Z1' },
  { id: 'c4', name: 'Verma Exports', type: 'Customer', city: 'Surat', phone: '+91 97100 44556', email: 'exports@verma.in', gstin: '24VERMA4567D1Z9' },
  { id: 'c5', name: 'Joshi Retail', type: 'Customer', city: 'Nashik', phone: '+91 96500 77882', email: 'joshi.retail@yahoo.in', gstin: '27JOSHI7890E1Z3' },
  { id: 's1', name: 'Gupta Suppliers', type: 'Supplier', city: 'Delhi', phone: '+91 99100 31234', email: 'orders@guptasupply.in', gstin: '07GUPTA1111F1Z7' },
  { id: 's2', name: 'Patel Wholesale', type: 'Supplier', city: 'Ahmedabad', phone: '+91 98250 66789', email: 'sales@patelwh.in', gstin: '24PATEL2222G1Z4' },
  { id: 's3', name: 'Nair Logistics', type: 'Supplier', city: 'Kochi', phone: '+91 98470 55443', email: 'hello@nairlog.in', gstin: '32NAIRL3333H1Z8' },
  { id: 's4', name: 'Kapoor Industries', type: 'Supplier', city: 'Ludhiana', phone: '+91 98150 33221', email: 'purchase@kapoorind.in', gstin: '03KAPOO4444I1Z6' },
];

const initialExpenses: Expense[] = [
  { id: 'e1', date: '2026-10-15', category: 'Rent', description: 'Shop rent October', amount: 18000, mode: 'Bank' },
  { id: 'e2', date: '2026-10-15', category: 'Utilities', description: 'Electricity bill', amount: 4200, mode: 'UPI' },
  { id: 'e3', date: '2026-10-14', category: 'Salaries', description: 'Staff salary', amount: 42000, mode: 'Bank' },
  { id: 'e4', date: '2026-10-12', category: 'Transport', description: 'Delivery - Nair', amount: 4200, mode: 'Cash' },
  { id: 'e5', date: '2026-10-10', category: 'Marketing', description: 'Festival banner print', amount: 3500, mode: 'UPI' },
];

const defaultUser: UserProfile = {
  name: 'Ansar',
  email: 'Ansar@karvex.in',
  phone: '+91 98300 12345',
  company: 'AFT Malpe',
  role: 'Owner',
  gstin: '27ABCDE1234F1Z5',
  city: 'Malpe',
  avatarInitials: 'A',
};

const defaultPrefs: Preferences = {
  currency: 'INR',
  gstEnabled: true,
  lowStockAlerts: true,
  emailNotifications: true,
  compactMode: false,
  fiscalYearStart: '04-01',
};

function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>(initialItems);
  const [parties, setParties] = useState<Party[]>(initialParties);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>(initialExpenses);
  const [user, setUser] = useState<UserProfile>(() => loadPersisted('bkh_user', defaultUser));
  const [preferences, setPreferences] = useState<Preferences>(() => loadPersisted('bkh_prefs', defaultPrefs));

  const persistUser = (u: UserProfile) => { setUser(u); localStorage.setItem('bkh_user', JSON.stringify(u)); };
  const persistPrefs = (p: Preferences) => { setPreferences(p); localStorage.setItem('bkh_prefs', JSON.stringify(p)); };

  const addVoucher: StoreValue['addVoucher'] = (v) => {
    const number =
      v.kind === 'Sale'
        ? `INV-2026-${104 + vouchers.filter((x) => x.kind === 'Sale').length}`
        : `PO-2026-${80 + vouchers.filter((x) => x.kind === 'Purchase').length}`;
    setVouchers((prev) => [{ ...v, id: nextId('v'), number }, ...prev]);
    setItems((prev) =>
      prev.map((it) => {
        const line = v.lines.find((l) => l.itemId === it.id);
        if (!line) return it;
        const delta = v.kind === 'Sale' ? -line.qty : line.qty;
        return { ...it, stock: it.stock + delta };
      }),
    );
  };

  const deleteVoucher: StoreValue['deleteVoucher'] = (id) =>
    setVouchers((prev) => prev.filter((v) => v.id !== id));

  const setVoucherStatus: StoreValue['setVoucherStatus'] = (id, status) =>
    setVouchers((prev) => prev.map((v) => (v.id === id ? { ...v, status } : v)));

  const addItem: StoreValue['addItem'] = (i) =>
    setItems((prev) => [...prev, { ...i, id: nextId('it') }]);
  const updateItem: StoreValue['updateItem'] = (id, patch) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const deleteItem: StoreValue['deleteItem'] = (id) =>
    setItems((prev) => prev.filter((it) => it.id !== id));

  const addParty: StoreValue['addParty'] = (p) =>
    setParties((prev) => [...prev, { ...p, id: nextId('p') }]);
  const updateParty: StoreValue['updateParty'] = (id, patch) =>
    setParties((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const deleteParty: StoreValue['deleteParty'] = (id) =>
    setParties((prev) => prev.filter((p) => p.id !== id));

  const addExpense: StoreValue['addExpense'] = (e) =>
    setExpenses((prev) => [{ ...e, id: nextId('e') }, ...prev]);
  const updateExpense: StoreValue['updateExpense'] = (id, patch) =>
    setExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const deleteExpense: StoreValue['deleteExpense'] = (id) =>
    setExpenses((prev) => prev.filter((e) => e.id !== id));

  const updateUser: StoreValue['updateUser'] = (patch) => {
    const next = { ...user, ...patch };
    if (patch.name) {
      const parts = patch.name.trim().split(/\s+/);
      next.avatarInitials = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || user.avatarInitials;
    }
    persistUser(next);
  };
  const updatePreferences: StoreValue['updatePreferences'] = (patch) =>
    persistPrefs({ ...preferences, ...patch });

  const ledger = useMemo<LedgerRow[]>(() => {
    const rows: Omit<LedgerRow, 'running'>[] = [];
    vouchers.forEach((v) => {
      v.lines.forEach((l) => {
        const base = l.qty * l.price;
        const lineDisc = (base * l.discount) / 100;
        const taxable = base - lineDisc;
        rows.push({
          id: `${v.id}-${l.itemId}`,
          date: v.date,
          account: v.partyName,
          description: `${v.number} — ${l.name} ×${l.qty}`,
          debit: v.kind === 'Purchase' ? taxable : 0,
          credit: v.kind === 'Sale' ? taxable : 0,
        });
      });
    });
    expenses.forEach((e) =>
      rows.push({
        id: e.id,
        date: e.date,
        account: e.category,
        description: e.description,
        debit: e.amount,
        credit: 0,
      }),
    );
    rows.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return rows.map((r) => {
      running += r.credit - r.debit;
      return { ...r, running };
    });
  }, [vouchers, expenses]);

  const partyBalances = useMemo(() => {
    return parties.map((p) => {
      let debit = 0;
      let credit = 0;
      vouchers
        .filter((v) => v.partyId === p.id)
        .forEach((v) => {
          if (v.status === 'Paid') return;
          if (v.kind === 'Sale') credit += v.total;
          else debit += v.total;
        });
      return {
        partyId: p.id,
        name: p.name,
        type: p.type,
        debit,
        credit,
        balance: p.type === 'Customer' ? credit - debit : debit - credit,
      };
    });
  }, [parties, vouchers]);

  const value: StoreValue = {
    items,
    parties,
    vouchers,
    expenses,
    user,
    preferences,
    addVoucher,
    deleteVoucher,
    setVoucherStatus,
    addItem,
    updateItem,
    deleteItem,
    addParty,
    updateParty,
    deleteParty,
    addExpense,
    updateExpense,
    deleteExpense,
    updateUser,
    updatePreferences,
    ledger,
    partyBalances,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
}
