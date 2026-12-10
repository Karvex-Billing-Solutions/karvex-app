import { expect, test } from '@playwright/test';
import { ALICE, MockSupabase, signIn } from './mock';

// Runs against `wrangler dev` (which applies dist/_headers), when CSP_URL is set, e.g. http://127.0.0.1:8787
const URL_ = process.env.CSP_URL;
test.skip(!URL_, 'set CSP_URL to a wrangler dev server to run');

test('the Content-Security-Policy allows everything the app does and nothing is blocked', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text()); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => console.error(`Refused to load: ${e.violatedDirective} ${e.blockedURI}`));
    window.print = () => { (window as unknown as { __printed: number }).__printed = ((window as unknown as { __printed: number }).__printed ?? 0) + 1; };
  });
  const res = await page.goto(URL_!);
  expect(res!.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('INV-0001')).toBeVisible();
  // Printing an invoice builds a sandboxed frame from inline HTML and styles.
  await page.getByRole('button', { name: 'Print INV-0001' }).click();
  await page.waitForTimeout(1500);
  const frame = page.frames().find((f) => f.url() === 'about:srcdoc');
  expect(frame, 'print frame created').toBeTruthy();
  await expect(frame!.locator('.title')).toHaveText(/INVOICE/);
  // The invoice's own <style> was applied (not blocked): the title is bold and centred.
  const style = await frame!.locator('.title').evaluate((el) => { const c = getComputedStyle(el); return `${c.fontWeight} ${c.textAlign}`; });
  expect(style).toBe('700 center');
  expect(await page.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0)).toBe(0); // the frame prints itself, not the app
  // Export to Excel uses a blob: download.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  await page.reload();
  await expect(page.getByText('INV-0001')).toBeVisible();
  expect(violations).toEqual([]);
});
