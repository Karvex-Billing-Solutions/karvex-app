// Supabase data access: loads a business's records and saves changes.
// Column names are snake_case in the database and camelCase in the app; the mappers below convert.
import type { Company, Data, Expense, Item, Party, Payment, PaymentInput, SaleLine, Voucher, VoucherInput } from '@/store/StoreContext';
import { supabase } from './supabase';

type Row = Record<string, unknown>;

const db = () => {
  if (!supabase) throw new Error('Online storage is not configured');
  return supabase;
};

const n = (v: unknown): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** Turns a database error into a message a shop owner can act on. */
export function friendlyError(err: { code?: string; message?: string } | null | undefined): string {
  if (!err) return 'Something went wrong. Please try again.';
  const msg = err.message ?? '';
  if (err.code === '23503') return 'This is used on saved bills or payments, so it cannot be deleted.';
  if (err.code === '23505') {
    if (msg.includes('items_name')) return 'An item with this name already exists.';
    if (msg.includes('parties_name')) return 'A party with this name already exists.';
    return 'This record already exists.';
  }
  if (err.code === '23514') return 'Some values are not allowed. Check amounts and quantities.';
  if (err.code === 'PGRST116') return 'This record no longer exists, or you do not have permission to change it.';
  if (err.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return msg.startsWith('You do not have') ? msg : 'You do not have permission to do this.';
  }
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Cannot reach the server. Check your internet connection.';
  // Messages raised by our own database functions are already written for users.
  return msg || 'Something went wrong. Please try again.';
}

function check<T>(res: { data: T; error: { code?: string; message?: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error));
  return res.data;
}

