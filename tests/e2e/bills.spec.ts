import { expect, test, type Page } from '@playwright/test';
import { ALICE, MockSupabase, signIn } from './mock';

const APP = 'http://127.0.0.1:4173';

async function openSales(page: Page, api: MockSupabase) {
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('INV-0001')).toBeVisible();
}

async function fillNewSale(page: Page) {
  await page.getByRole('button', { name: 'New Sale' }).click();
  await page.getByPlaceholder('Type or pick a customer').fill('Walk-in Customer');
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Taxable')).toHaveCount(0);
}

test('a sale is reported saved only after the database confirms it, and double clicks send one request', async ({ page }) => {
  const api = new MockSupabase();
  api.delayMs.save_voucher = 1500;
  await openSales(page, api);
  await fillNewSale(page);
  const save = page.getByRole('button', { name: /Save Sale|Saving/ });
  await save.click();
  await save.click({ force: true }).catch(() => {});
  await save.click({ force: true }).catch(() => {});
  await expect(page.getByText('Saving…')).toBeVisible();
  await expect(page.getByText('Sale INV-0002 saved')).toHaveCount(0);
  await expect(page.getByText('Sale INV-0002 saved')).toBeVisible({ timeout: 5_000 });
  expect(api.count('/rpc/save_voucher')).toBe(1);
  const body = api.calls.find((c) => c.path.includes('/rpc/save_voucher'))!.body as { p: { idempotency_key: string } };
  expect(body.p.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
});

test('a refused save shows the server\'s reason and keeps the form open', async ({ page }) => {
  const api = new MockSupabase();
  api.failRpc.set('save_voucher', { status: 400, body: { code: 'P0001', message: 'Not enough stock for Widget: 50 available, 60 needed' } });
  await openSales(page, api);
  await fillNewSale(page);
  await page.getByRole('button', { name: 'Save Sale' }).click();
  await expect(page.getByText('Not enough stock for Widget')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save Sale' })).toBeVisible();
  await expect(page.getByText(/saved$/)).toHaveCount(0);
});

test('a retry after a lost reply reuses the same request key', async ({ page }) => {
  const api = new MockSupabase();
  await openSales(page, api);
  await fillNewSale(page);
  api.offline = true;
  await page.getByRole('button', { name: 'Save Sale' }).click();
  await expect(page.getByText(/Cannot reach the server/)).toBeVisible();
  api.offline = false;
  await page.getByRole('button', { name: 'Save Sale' }).click();
  await expect(page.getByText('Sale INV-0002 saved')).toBeVisible();
  const keys = api.calls.filter((c) => c.path.includes('/rpc/save_voucher')).map((c) => (c.body as { p: { idempotency_key: string } }).p.idempotency_key);
  expect(keys.length).toBe(2);
  expect(keys[0]).toBe(keys[1]);
});

test('an unsaved bill survives a page refresh', async ({ page }) => {
  const api = new MockSupabase();
  await openSales(page, api);
  await fillNewSale(page);
  await page.getByPlaceholder('Optional').fill('deliver before noon');
  await page.reload();
  await expect(page.getByText('INV-0001')).toBeVisible();
  await page.getByRole('button', { name: 'New Sale' }).click();
  await expect(page.getByText('Your unsaved bill was restored')).toBeVisible();
  await expect(page.getByPlaceholder('Type or pick a customer')).toHaveValue('Walk-in Customer');
  await expect(page.getByPlaceholder('Optional')).toHaveValue('deliver before noon');
});

test('deleting an invoice requires a reason and keeps it on record', async ({ page }) => {
  const api = new MockSupabase();
  await openSales(page, api);
  await page.getByRole('button', { name: 'Delete INV-0001' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
  await dialog.getByLabel('Reason for deleting').fill('Wrong party');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('INV-0001 deleted')).toBeVisible();
  const call = api.calls.find((c) => c.path.includes('/rpc/cancel_voucher'))!;
  expect(call.body).toMatchObject({ p_reason: 'Wrong party' });
  expect(api.count('delete')).toBe(0);
});

test('a failed list shows an error with a retry, and the offline banner appears without a connection', async ({ page, context }) => {
  const api = new MockSupabase();
  api.failRpc.set('list_bills', { status: 503, body: { code: '57014', message: 'canceling statement due to statement timeout' } });
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('The server is busy. Please try again in a moment.')).toBeVisible({ timeout: 15_000 });
  api.failRpc.delete('list_bills');
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByText('INV-0001')).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText('You are offline. Nothing can be saved until the connection returns.')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You are offline.')).toHaveCount(0);
});

test('accountants see records but no buttons to change them', async ({ page }) => {
  const api = new MockSupabase([{ ...ALICE, role: 'accountant' }]);
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('INV-0001')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Sale' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete INV-0001' })).toHaveCount(0);
});

test('the app loads no third-party scripts, fonts or images', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  for (const h of hosts) expect(['127.0.0.1:4173', '127.0.0.1:54399']).toContain(h);
});

test('a purchase can be entered with an empty inventory by adding a new item in the bill', async ({ page }) => {
  const api = new MockSupabase();
  api.noItems = true;
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  await page.getByRole('button', { name: 'Purchases', exact: true }).first().click();
  await page.getByRole('button', { name: 'New Purchase' }).click();
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('New item', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add item', exact: true }).first().click();
  await expect(page.getByText('Enter the item name')).toBeVisible();
  await page.getByLabel(/Item name/).fill('Rice 25kg bag');
  await page.getByLabel('Purchase price').fill('1200');
  await page.getByLabel(/^Qty/).fill('10');
  await expect(page.getByText('Taxable')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add item', exact: true }).first().click();
  await expect(page.getByText('Rice 25kg bag added to Inventory')).toBeVisible();
  await expect(page.getByRole('combobox').filter({ hasText: 'Rice 25kg bag' })).toBeVisible();
  await expect(page.locator('tbody input[type=number]').first()).toHaveValue('10');
  await page.screenshot({ path: 'test-results/purchase-new-item.png' });
  const created = api.calls.find((c) => c.method === 'POST' && c.path.startsWith('/rest/v1/items'))!.body as Record<string, unknown>;
  expect(created).toMatchObject({ name: 'Rice 25kg bag', stock: 0, purchase_price: 1200 });
  // With items in stock there is still one "Add item" button; a new item comes from the line's list.
  await expect(page.getByRole('button', { name: 'New item' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByRole('combobox').filter({ hasText: 'Rice 25kg bag' }).last().selectOption('__new__');
  await page.getByLabel(/Item name/).fill('Sugar 50kg bag');
  await expect(page.getByText('Amount', { exact: true }).last()).toBeVisible();
  await page.getByText('New item', { exact: true }).locator('..').screenshot({ path: 'test-results/purchase-new-item-form.png' });
  await page.getByRole('button', { name: 'Add item', exact: true }).first().click();
  await expect(page.getByText('Sugar 50kg bag added to Inventory')).toBeVisible();
  const chosen = await page.locator('tbody tr td:first-child select').evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).selectedOptions[0]?.text));
  expect(chosen).toEqual(['Rice 25kg bag', 'Sugar 50kg bag']);
});
