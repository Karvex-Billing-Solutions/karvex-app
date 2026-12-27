// Every call to the database goes through here. Responses are validated with zod, so a changed or
// unexpected response fails loudly instead of showing wrong numbers.
import { z } from 'zod';
import { db } from './supabase';
import type {
  BillDetail, BillRow, Company, Expense, ExpenseForm, InviteRole, Item, ItemForm, Membership, Page, PartyForm, PartyWithBalance,
  Payment, PaymentInput, PnL, Profile, VoucherInput, VoucherKind,
} from './types';

/* ---------------------------------------------------------------- */
/* Errors                                                            */
/* ---------------------------------------------------------------- */

/** An error whose message is safe and useful to show to the person using the app. */
export class ApiError extends Error {
  constructor(message: string, readonly code = '', readonly sessionExpired = false) {
    super(message);
    this.name = 'ApiError';
  }
}

export const SESSION_EXPIRED_EVENT = 'karvex:session-expired';
/** A save was refused because the plan has ended or the account is suspended: re-read the plan state. */
export const LICENSE_REFUSED_EVENT = 'karvex:license-refused';

interface RawError { code?: string; message?: string; status?: number }

/** Turns a database or network error into a message a shop owner can act on. */
export function friendlyError(input: unknown): ApiError {
  if (input instanceof ApiError) return input;
  if (!input) return new ApiError('Something went wrong. Please try again.');
  const err: RawError = typeof input === 'string' ? { message: input } : (input as RawError);
  const msg = err.message ?? '';
  const code = err.code ?? '';
  if (/Failed to fetch|NetworkError|network|Load failed|fetch failed/i.test(msg)) {
    return new ApiError('Cannot reach the server. Check your internet connection and try again.', 'network');
  }
  if (code === 'PGRST301' || code === 'PGRST303' || err.status === 401 || /JWT expired|invalid JWT/i.test(msg)) {
    return new ApiError('Your session has ended. Please sign in again.', code, true);
  }
  const raw = /violates|constraint|duplicate key/i.test(msg); // database wording, not ours
  if (code === '23503') return new ApiError('This is used on saved bills, payments or stock records, so it cannot be deleted.', code);
  if (code === '23505' && raw) {
    if (msg.includes('items_name')) return new ApiError('An item with this name already exists.', code);
    if (msg.includes('parties_name')) return new ApiError('A party with this name already exists.', code);
    return new ApiError('This record already exists.', code);
  }
  if (code === '23514' && raw) return new ApiError('Some values are not allowed. Check amounts, quantities and lengths.', code);
  if (code === 'PGRST116') return new ApiError('This record no longer exists, or you do not have permission to change it.', code);
  if (code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return new ApiError(msg.startsWith('You do not have') ? msg : 'You do not have permission to do this.', code);
  }
  if (code === '22P02' || code === '22003') return new ApiError('Some values are not valid numbers or dates.', code);
  if (code.startsWith('5') || code === '57014') return new ApiError('The server is busy. Please try again in a moment.', code);
  // Deleting a bill whose goods were already sold (or, for a sale, already returned to stock elsewhere).
  const short = /^Cannot (?:cancel|delete) (\S+)\. Not enough stock for (.+): only (\S+) (\S*) available/.exec(msg);
  if (short) {
    return new ApiError(`Cannot delete ${short[1]}: some ${short[2]} from this bill has already been sold (only ${short[3]} ${short[4]} left in stock). Edit the bill instead, or delete those sales first.`, code);
  }
  // Messages raised by our own database functions are already written for people.
  return new ApiError(msg && !raw ? msg : 'Something went wrong. Please try again.', code);
}

function fail(err: RawError | null | undefined): never {
  const e = friendlyError(err);
  if (e.sessionExpired && typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  if (e.code === 'KX402' && typeof window !== 'undefined') window.dispatchEvent(new Event(LICENSE_REFUSED_EVENT));
  throw e;
}

async function run<T>(p: PromiseLike<{ data: T; error: RawError | null; status?: number }>): Promise<T> {
  let res: { data: T; error: RawError | null; status?: number };
  try {
    res = await p;
  } catch (e) {
    fail({ message: e instanceof Error ? e.message : String(e) });
  }
  if (res.error) fail({ ...res.error, status: res.status });
  return res.data;
}

/* ---------------------------------------------------------------- */
/* Parsing                                                           */
/* ---------------------------------------------------------------- */

const toCamel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function camelize(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(camelize);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [toCamel(k), camelize(x)]));
  }
  return v;
}

function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(camelize(data));
  if (!r.success) {
    console.error('Unexpected response', r.error.issues);
    throw new ApiError('The server sent an unexpected response. Please refresh the page.', 'schema');
  }
  return r.data;
}

const num = z.coerce.number();
const text = z.string().nullish().transform((v) => v ?? '');
const productSchema = z.enum(['suite', 'shop']).catch('suite');
const mode = z.enum(['Cash', 'UPI', 'Bank', 'Cheque']);