/** Reads every row of a table for one business, 1000 rows per request. */
async function fetchAll(table: string, businessId: string, order: string): Promise<Row[]> {
  const out: Row[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const rows = check(await db().from(table).select('*').eq('business_id', businessId).order(order).order('id').range(from, from + page - 1)) as Row[];
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

/* ---------- database → app ---------- */

const toItem = (r: Row): Item => ({
  id: s(r.id), name: s(r.name), sku: s(r.sku), hsn: s(r.hsn), unit: s(r.unit),
  purchasePrice: n(r.purchase_price), salePrice: n(r.sale_price), gstRate: n(r.gst_rate),
  stock: n(r.stock), reorderLevel: n(r.reorder_level),
});

const toParty = (r: Row): Party => ({
  id: s(r.id), name: s(r.name), type: r.type as Party['type'], phone: s(r.phone), email: s(r.email),
  gstin: s(r.gstin), address: s(r.address), city: s(r.city), state: s(r.state), openingBalance: n(r.opening_balance),
});

const toLine = (r: Row): SaleLine => ({
  itemId: s(r.item_id), name: s(r.name), hsn: s(r.hsn), unit: s(r.unit), qty: n(r.qty), price: n(r.price),
  gstRate: n(r.gst_rate), discount: n(r.discount), cost: n(r.cost),
});

const toVoucher = (r: Row, lines: SaleLine[]): Voucher => ({
  id: s(r.id), number: s(r.number), kind: r.kind as Voucher['kind'], partyId: s(r.party_id), partyName: s(r.party_name),
  date: s(r.date), dueDate: s(r.due_date), placeOfSupply: s(r.place_of_supply), interState: Boolean(r.inter_state),
  vehicleNumber: s(r.vehicle_number), boxes: n(r.boxes), notes: s(r.notes), lines,
  subtotal: n(r.subtotal), discount: n(r.discount), taxable: n(r.taxable), gst: n(r.gst), roundOff: n(r.round_off),
  total: n(r.total), createdAt: s(r.created_at),
});

const toPayment = (r: Row): Payment => ({
  id: s(r.id), kind: r.kind as Payment['kind'], partyId: s(r.party_id), partyName: s(r.party_name), date: s(r.date),
  amount: n(r.amount), mode: r.mode as Payment['mode'], reference: s(r.reference), note: s(r.note),
  voucherId: s(r.voucher_id), auto: Boolean(r.auto),
});

const toExpense = (r: Row): Expense => ({
  id: s(r.id), date: s(r.date), category: s(r.category), description: s(r.description), amount: n(r.amount),
  mode: r.mode as Expense['mode'],
});

const toCompany = (r: Row): Company => ({
  name: s(r.name), gstin: s(r.gstin), address: s(r.address), city: s(r.city), state: s(r.state), pincode: s(r.pincode),
  phone: s(r.phone), email: s(r.email), bankName: s(r.bank_name), accountNumber: s(r.account_number), ifsc: s(r.ifsc),
  upiId: s(r.upi_id), terms: s(r.terms), salePrefix: s(r.sale_prefix), purchasePrefix: s(r.purchase_prefix),
});

export async function loadBusinessData(businessId: string): Promise<Data> {
  const [biz, items, parties, vouchers, lines, payments, expenses] = await Promise.all([
    db().from('businesses').select('*').eq('id', businessId).single(),
    fetchAll('items', businessId, 'name'),
    fetchAll('parties', businessId, 'name'),
    fetchAll('vouchers', businessId, 'date'),
    fetchAll('voucher_lines', businessId, 'line_no'),
    fetchAll('payments', businessId, 'date'),
    fetchAll('expenses', businessId, 'date'),
  ]);
  const company = toCompany(check(biz) as Row);
  const linesBy = new Map<string, SaleLine[]>();
  lines.forEach((l) => {
    const key = s(l.voucher_id);
    linesBy.set(key, [...(linesBy.get(key) ?? []), toLine(l)]);
  });
  return {
    company,
    items: items.map(toItem),
    parties: parties.map(toParty),
    // Newest first, like the browser-only version.
    vouchers: vouchers.map((v) => toVoucher(v, linesBy.get(s(v.id)) ?? [])).reverse(),
    payments: payments.map(toPayment).reverse(),
    expenses: expenses.map(toExpense).reverse(),
  };
}

/* ---------- app → database ---------- */

export async function saveVoucherRemote(businessId: string, editId: string | undefined, input: VoucherInput): Promise<{ id: string; number: string }> {
  const payload = {
    kind: input.kind,
    number: input.number,
    party_name: input.partyName,
    date: input.date,
    due_date: input.dueDate,
    place_of_supply: input.placeOfSupply,
    vehicle_number: input.vehicleNumber,
    boxes: input.boxes || 0,
    notes: input.notes,
    paid_now: input.paidNow || 0,
    pay_mode: input.payMode,
    lines: input.lines.map((l) => ({
      item_id: l.itemId, qty: l.qty, price: l.price, discount: l.discount, gst_rate: l.gstRate, hsn: l.hsn, unit: l.unit,
    })),
  };
  return check(await db().rpc('save_voucher', { p_business: businessId, p_id: editId ?? null, p: payload })) as { id: string; number: string };
}

export async function deleteVoucherRemote(businessId: string, id: string): Promise<void> {
  check(await db().rpc('delete_voucher', { p_business: businessId, p_id: id }));
}

export async function savePaymentRemote(businessId: string, editId: string | undefined, input: PaymentInput): Promise<string> {
  const payload = {
    kind: input.kind, party_id: input.partyId, date: input.date, amount: input.amount, mode: input.mode,
    reference: input.reference, note: input.note, voucher_id: input.voucherId || null,
  };
  return check(await db().rpc('save_payment', { p_business: businessId, p_id: editId ?? null, p: payload })) as string;
}

export async function deletePaymentRemote(businessId: string, id: string): Promise<void> {
  check(await db().rpc('delete_payment', { p_business: businessId, p_id: id }));
}

export async function saveItemRemote(businessId: string, editId: string | undefined, it: Omit<Item, 'id'>): Promise<string> {
  const row = {
    business_id: businessId, name: it.name, sku: it.sku, hsn: it.hsn, unit: it.unit, purchase_price: it.purchasePrice,
    sale_price: it.salePrice, gst_rate: it.gstRate, stock: it.stock, reorder_level: it.reorderLevel,
  };
  const q = editId
    ? db().from('items').update(row).eq('id', editId).eq('business_id', businessId).select('id').single()
    : db().from('items').insert(row).select('id').single();
  return s((check(await q) as Row).id);
}

export async function saveEntityRemote(table: 'parties' | 'expenses', businessId: string, editId: string | undefined, row: Row): Promise<string> {
  const full = { ...row, business_id: businessId };
  const q = editId
    ? db().from(table).update(full).eq('id', editId).eq('business_id', businessId).select('id').single()
    : db().from(table).insert(full).select('id').single();
  return s((check(await q) as Row).id);
}

export const partyRow = (p: Omit<Party, 'id'>): Row => ({
  name: p.name, type: p.type, phone: p.phone, email: p.email, gstin: p.gstin, address: p.address, city: p.city,
  state: p.state, opening_balance: p.openingBalance,
});

export const expenseRow = (e: Omit<Expense, 'id'>): Row => ({
  date: e.date, category: e.category, description: e.description, amount: e.amount, mode: e.mode,
});

export async function deleteRowRemote(table: 'items' | 'parties' | 'expenses', businessId: string, id: string): Promise<void> {
  check(await db().from(table).delete().eq('id', id).eq('business_id', businessId));
}

export async function updateCompanyRemote(businessId: string, c: Company): Promise<void> {
  check(await db().from('businesses').update({
    name: c.name, gstin: c.gstin, address: c.address, city: c.city, state: c.state, pincode: c.pincode, phone: c.phone,
    email: c.email, bank_name: c.bankName, account_number: c.accountNumber, ifsc: c.ifsc, upi_id: c.upiId, terms: c.terms,
    sale_prefix: c.salePrefix, purchase_prefix: c.purchasePrefix,
  }).eq('id', businessId));
}

/* ---------- businesses for the signed-in user ---------- */

export interface Membership { businessId: string; name: string; role: 'owner' | 'staff' | 'accountant' }

export async function listMemberships(userId: string): Promise<Membership[]> {
  const rows = check(await db().from('business_members').select('business_id, role, businesses(name)').eq('user_id', userId)) as Row[];
  return rows.map((r) => ({
    businessId: s(r.business_id),
    role: r.role as Membership['role'],
    name: s((r.businesses as Row | null)?.name),
  }));
}

export async function createBusiness(name: string): Promise<string> {
  return check(await db().rpc('create_business', { p_name: name })) as string;
}
