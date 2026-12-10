// A small stand-in for the Supabase API, answered inside the browser by Playwright.
// It knows two accounts, each with its own business, and records every request for assertions.
import type { Page, Route } from '@playwright/test';

export const API = 'http://127.0.0.1:54399';

export interface Account { id: string; email: string; password: string; name: string; businessId: string; company: string; role: 'owner' | 'staff' | 'accountant' }

export const ALICE: Account = { id: '11111111-1111-4111-8111-111111111111', email: 'alice@example.test', password: 'alice-password', name: 'Alice', businessId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', company: 'Alice Traders', role: 'owner' };
export const BOB: Account = { id: '22222222-2222-4222-8222-222222222222', email: 'bob@example.test', password: 'bob-password', name: 'Bob', businessId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', company: 'Bob Fisheries', role: 'owner' };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (a: Account, exp: number) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: a.id, role: 'authenticated', aal: 'aal1', amr: [{ method: 'password', timestamp: exp - 3600 }], exp, email: a.email, session_id: `s-${a.id}` })}.c2lnbmF0dXJl`;

const user = (a: Account) => ({
  id: a.id, aud: 'authenticated', role: 'authenticated', email: a.email, email_confirmed_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email' }, user_metadata: { name: a.name }, factors: [], created_at: '2026-01-01T00:00:00Z',
});

const session = (a: Account) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: jwt(a, exp), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${a.id}`, user: user(a) };
};

const company = (a: Account) => ({
  id: a.businessId, name: a.company, gstin: '', address: '', city: 'Mumbai', state: '27', pincode: '', phone: '', email: '',
  bank_name: '', account_number: '', ifsc: '', upi_id: '', terms: '', sale_prefix: 'INV-', purchase_prefix: 'PUR-',
  updated_at: '2026-01-01T00:00:00Z',
});

const pnl = { revenue: 1000, cogs: 600, grossProfit: 400, operatingExpenses: 100, netProfit: 300, purchases: 600, gstOut: 180, gstIn: 108, salesTotal: 1180, salesCount: 1, purchaseCount: 1, expenseCount: 1 };

const bill = (a: Account, n: number) => ({
  id: `${a.businessId.slice(0, 8)}-0000-4000-8000-00000000000${n}`, kind: 'Sale', number: `INV-000${n}`, partyId: `${a.id.slice(0, 8)}-0000-4000-8000-000000000001`,
  partyName: `${a.company} Customer`, date: '2026-06-15', dueDate: '', placeOfSupply: '27', interState: false, vehicleNumber: '', boxes: 0,
  notes: '', subtotal: 1000, discount: 0, taxable: 1000, gst: 180, cgst: 90, sgst: 90, igst: 0, roundOff: 0, total: 1180,
  recordStatus: 'Active', cancelReason: '', createdAt: '2026-06-15T10:00:00Z', paid: 0, balance: 1180, status: 'Unpaid',
});

const item = (a: Account) => ({
  id: `${a.businessId.slice(0, 8)}-0000-4000-8000-0000000000aa`, name: `${a.company} Widget`, sku: '', hsn: '', unit: 'Nos',
  purchase_price: 60, sale_price: 100, gst_rate: 18, stock: 50, reorder_level: 5, updated_at: '2026-01-01T00:00:00Z',
});

export interface Call { method: string; path: string; body: unknown; auth: string }

export class MockSupabase {
  calls: Call[] = [];
  /** RPC name → override; return undefined to fall through to the default answer. */
  rpc: Record<string, (body: Record<string, unknown>, call: number) => unknown> = {};
  delayMs: Record<string, number> = {};
  failRpc = new Map<string, { status: number; body: unknown }>();
  /** When true, every refresh is refused (the session was revoked). */
  refreshFails = false;
  offline = false;
  private current: Account | null = null;

  constructor(private accounts: Account[] = [ALICE, BOB]) {}

  async install(page: Page) {
    await page.route(`${API}/**`, (route) => this.handle(route));
  }

  count(path: string) {
    return this.calls.filter((c) => c.path.includes(path)).length;
  }

  private accountFor(authHeader: string): Account | null {
    const token = authHeader.replace(/^Bearer /, '');
    try {
      const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
      return this.accounts.find((a) => a.id === sub) ?? null;
    } catch { return null; }
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname + url.search;
    let body: unknown = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }
    const auth = req.headers()['authorization'] ?? '';
    this.calls.push({ method: req.method(), path, body, auth });
    if (this.offline) return route.abort('internetdisconnected');
    const json = (status: number, data: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const who = this.accountFor(auth);

    // ---- Auth ----
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const b = body as { email: string; password: string };
      const a = this.accounts.find((x) => x.email === b.email && x.password === b.password);
      if (!a) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      this.current = a;
      return json(200, session(a));
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const b = body as { refresh_token: string };
      const a = this.accounts.find((x) => `refresh-${x.id}` === b.refresh_token);
      if (!a || this.refreshFails) return json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
      return json(200, session(a));
    }
    if (url.pathname === '/auth/v1/logout') { this.current = null; return route.fulfill({ status: 204 }); }
    if (url.pathname === '/auth/v1/user') return who ? json(200, user(who)) : json(401, { msg: 'invalid JWT' });
    if (url.pathname === '/auth/v1/signup') {
      const b = body as { email: string };
      // Email confirmation is on: an unconfirmed user and no session.
      return json(200, { id: '33333333-3333-4333-8333-333333333333', aud: 'authenticated', role: '', email: b.email, confirmation_sent_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, identities: [{}] });
    }
    if (url.pathname === '/auth/v1/recover') return json(200, {});
    if (url.pathname.startsWith('/auth/v1/factors')) return json(200, {});

    // ---- Data: always scoped to the account in the token ----
    if (!who) return json(401, { code: 'PGRST301', message: 'JWT expired' });
    const t = url.pathname.replace('/rest/v1/', '');

    if (t.startsWith('rpc/')) {
      const fn = t.slice(4);
      const n = this.count(`/rpc/${fn}`);
      if (this.delayMs[fn]) await new Promise((r) => setTimeout(r, this.delayMs[fn]));
      const fail = this.failRpc.get(fn);
      if (fail) return json(fail.status, fail.body);
      const custom = this.rpc[fn]?.(body as Record<string, unknown>, n);
      if (custom !== undefined) return json(200, custom);
      return json(200, this.defaultRpc(fn, who, body as Record<string, unknown>));
    }
    if (t === 'business_members') return json(200, [{ business_id: who.businessId, role: who.role, businesses: { name: who.company } }]);
    if (t === 'businesses') return json(200, company(who));
    if (t === 'profiles') return json(200, []);
    if (t === 'items') return json(200, [item(who)]);
    if (t === 'parties') return json(200, [{ id: `${who.id.slice(0, 8)}-0000-4000-8000-000000000001`, name: `${who.company} Customer`, type: 'Customer', state: '27', city: 'Mumbai' }]);
    if (t === 'stock_movements') return json(200, []);
    return json(200, []);
  }

  private defaultRpc(fn: string, a: Account, body: Record<string, unknown>): unknown {
    const empty = { rows: [], count: 0 };
    switch (fn) {
      case 'dashboard_summary': return { receivable: 1180, payable: 0, customersOwing: 1, suppliersOwed: 0, month: pnl, overdue: 0, overdueAmount: 0, lowStock: 0, isEmpty: false };
      case 'recent_activity': return [{ id: bill(a, 1).id, date: '2026-06-15', createdAt: '2026-06-15T10:00:00Z', party: `${a.company} Customer`, category: 'Sale', detail: 'INV-0001 · Unpaid', amount: 1180, direction: 'none' }];
      case 'notifications': return { overdue: [], low: [] };
      case 'pnl': return pnl;
      case 'pnl_series': return [];
      case 'balances_summary': return { receivable: 1180, payable: 0, customersOwing: 1, suppliersOwed: 0 };
      case 'list_bills': return { rows: body.p_kind === 'Sale' ? [bill(a, 1)] : [], count: body.p_kind === 'Sale' ? 1 : 0, activeCount: 1, any: true, totals: { taxable: 1000, gst: 180, total: 1180, paid: 0, due: 1180, boxes: 0 } };
      case 'get_bill': return { ...bill(a, 1), lines: [{ itemId: item(a).id, name: item(a).name, hsn: '', unit: 'Nos', qty: 10, price: 100, discount: 0, gstRate: 18, cost: 60, taxable: 1000, tax: 180, amount: 1180 }], autoPayment: null, otherPaid: 0 };
      case 'save_voucher': return { id: '99999999-9999-4999-8999-999999999999', number: 'INV-0002' };
      case 'cancel_voucher': return null;
      case 'list_payments': return { ...empty, total: 0, thisMonth: 0 };
      case 'list_expenses': return { ...empty, total: 0, allTotal: 0, byCategory: [] };
      case 'list_items': return { rows: [item(a)], count: 1, filteredValue: 3000, allCount: 1, allValue: 3000, lowCount: 0, low: [] };
      case 'list_parties': return empty;
      case 'open_bills': return [];
      case 'global_search': return [];
      default: return null;
    }
  }
}

export async function signIn(page: Page, a: Account) {
  await page.getByLabel('Email').fill(a.email);
  await page.getByLabel('Password', { exact: true }).fill(a.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