const companySchema = z.object({
  name: text, gstin: text, address: text, city: text, state: text, pincode: text, phone: text, email: text,
  bankName: text, accountNumber: text, ifsc: text, upiId: text, terms: text, salePrefix: text, purchasePrefix: text,
  logo: text, updatedAt: text, teamEnabled: z.boolean().default(false),
});

const itemSchema = z.object({
  id: z.string(), name: text, sku: text, hsn: text, unit: text, purchasePrice: num, salePrice: num, gstRate: num,
  stock: num, reorderLevel: num, updatedAt: text,
});

const partySchema = z.object({
  id: z.string(), name: text, type: z.enum(['Customer', 'Supplier']), phone: text, email: text, gstin: text, address: text,
  city: text, state: text, openingBalance: num, updatedAt: text, billed: num.default(0), paid: num.default(0), balance: num.default(0),
  credited: num.default(0),
});

const billRowSchema = z.object({
  id: z.string(), kind: z.enum(['Sale', 'Purchase']), number: text, partyId: z.string(), partyName: text, date: z.string(),
  dueDate: text, placeOfSupply: text, interState: z.boolean(), vehicleNumber: text, boxes: num, notes: text,
  subtotal: num, discount: num, taxable: num, gst: num, cgst: num, sgst: num, igst: num, roundOff: num, total: num,
  recordStatus: z.enum(['Active', 'Cancelled']), cancelReason: text, createdAt: text, paid: num, balance: num,
  status: z.enum(['Paid', 'Partial', 'Unpaid', 'Overdue', 'Cancelled']), credited: num.default(0),
});

const lineSchema = z.object({
  itemId: z.string().nullable().transform((v) => v ?? ''), name: text, hsn: text, unit: text, qty: num, price: num, discount: num, gstRate: num, cost: num,
  taxable: num, tax: num, amount: num,
});

const billDetailSchema = billRowSchema.extend({
  lines: z.array(lineSchema),
  autoPayment: z.object({ amount: num, mode }).nullable(),
  otherPaid: num,
});

const paymentSchema = z.object({
  id: z.string(), kind: z.enum(['In', 'Out']), partyId: z.string(), partyName: text, date: z.string(), amount: num, mode,
  reference: text, note: text, voucherId: text, auto: z.boolean(), billNumber: text,
});

const expenseSchema = z.object({ id: z.string(), date: z.string(), category: text, description: text, amount: num, mode });

const pnlSchema = z.object({
  revenue: num, cogs: num, grossProfit: num, operatingExpenses: num, netProfit: num, purchases: num, gstOut: num, gstIn: num,
  salesTotal: num, salesCount: num, purchaseCount: num, expenseCount: num,
});

const rpc = (fn: string, args: Record<string, unknown>) => run(db().rpc(fn, args));

/* ---------------------------------------------------------------- */
/* Account and business                                              */
/* ---------------------------------------------------------------- */

export async function listMemberships(userId: string): Promise<Membership[]> {
  const rows = await run(db().from('business_members').select('business_id, role, businesses(name, product)').eq('user_id', userId));
  return parse(z.array(z.object({
    businessId: z.string(), role: z.enum(['owner', 'staff', 'accountant', 'counter']),
    businesses: z.object({ name: text, product: productSchema }).nullable(),
  })), rows).map((r) => ({ businessId: r.businessId, role: r.role, name: r.businesses?.name ?? '', product: r.businesses?.product ?? 'suite' }));
}

/** Creates the signed-in user's business on this website's product (KARVEX or KARVEX Shop). */
export async function createBusiness(name: string, product: 'suite' | 'shop' = 'suite'): Promise<string> {
  return parse(z.string(), await rpc('create_business', { p_name: name, p_product: product }));
}

/* Members and invitations (owner), and answering an invitation (invited person). */

const inviteRole = z.enum(['staff', 'accountant']);
const memberSchema = z.object({
  userId: z.string(), email: text, name: text, role: z.enum(['owner', 'staff', 'accountant', 'counter']), joinedAt: z.string(),
});
const invitationSchema = z.object({ id: z.string(), email: text, role: inviteRole, expiresAt: z.string(), expired: z.boolean(),
  declinedAt: z.string().nullish().transform((v) => v ?? null) });
const myInvitationSchema = z.object({ id: z.string(), businessName: text, role: inviteRole, expiresAt: z.string() });
export type Member = z.infer<typeof memberSchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type MyInvitation = z.infer<typeof myInvitationSchema>;

export async function listMembers(businessId: string): Promise<{ members: Member[]; invitations: Invitation[] }> {
  return parse(z.object({ members: z.array(memberSchema), invitations: z.array(invitationSchema) }), await rpc('list_members', { p_business: businessId }));
}

/** Creates the invitation, or renews an open one for the same address. */
export async function inviteMember(businessId: string, email: string, role: InviteRole): Promise<Invitation> {
  return parse(invitationSchema, await rpc('invite_member', { p_business: businessId, p_email: email, p_role: role }));
}

