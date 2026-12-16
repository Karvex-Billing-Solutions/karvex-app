import { expect, test } from '@playwright/test';
import { ALICE, MockSupabase, signIn } from './mock';

const APP = 'http://127.0.0.1:4173';
// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('the owner uploads a logo in Settings and it is saved with the business details', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP + '/settings');
  await signIn(page, ALICE);
  await expect(page.getByText('No logo yet')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('Your logo')).toBeVisible();
  await page.getByRole('button', { name: 'Save Company Details' }).click();
  await expect(page.getByText(/details saved/)).toBeVisible();
  const patch = api.calls.find((c) => c.method === 'PATCH' && c.path.startsWith('/rest/v1/businesses'))!;
  expect((patch.body as { logo: string }).logo).toMatch(/^data:image\/png;base64,/);
});

test('a file that is not a picture is refused with a message', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP + '/settings');
  await signIn(page, ALICE);
  await page.locator('input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
  await expect(page.getByText('Choose a PNG, JPG or WebP picture.')).toBeVisible();
  await expect(page.getByAltText('Your logo')).toHaveCount(0);
});
