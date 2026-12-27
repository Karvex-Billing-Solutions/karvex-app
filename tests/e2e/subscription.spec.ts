import { expect, test, type Page } from '@playwright/test';
import { ALICE, BOB, MockSupabase, signIn } from './mock';

const APP = 'http://127.0.0.1:4173';

async function open(page: Page, api: MockSupabase, path = '') {
  await api.install(page);
  await page.goto(APP + path);
  await signIn(page, ALICE);
}

test('a trial shows the time left from the server, and the plans page shows no invented prices or checkout', async ({ page }) => {
  const api = new MockSupabase();
  await open(page, api);
  await expect(page.getByText(/Free trial: 2 days 5 hours left/)).toBeVisible();
  await page.getByRole('button', { name: 'View plans' }).click();
  await expect(page.getByRole('heading', { name: 'Plans' })).toBeVisible();
  for (const name of ['Free trial', 'Pro 1 year', 'Pro 2 years']) await expect(page.getByText(name, { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Price to be announced')).toHaveCount(2);
  // Every plan has the same features, so they are listed once.
  await expect(page.getByText(/Includes sales invoices and purchase bills/)).toHaveCount(1);
  await expect(page.getByText('Prices are not published yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: /buy|checkout|pay now/i })).toHaveCount(0);
  // The plan is read once for the session, not on every screen.
  await page.getByRole('button', { name: 'Inventory' }).first().click();
  await page.getByRole('button', { name: 'Dashboard' }).first().click();
  expect(api.count('/rpc/subscription_status')).toBe(1);
});

test('configured prices are shown', async ({ page }) => {
  const api = new MockSupabase();
  api.prices = { pro_1y: 5000, pro_2y: 8000 };
  await open(page, api, '/subscription');
  await expect(page.getByText('₹5,000')).toBeVisible();
  await expect(page.getByText('₹8,000')).toBeVisible();
  await expect(page.getByText(/We send you the payment details/)).toBeVisible();
  await expect(page.getByRole('link', { name: '+91 97415 09434' })).toHaveAttribute('href', 'tel:+919741509434');
});

test('after the plan ends, records stay visible, printable and exportable, but nothing new can be started', async ({ page }) => {
  const api = new MockSupabase();
  api.license[ALICE.id] = 'expired';
  await open(page, api);
  await expect(page.getByText(/Your KARVEX plan has ended\. Your records are safe/)).toBeVisible();
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('INV-0001')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Sale' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit INV-0001' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Credit note for INV-0001' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print INV-0001' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Export|Download|Excel|PDF/ }).first()).toBeVisible();
});

test('a credit note is issued from the invoice with the quantities entered', async ({ page }) => {
  const api = new MockSupabase();
  await open(page, api);
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await page.getByRole('button', { name: 'Credit note for INV-0001' }).click();
  await page.getByLabel(`Quantity of ${ALICE.company} Widget`).fill('2');
  await page.getByPlaceholder('e.g. Damaged goods returned').fill('Damaged');
  await expect(page.getByText('₹236')).toBeVisible();
  await page.getByRole('button', { name: 'Issue Credit Note' }).click();
  await expect(page.getByText('Credit note CN-0001 issued against INV-0001')).toBeVisible();
  const body = api.calls.find((c) => c.path.includes('/rpc/save_credit_note'))!.body as { p: Record<string, unknown> };
  expect(body.p).toMatchObject({ restock: true, reason: 'Damaged', lines: [{ invoice_line: 1, qty: 2, price: 100 }] });
  expect(body.p.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
});

test('the admin panel refuses ordinary customers and asks administrators for two-step verification', async ({ page }) => {
  const api = new MockSupabase();
  await open(page, api, '/admin');
  await expect(page.getByText('This account does not have access to KARVEX administration.')).toBeVisible();
  expect(api.count('/rpc/admin_')).toBe(0);
});

test('an administrator without a verified second step sees no customer data', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'mfa_required';
  await open(page, api, '/admin');
  await expect(page.getByText('Two-step verification required')).toBeVisible();
  // It can be set up right there, without going through the customer app.
  await expect(page.getByRole('button', { name: 'Set up authenticator app' })).toBeVisible();
  expect(api.count('/rpc/admin_')).toBe(0);
});

test('an administrator activates a plan with a payment reference after typing a confirmation', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await expect(page.getByText('Registered customers')).toBeVisible();
  await page.getByText(BOB.email).click();
  await page.getByLabel('Amount received (₹)').fill('5000');
  await page.getByLabel('Payment reference (UTR / bank ref)').fill('UTR123456789');
  await page.getByRole('combobox').filter({ hasText: 'Pro 1 year' }).selectOption('pro_1y');
  await page.getByRole('button', { name: 'Activate', exact: true }).click();
  await page.getByLabel('Type ACTIVATE to confirm').fill('ACTIVATE');
  await page.getByRole('button', { name: 'Activate', exact: true }).last().click();
  await expect(page.getByText(/Activated: valid until/)).toBeVisible();
  const body = api.calls.find((c) => c.path.includes('/rpc/admin_activate_plan'))!.body as Record<string, unknown>;
  expect(body).toMatchObject({ p_user: BOB.id, p_plan: 'pro_1y', p_amount: 5000, p_reference: 'UTR123456789' });
  expect(body.p_key).toMatch(/^[0-9a-f-]{36}$/);
});

test('the admin customer list shows company names and finds a customer by company', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await expect(page.getByText('STAGING – test data')).toBeVisible();
  await expect(page.getByRole('cell', { name: ALICE.company, exact: true })).toBeVisible();
  await page.getByLabel('Search customers').fill(BOB.company);
  await expect(page.getByRole('cell', { name: ALICE.company, exact: true })).toHaveCount(0);
  await expect(page.getByRole('cell', { name: BOB.company, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: BOB.email })).toBeVisible();
});