export async function cancelInvitation(businessId: string, id: string): Promise<void> {
  await rpc('cancel_invitation', { p_business: businessId, p_id: id });
}

export async function setMemberRole(businessId: string, userId: string, role: InviteRole): Promise<void> {
  await rpc('set_member_role', { p_business: businessId, p_user: userId, p_role: role });
}

export async function removeMember(businessId: string, userId: string): Promise<void> {
  await rpc('remove_member', { p_business: businessId, p_user: userId });
}

/** Open invitations for the signed-in person's email address. */
export async function myInvitations(): Promise<MyInvitation[]> {
  let data: unknown;
  try { data = await rpc('my_invitations', {}); }
  catch (e) {
    // The database does not have invitations yet (app released before the migration): sign-in goes on as before.
    if (e instanceof ApiError && e.code === 'PGRST202') return [];
    throw e;
  }
  return parse(z.array(myInvitationSchema), data);
}

/** Joins (returns the business id) or declines (returns null). */
export async function respondInvitation(id: string, accept: boolean): Promise<string | null> {
  return parse(z.string().nullable(), await rpc('respond_invitation', { p_id: id, p_accept: accept }));
}

export async function getCompany(businessId: string): Promise<Company> {
  return parse(companySchema, await run(db().from('businesses').select('*').eq('id', businessId).single()));
}

/** Saves business details. Refused if someone else saved them since they were loaded. */
export async function updateCompany(businessId: string, c: Company): Promise<Company> {
  const data = await run(db().from('businesses').update({
    name: c.name, gstin: c.gstin, address: c.address, city: c.city, state: c.state, pincode: c.pincode, phone: c.phone,
    email: c.email, bank_name: c.bankName, account_number: c.accountNumber, ifsc: c.ifsc, upi_id: c.upiId, terms: c.terms,
    sale_prefix: c.salePrefix, purchase_prefix: c.purchasePrefix, logo: c.logo,
  }).eq('id', businessId).eq('updated_at', c.updatedAt).select('*').maybeSingle());
  if (!data) throw new ApiError('These details were changed by someone else, or you cannot edit them. Discard your changes to see the latest.');
  return parse(companySchema, data);
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const data = await run(db().from('profiles').select('name, phone, city').eq('user_id', userId).maybeSingle());
  return data ? parse(z.object({ name: text, phone: text, city: text }), data) : null;
}

export async function saveProfile(p: Profile): Promise<void> {
  await run(db().from('profiles').upsert({ name: p.name, phone: p.phone, city: p.city }, { onConflict: 'user_id' }));
}

/* ---------------------------------------------------------------- */
/* Bills                                                             */
/* ---------------------------------------------------------------- */

export interface BillList extends Page<BillRow> {
  activeCount: number;
  any: boolean;
  totals: { taxable: number; gst: number; total: number; paid: number; due: number; boxes: number };
}

export interface BillQuery { kind: VoucherKind; search?: string; status?: string; from?: string; to?: string; limit?: number; offset?: number }

export async function listBills(businessId: string, q: BillQuery): Promise<BillList> {
  const data = await rpc('list_bills', {
    p_business: businessId, p_kind: q.kind, p_search: q.search ?? '', p_status: q.status ?? 'All',
    p_from: q.from || null, p_to: q.to || null, p_limit: q.limit ?? 50, p_offset: q.offset ?? 0,
  });
  return parse(z.object({
    rows: z.array(billRowSchema), count: num, activeCount: num, any: z.boolean(),
    totals: z.object({ taxable: num, gst: num, total: num, paid: num, due: num, boxes: num }),
  }), data);
}

/** Every bill matching a query, page by page (for exports and reports). */
export async function listAllBills(businessId: string, q: Omit<BillQuery, 'limit' | 'offset'>): Promise<BillRow[]> {
  const out: BillRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await listBills(businessId, { ...q, limit: 500, offset });
    out.push(...page.rows);
    if (page.rows.length < 500 || out.length >= 20000) return out;
  }
}

export async function getBill(businessId: string, id: string): Promise<BillDetail> {
  const data = await rpc('get_bill', { p_business: businessId, p_id: id });
  if (!data) throw new ApiError('This bill no longer exists.');
  return parse(billDetailSchema, data);
}

export async function openBills(businessId: string, partyId: string, include?: string) {
  return parse(z.array(z.object({ id: z.string(), number: text, date: z.string(), total: num, balance: num, status: text })),
    await rpc('open_bills', { p_business: businessId, p_party: partyId, p_include: include || null }));
}

export async function saveVoucher(businessId: string, editId: string | undefined, input: VoucherInput, key: string) {
  const payload = {
    idempotency_key: key, kind: input.kind, number: input.number, party_name: input.partyName, date: input.date,
    due_date: input.dueDate, place_of_supply: input.placeOfSupply, vehicle_number: input.vehicleNumber, boxes: input.boxes || 0,
    notes: input.notes, paid_now: input.paidNow || 0, pay_mode: input.payMode,
    lines: input.lines.map((l) => ({ item_id: l.itemId, qty: l.qty, price: l.price, discount: l.discount, gst_rate: l.gstRate, hsn: l.hsn, unit: l.unit })),
  };
  return parse(z.object({ id: z.string(), number: z.string() }), await rpc('save_voucher', { p_business: businessId, p_id: editId ?? null, p: payload }));
}

