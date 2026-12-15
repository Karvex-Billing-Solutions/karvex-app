import { expect, test, type Page } from '@playwright/test';
import { ALICE, BOB, MockSupabase, signIn, type Account } from './mock';

// The KARVEX Shop build (VITE_PRODUCT=shop): the same app with a short menu and bills without GST.
const SHOP = 'http://127.0.0.1:4175';
const SHOPKEEPER: Account = { ...ALICE, company: 'Alice Medical', product: 'shop' };

async function open(page: Page, api: MockSupabase, who: Account = SHOPKEEPER) {
  await api.install(page);
  await page.goto(SHOP);
  await signIn(page, who);
}

test('the shop site has its own name and a short menu without purchases or GST', async ({ page }) => {
  const api = new MockSupabase([SHOPKEEPER, BOB]);
  await open(page, api);
  await expect(page).toHaveTitle('KARVEX Shop');
  for (const name of ['Home', 'Billing', 'Items', 'Expenses', 'Reports', 'Settings']) {
    await expect(page.getByRole('button', { name, exact: true }).first()).toBeVisible();
  }
  for (const name of ['Purchases', 'Payments', 'Parties', 'GST Reports']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  }
  await expect(page.getByText('To Pay')).toHaveCount(0);
});

test('a shop bill needs no customer, sends no GST and is paid in full', async ({ page }) => {
  const api = new MockSupabase([SHOPKEEPER, BOB]);
  await open(page, api);
  await page.getByRole('button', { name: 'Billing', exact: true }).first().click();
  await page.getByRole('button', { name: 'New Bill' }).click();
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('GST %')).toHaveCount(0);
  await expect(page.getByText('Place of supply')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save Bill' }).click();
  await expect(page.getByText('Bill INV-0002 saved')).toBeVisible();
  const body = api.calls.find((c) => c.path.includes('/rpc/save_voucher'))!.body as {
    p: { party_name: string; paid_now: number; lines: { gst_rate: number; qty: number; price: number }[] };
  };
  expect(body.p.party_name).toBe('Walk-in Customer');
  expect(body.p.lines.every((l) => l.gst_rate === 0)).toBe(true);
  const total = body.p.lines.reduce((s, l) => s + l.qty * l.price, 0);
  expect(body.p.paid_now).toBeCloseTo(total, 2);
});

test('a page that the shop site does not have opens Home instead', async ({ page }) => {
  const api = new MockSupabase([SHOPKEEPER, BOB]);
  await api.install(page);
  await page.goto(SHOP + '/purchases');
  await signIn(page, SHOPKEEPER);
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
});

test('a KARVEX account is sent to the KARVEX website', async ({ page }) => {
  const api = new MockSupabase([SHOPKEEPER, BOB]);
  await open(page, api, BOB);
  await expect(page.getByText('This account uses KARVEX', { exact: true })).toBeVisible();
  await expect(page.getByText(/Please sign in on the KARVEX website/)).toBeVisible();
});