test('the admin panel lists only KARVEX customers and KARVEX plans', async ({ page }) => {
  const shopBob = { ...BOB, product: 'shop' as const };
  const api = new MockSupabase([ALICE, shopBob]);
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await expect(page.getByText('KARVEX customers')).toBeVisible();
  await expect(page.getByRole('cell', { name: ALICE.email })).toBeVisible();
  await expect(page.getByRole('cell', { name: BOB.email })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByText(/KARVEX Shop|Shop \d year/)).toHaveCount(0);
  expect(api.calls.filter((c) => c.path.includes('/rpc/admin_customers')).every((c) => (c.body as { p_product?: string }).p_product === 'suite')).toBe(true);
  await expect(page.getByText('KARVEX prices')).toBeVisible();
});

test('the administrator has a Security page: password, authenticator apps and sessions', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await expect(page.getByText('KARVEX customers')).toBeVisible();
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Password' })).toBeVisible();
  await expect(page.getByLabel('Current password')).toBeVisible();
  // The eye button shows and hides what was typed.
  await page.getByLabel('Current password').fill('secret-123');
  await expect(page.getByLabel('Current password')).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(page.getByLabel('Current password')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).first().click();
  await expect(page.getByLabel('Current password')).toHaveAttribute('type', 'password');
  await expect(page.getByRole('heading', { name: 'Authenticator apps' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add new authenticator app' })).toBeVisible();
  await expect(page.getByText(/30 minutes without activity, and 12 hours/)).toBeVisible();
  await page.getByRole('button', { name: 'Customers', exact: true }).click();
  await expect(page.getByText('KARVEX customers')).toBeVisible();
});

test('coming back to the tab does not leave the app stuck on "Checking your sign-in"', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await expect(page.getByText('KARVEX customers')).toBeVisible();
  // Leave the tab and come back; meanwhile another tab re-announces the same sign-in (SIGNED_IN, same token),
  // which Supabase passes to every tab.
  await page.evaluate(() => {
    const set = (v: string) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
    set('hidden'); document.dispatchEvent(new Event('visibilitychange'));
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
    new BroadcastChannel(key).postMessage({ event: 'SIGNED_IN', session: JSON.parse(localStorage.getItem(key)!) });
    set('visible'); document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(1500);
  await expect(page.getByText('Checking your sign-in')).toHaveCount(0);
  await expect(page.getByText('KARVEX customers')).toBeVisible();
});

test('a KARVEX Shop account signing in on the KARVEX website is told to use the Shop website', async ({ page }) => {
  const shopAlice = { ...ALICE, product: 'shop' as const };
  const api = new MockSupabase([shopAlice, BOB]);
  await api.install(page);
  await page.goto(APP);
  await signIn(page, shopAlice);
  await expect(page.getByText('This account uses KARVEX Shop')).toBeVisible();
  await expect(page.getByText('To Receive')).toHaveCount(0);
});