export async function cancelVoucher(businessId: string, id: string, reason: string): Promise<void> {
  await rpc('cancel_voucher', { p_business: businessId, p_id: id, p_reason: reason });
}

/* ---------------------------------------------------------------- */
/* Payments and expenses                                             */
/* ---------------------------------------------------------------- */

export interface PaymentList extends Page<Payment> { total: number; thisMonth: number }

export async function listPayments(businessId: string, kind: 'In' | 'Out', search: string, limit = 50, offset = 0): Promise<PaymentList> {
  return parse(z.object({ rows: z.array(paymentSchema), count: num, total: num, thisMonth: num }),
    await rpc('list_payments', { p_business: businessId, p_kind: kind, p_search: search, p_limit: limit, p_offset: offset }));
}

export async function savePayment(businessId: string, editId: string | undefined, input: PaymentInput, key: string): Promise<string> {
  const payload = {
    idempotency_key: key, kind: input.kind, party_id: input.partyId, date: input.date, amount: input.amount, mode: input.mode,
    reference: input.reference, note: input.note, voucher_id: input.voucherId || null,
  };
  return parse(z.string(), await rpc('save_payment', { p_business: businessId, p_id: editId ?? null, p: payload }));
}

export async function cancelPayment(businessId: string, id: string, reason: string): Promise<void> {
  await rpc('cancel_payment', { p_business: businessId, p_id: id, p_reason: reason });
}

export interface ExpenseList extends Page<Expense> { total: number; allTotal: number; byCategory: { category: string; total: number }[] }

export async function listExpenses(businessId: string, q: { category?: string; from?: string; to?: string; limit?: number; offset?: number }): Promise<ExpenseList> {
  return parse(z.object({
    rows: z.array(expenseSchema), count: num, total: num, allTotal: num,
    byCategory: z.array(z.object({ category: text, total: num })),
  }), await rpc('list_expenses', {
    p_business: businessId, p_category: q.category ?? 'All', p_from: q.from || null, p_to: q.to || null,
    p_limit: q.limit ?? 50, p_offset: q.offset ?? 0,
  }));
}

export async function listAllExpenses(businessId: string, q: { category?: string; from?: string; to?: string }): Promise<Expense[]> {
  const out: Expense[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await listExpenses(businessId, { ...q, limit: 500, offset });
    out.push(...page.rows);
    if (page.rows.length < 500 || out.length >= 20000) return out;
  }
}

export async function saveExpense(businessId: string, editId: string | undefined, e: ExpenseForm, key: string): Promise<string> {
  return parse(z.string(), await rpc('save_expense', {
    p_business: businessId, p_id: editId ?? null,
    p: { idempotency_key: key, date: e.date, category: e.category, description: e.description, amount: e.amount, mode: e.mode },
  }));
}

export async function cancelExpense(businessId: string, id: string, reason: string): Promise<void> {
  await rpc('cancel_expense', { p_business: businessId, p_id: id, p_reason: reason });
}

/* ---------------------------------------------------------------- */
/* Items and stock                                                   */
/* ---------------------------------------------------------------- */

export interface ItemList extends Page<Item> {
  filteredValue: number; allCount: number; allValue: number; lowCount: number;
  low: { id: string; name: string; stock: number; unit: string }[];
}

export async function listItems(businessId: string, search: string, limit = 50, offset = 0): Promise<ItemList> {
  return parse(z.object({
    rows: z.array(itemSchema), count: num, filteredValue: num, allCount: num, allValue: num, lowCount: num,
    low: z.array(z.object({ id: z.string(), name: text, stock: num, unit: text })),
  }), await rpc('list_items', { p_business: businessId, p_search: search, p_limit: limit, p_offset: offset }));
}

/** All items, lean, for pickers on bills (master data, not history). */
export async function itemOptions(businessId: string): Promise<Item[]> {
  const out: Item[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = (await run(db().from('items').select('id, name, sku, hsn, unit, purchase_price, sale_price, gst_rate, stock, reorder_level, updated_at')
      .eq('business_id', businessId).order('name').order('id').range(from, from + 999))) ?? [];
    out.push(...parse(z.array(itemSchema), rows));
    if (rows.length < 1000) return out;
  }
}

const itemRow = (it: ItemForm) => ({
  name: it.name, sku: it.sku, hsn: it.hsn, unit: it.unit, purchase_price: it.purchasePrice, sale_price: it.salePrice,
  gst_rate: it.gstRate, reorder_level: it.reorderLevel,
});

/** Creates an item (with its opening stock) or edits one. Stock is never written here after creation. */
export async function saveItem(businessId: string, editId: string | undefined, it: ItemForm, expectedUpdatedAt?: string): Promise<string> {
  if (!editId) {
    const data = await run(db().from('items').insert({ ...itemRow(it), business_id: businessId, stock: it.stock }).select('id').single());
    return parse(z.object({ id: z.string() }), data).id;
  }
  let q = db().from('items').update(itemRow(it)).eq('id', editId).eq('business_id', businessId);
  if (expectedUpdatedAt) q = q.eq('updated_at', expectedUpdatedAt);
  const data = await run(q.select('id').maybeSingle());
  if (!data) throw new ApiError('This item was changed by someone else, or no longer exists. Close the form and open it again.');
  return editId;
}

export async function deleteItem(businessId: string, id: string): Promise<void> {
  await run(db().from('items').delete().eq('id', id).eq('business_id', businessId));
}

export async function adjustStock(businessId: string, itemId: string, change: number, reason: string, key: string) {
  return parse(z.object({ itemId: z.string(), stock: num }),
    await rpc('adjust_stock', { p_business: businessId, p_item: itemId, p_change: change, p_reason: reason, p_key: key }));
}

export interface StockMovement { id: string; change: number; balanceAfter: number; kind: string; reason: string; createdAt: string }

export async function stockMovements(businessId: string, itemId: string, limit = 20): Promise<StockMovement[]> {
  const rows = await run(db().from('stock_movements').select('id, change, balance_after, kind, reason, created_at')
    .eq('business_id', businessId).eq('item_id', itemId).order('created_at', { ascending: false }).limit(limit));
  return parse(z.array(z.object({ id: z.string(), change: num, balanceAfter: num, kind: text, reason: text, createdAt: text })), rows);
}

/* ---------------------------------------------------------------- */
/* Parties                                                           */
/* ---------------------------------------------------------------- */

export async function listParties(businessId: string, q: { type?: 'Customer' | 'Supplier'; search?: string; sort?: 'name' | 'balance'; limit?: number; offset?: number }): Promise<Page<PartyWithBalance>> {
  return parse(z.object({ rows: z.array(partySchema), count: num }), await rpc('list_parties', {
    p_business: businessId, p_type: q.type ?? null, p_search: q.search ?? '', p_sort: q.sort ?? 'name',
    p_limit: q.limit ?? 50, p_offset: q.offset ?? 0,
  }));
}

export async function listAllParties(businessId: string, q: { type?: 'Customer' | 'Supplier'; search?: string; sort?: 'name' | 'balance' }): Promise<PartyWithBalance[]> {
  const out: PartyWithBalance[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await listParties(businessId, { ...q, limit: 500, offset });
    out.push(...page.rows);
    if (page.rows.length < 500 || out.length >= 20000) return out;
  }
}

/** All parties, lean, for pickers. */
export async function partyOptions(businessId: string) {
  const out: { id: string; name: string; type: 'Customer' | 'Supplier'; state: string; city: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = (await run(db().from('parties').select('id, name, type, state, city').eq('business_id', businessId)
      .order('name').order('id').range(from, from + 999))) ?? [];
    out.push(...parse(z.array(z.object({ id: z.string(), name: text, type: z.enum(['Customer', 'Supplier']), state: text, city: text })), rows));
    if (rows.length < 1000) return out;
  }
}

export async function getParty(businessId: string, id: string): Promise<PartyWithBalance | null> {
  const data = await run(db().from('party_balance_rows').select('id, name, type, phone, email, gstin, address, city, state, opening_balance, updated_at, billed, paid, balance')
    .eq('business_id', businessId).eq('id', id).maybeSingle());
  return data ? parse(partySchema, data) : null;
}

const partyRow = (p: PartyForm) => ({
  name: p.name, type: p.type, phone: p.phone, email: p.email, gstin: p.gstin, address: p.address, city: p.city,
  state: p.state, opening_balance: p.openingBalance,
});

export async function saveParty(businessId: string, editId: string | undefined, p: PartyForm, expectedUpdatedAt?: string): Promise<string> {
  if (!editId) {
    return parse(z.object({ id: z.string() }), await run(db().from('parties').insert({ ...partyRow(p), business_id: businessId }).select('id').single())).id;
  }
  let q = db().from('parties').update(partyRow(p)).eq('id', editId).eq('business_id', businessId);
  if (expectedUpdatedAt) q = q.eq('updated_at', expectedUpdatedAt);
  const data = await run(q.select('id').maybeSingle());
  if (!data) throw new ApiError('This party was changed by someone else, or no longer exists. Close the form and open it again.');
  return editId;
}

export async function deleteParty(businessId: string, id: string): Promise<void> {
  await run(db().from('parties').delete().eq('id', id).eq('business_id', businessId));
}

export interface BalancesSummary { receivable: number; payable: number; customersOwing: number; suppliersOwed: number }
const balancesSchema = z.object({ receivable: num, payable: num, customersOwing: num, suppliersOwed: num });

export async function balancesSummary(businessId: string): Promise<BalancesSummary> {
  return parse(balancesSchema, await rpc('balances_summary', { p_business: businessId }));
}

export interface StatementRow { key: string; date: string; type: string; ref: string; bill: number; paid: number; balance: number }
export interface StatementPage {
  /** The party's opening balance. */
  opening: number;
  /** Balance just before the first row of this page. */
  pageOpening: number;
  /** Balance after the last row of the whole statement. */
  closing: number;
  count: number;
  rows: StatementRow[];
}

const statementSchema = z.object({
  opening: num.nullable().transform((v) => v ?? 0),
  pageOpening: num.nullable().transform((v) => v ?? 0),
  closing: num.nullable().transform((v) => v ?? 0),
  count: num,
  rows: z.array(z.object({ key: z.string(), date: z.string(), type: text, ref: text, bill: num, paid: num, balance: num })),
});

export async function partyStatement(businessId: string, partyId: string, limit = 100, offset = 0): Promise<StatementPage> {
  return parse(statementSchema, await rpc('party_statement', { p_business: businessId, p_party: partyId, p_limit: limit, p_offset: offset }));
}

/** The whole statement, read page by page (for exports). */
export async function partyStatementAll(businessId: string, partyId: string): Promise<StatementPage> {
  const first = await partyStatement(businessId, partyId, 500, 0);
  const rows = [...first.rows];
  while (rows.length < first.count) {
    const next = await partyStatement(businessId, partyId, 500, rows.length);
    if (next.rows.length === 0) break;
    rows.push(...next.rows);
  }
  return { ...first, rows };
}

/* ---------------------------------------------------------------- */
/* Reports and dashboard                                             */
/* ---------------------------------------------------------------- */

export async function pnl(businessId: string, from: string, to: string): Promise<PnL> {
  return parse(pnlSchema, await rpc('pnl', { p_business: businessId, p_from: from, p_to: to }));
}

export async function pnlSeries(businessId: string, from: string, to: string, bucket: 'day' | 'month') {
  return parse(z.array(z.object({ bucket: z.string(), revenue: num, cogs: num, expenses: num })),
    await rpc('pnl_series', { p_business: businessId, p_from: from, p_to: to, p_bucket: bucket }));
}

export interface GstRow { rate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }

export async function gstSummary(businessId: string, kind: VoucherKind, from: string, to: string): Promise<GstRow[]> {
  return parse(z.array(z.object({ rate: num, taxable: num, cgst: num, sgst: num, igst: num, tax: num })),
    await rpc('gst_summary', { p_business: businessId, p_kind: kind, p_from: from, p_to: to }));
}

export interface Dashboard extends BalancesSummary { month: PnL; overdue: number; overdueAmount: number; lowStock: number; isEmpty: boolean }

export async function dashboard(businessId: string): Promise<Dashboard> {
  return parse(balancesSchema.extend({ month: pnlSchema, overdue: num, overdueAmount: num, lowStock: num, isEmpty: z.boolean() }),
    await rpc('dashboard_summary', { p_business: businessId }));
}

export interface Activity {
  id: string; date: string; createdAt: string; party: string;
  category: 'Sale' | 'Purchase' | 'Payment In' | 'Payment Out' | 'Expense';
  detail: string; amount: number; direction: 'in' | 'out' | 'none';
}

export async function recentActivity(businessId: string, limit = 8): Promise<Activity[]> {
  return parse(z.array(z.object({
    id: z.string(), date: z.string(), createdAt: text, party: text,
    category: z.enum(['Sale', 'Purchase', 'Payment In', 'Payment Out', 'Expense']), detail: text, amount: num,
    direction: z.enum(['in', 'out', 'none']),
  })), await rpc('recent_activity', { p_business: businessId, p_limit: limit }));
}

export async function notifications(businessId: string) {
  return parse(z.object({
    overdue: z.array(z.object({ id: z.string(), kind: z.enum(['Sale', 'Purchase']), number: text, partyName: text, balance: num })),
    low: z.array(z.object({ id: z.string(), name: text, stock: num, unit: text })),
  }), await rpc('notifications', { p_business: businessId }));
}

export async function globalSearch(businessId: string, query: string) {
  return parse(z.array(z.object({ type: z.enum(['item', 'party', 'bill', 'expense']), label: text, sub: text, kind: text })),
    await rpc('global_search', { p_business: businessId, p_query: query }));
}

/* ---------------------------------------------------------------- */
/* Full copy                                                         */
/* ---------------------------------------------------------------- */

/** Every record of the business, for the "Download a Copy" button. Read page by page. */
export async function exportAll(businessId: string): Promise<Record<string, unknown[]>> {
  const tables = ['items', 'parties', 'vouchers', 'voucher_lines', 'credit_notes', 'credit_note_lines', 'payments', 'expenses', 'stock_movements'] as const;
  const out: Record<string, unknown[]> = {};
  for (const t of tables) {
    out[t] = [];
    for (let from = 0; ; from += 1000) {
      const rows = (await run(db().from(t).select('*').eq('business_id', businessId).order('id').range(from, from + 999))) ?? [];
      out[t].push(...rows);
      if (rows.length < 1000) break;
    }
  }
  return out;
}

/* ---------------------------------------------------------------- */
/* Credit notes                                                      */
/* ---------------------------------------------------------------- */

export interface CreditableLine {
  lineNo: number; itemId: string; name: string; hsn: string; unit: string; qty: number; price: number; discount: number;
  gstRate: number; taxable: number; creditedTaxable: number; returnedQty: number;
}

export async function creditableLines(businessId: string, voucherId: string): Promise<CreditableLine[]> {
  return parse(z.array(z.object({
    lineNo: num, itemId: text, name: text, hsn: text, unit: text, qty: num, price: num, discount: num, gstRate: num,
    taxable: num, creditedTaxable: num, returnedQty: num,
  })), await rpc('creditable_lines', { p_business: businessId, p_voucher: voucherId }));
}

export interface CreditNoteInput {
  voucherId: string; date: string; reason: string; restock: boolean;
  lines: { invoiceLine: number; qty: number; price: number }[];
}

export async function saveCreditNote(businessId: string, input: CreditNoteInput, key: string): Promise<{ id: string; number: string }> {
  return parse(z.object({ id: z.string(), number: z.string() }), await rpc('save_credit_note', {
    p_business: businessId,
    p: {
      idempotency_key: key, voucher_id: input.voucherId, date: input.date, reason: input.reason, restock: input.restock,
      lines: input.lines.map((l) => ({ invoice_line: l.invoiceLine, qty: l.qty, price: l.price })),
    },
  }));
}

export async function cancelCreditNote(businessId: string, id: string, reason: string): Promise<void> {
  await rpc('cancel_credit_note', { p_business: businessId, p_id: id, p_reason: reason });
}

export interface CreditNoteRow {
  id: string; number: string; date: string; partyId: string; partyName: string; voucherId: string; invoiceNumber: string;
  reason: string; restock: boolean; taxable: number; gst: number; total: number; recordStatus: 'Active' | 'Cancelled'; cancelReason: string;
}

const creditNoteRowSchema = z.object({
  id: z.string(), number: text, date: z.string(), partyId: z.string(), partyName: text, voucherId: z.string(), invoiceNumber: text,
  reason: text, restock: z.boolean(), taxable: num, gst: num, total: num, recordStatus: z.enum(['Active', 'Cancelled']), cancelReason: text,
});

export async function listCreditNotes(businessId: string, search: string, limit = 50, offset = 0): Promise<Page<CreditNoteRow> & { total: number }> {
  return parse(z.object({ rows: z.array(creditNoteRowSchema), count: num, total: num }),
    await rpc('list_credit_notes', { p_business: businessId, p_search: search, p_limit: limit, p_offset: offset }));
}

export async function listAllCreditNotes(businessId: string, search: string): Promise<CreditNoteRow[]> {
  const out: CreditNoteRow[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await listCreditNotes(businessId, search, 500, offset);
    out.push(...page.rows);
    if (page.rows.length < 500) return out;
  }
}

/** A credit note shaped like a bill, for printing; plus the invoice it is against and its reason. */
export async function getCreditNote(businessId: string, id: string): Promise<{ bill: BillDetail; invoiceNumber: string; invoiceDate: string; reason: string }> {
  const raw = await rpc('get_credit_note', { p_business: businessId, p_id: id });
  const extra = parse(z.object({ invoiceNumber: text, invoiceDate: text, reason: text }), raw);
  const bill = parse(billRowSchema.extend({ kind: z.literal('CreditNote'), lines: z.array(lineSchema) }), raw);
  return { ...extra, bill: { ...bill, kind: 'Sale', autoPayment: null, otherPaid: 0 } };
}

/* ---------------------------------------------------------------- */
/* Subscription (KARVEX plan)                                        */
/* ---------------------------------------------------------------- */

const licenseState = z.enum(['trial', 'pro', 'expired', 'suspended', 'none']);
export type LicenseState = z.infer<typeof licenseState>;

const subscriptionSchema = z.object({
  state: licenseState,
  plan: z.string().nullable(),
  trialStartedAt: z.string().nullable(),
  trialEndsAt: z.string().nullable(),
  paidStartedAt: z.string().nullable(),
  paidUntil: z.string().nullable(),
  suspended: z.boolean(),
  serverTime: z.string(),
  businessState: licenseState.nullable(),
  plans: z.array(z.object({ code: z.string(), name: text, years: num.nullable(), priceInr: num.nullable() })),
  payments: z.array(z.object({ plan: z.string(), amountInr: num, paymentDate: z.string(), startsAt: z.string(), expiresAt: z.string() })),
});
export type Subscription = z.infer<typeof subscriptionSchema>;

export async function subscriptionStatus(businessId?: string): Promise<Subscription> {
  return parse(subscriptionSchema, await rpc('subscription_status', { p_business: businessId ?? null }));
}

/* ---------------------------------------------------------------- */
/* Platform administration                                           */
/* ---------------------------------------------------------------- */

export async function platformAdminStatus(): Promise<'none' | 'mfa_required' | 'ok'> {
  return parse(z.enum(['none', 'mfa_required', 'ok']), await rpc('platform_admin_status', {}));
}

const countsSchema = z.object({ customers: num, trial: num, pro: num, expired: num, suspended: num });
export type AdminCounts = z.infer<typeof countsSchema>;
export interface AdminOverview extends AdminCounts { serverTime: string; byProduct: Partial<Record<'suite' | 'shop', AdminCounts>> }

export async function adminOverview(): Promise<AdminOverview> {
  return parse(countsSchema.extend({
    serverTime: z.string(),
    byProduct: z.object({ suite: countsSchema.optional(), shop: countsSchema.optional() }).default({}),
  }), await rpc('admin_overview', {}));
}

const adminCustomerSchema = z.object({
  userId: z.string(), email: text, createdAt: z.string(), emailConfirmedAt: z.string().nullable(), state: licenseState,
  plan: z.string().nullable(), trialStartedAt: z.string().nullable(), trialEndsAt: z.string().nullable(),
  paidStartedAt: z.string().nullable(), paidUntil: z.string().nullable(), suspendedAt: z.string().nullable(),
  suspendedReason: text, businesses: num, companyNames: z.array(text).default([]), product: productSchema,
});
export type AdminCustomer = z.infer<typeof adminCustomerSchema>;

export async function adminCustomers(search: string, state: string, limit = 25, offset = 0, product: 'all' | 'suite' | 'shop' = 'all'): Promise<Page<AdminCustomer>> {
  return parse(z.object({ rows: z.array(adminCustomerSchema), count: num }),
    await rpc('admin_customers', { p_search: search, p_state: state, p_limit: limit, p_offset: offset, p_product: product }));
}

/** Moves a customer, with every business they own, to KARVEX or KARVEX Shop. */
export async function adminSetProduct(userId: string, product: 'suite' | 'shop'): Promise<void> {
  await rpc('admin_set_product', { p_user: userId, p_product: product });
}

const adminCustomerDetailSchema = adminCustomerSchema.extend({
  lastSignInAt: z.string().nullable(),
  mfaEnabled: z.boolean(),
  businessNames: z.array(z.object({ id: z.string().default(''), name: text, createdAt: z.string(), teamEnabled: z.boolean().default(false) })),
  payments: z.array(z.object({
    id: z.string(), plan: z.string(), amountInr: num, paymentReference: text, paymentDate: z.string(), startsAt: z.string(),
    expiresAt: z.string(), activatedAt: z.string(), note: text,
  })),
  actions: z.array(z.object({ at: z.string(), action: z.string(), details: z.record(z.string(), z.unknown()), adminEmail: text })),
});
export type AdminCustomerDetail = z.infer<typeof adminCustomerDetailSchema>;

export async function adminCustomer(userId: string): Promise<AdminCustomerDetail> {
  return parse(adminCustomerDetailSchema, await rpc('admin_customer', { p_user: userId }));
}

const adminPlanSchema = z.object({ code: z.string(), name: text, months: num, product: productSchema, priceInr: num.nullable() });
export type AdminPlan = z.infer<typeof adminPlanSchema>;

/** Every paid plan of both products (KARVEX and KARVEX Shop). */
export async function adminPlans(): Promise<AdminPlan[]> {
  return parse(z.array(adminPlanSchema), await rpc('admin_plans', {}));
}

export interface ActivationInput { userId: string; plan: string; amount: number; reference: string; paymentDate: string; note: string }

export async function adminActivatePlan(a: ActivationInput, key: string): Promise<{ startsAt: string; expiresAt: string; replayed: boolean }> {
  return parse(z.object({ id: z.string(), startsAt: z.string(), expiresAt: z.string(), replayed: z.boolean() }), await rpc('admin_activate_plan', {
    p_user: a.userId, p_plan: a.plan, p_amount: a.amount, p_reference: a.reference, p_payment_date: a.paymentDate, p_key: key, p_note: a.note,
  }));
}

export async function adminSetSuspended(userId: string, suspend: boolean, reason: string): Promise<void> {
  await rpc('admin_set_suspended', { p_user: userId, p_suspend: suspend, p_reason: reason });
}

/** Lets a company's owner invite people (or stops it). Existing members are not affected. */
export async function adminSetTeam(businessId: string, enabled: boolean): Promise<void> {
  await rpc('admin_set_team', { p_business: businessId, p_enabled: enabled });
}

export async function adminSetPrice(plan: string, price: number | null): Promise<void> {
  await rpc('admin_set_price', { p_plan: plan, p_price: price });
}

export interface AdminAction { id: number; at: string; action: string; details: Record<string, unknown>; adminEmail: string; customerEmail: string }

export async function adminActionLog(limit = 25, offset = 0): Promise<Page<AdminAction>> {
  return parse(z.object({
    rows: z.array(z.object({ id: num, at: z.string(), action: text, details: z.record(z.string(), z.unknown()), adminEmail: text, customerEmail: text })),
    count: num,
  }), await rpc('admin_action_log', { p_limit: limit, p_offset: offset }));
}
