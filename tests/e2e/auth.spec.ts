import { expect, test } from '@playwright/test';
import { ALICE, BOB, MockSupabase, signIn, type Account } from './mock';

const APP = 'http://127.0.0.1:4173';

test('a build without server settings refuses to run and offers no demo sign-in', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/');
  await expect(page.getByText('KARVEX is not configured')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /sign in|demo/i })).toHaveCount(0);
});

test('signed-out visitors are sent to sign-in and no data is requested', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(`${APP}/sales`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect(api.calls.filter((c) => c.path.startsWith('/rest/'))).toHaveLength(0);
});

test('wrong password is refused; right password signs in; log out returns to sign-in', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP);
  await signIn(page, { ...ALICE, password: 'wrong' });
  await expect(page.getByText('Wrong email or password.')).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill(ALICE.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('To Receive')).toBeVisible();
  await expect(page.getByText(ALICE.company).first()).toBeVisible();

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sb-')));
  expect(stored).toHaveLength(0);
});

test('sign-up with email confirmation shows the check-your-inbox message and does not sign in', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Your name').fill('New Person');
  await page.getByLabel('Email').fill('new@example.test');
  await page.getByLabel('Password', { exact: true }).fill('long-enough-password');
  await page.getByLabel('Confirm password').fill('long-enough-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/We sent a confirmation link to new@example.test/)).toBeVisible();
  expect(api.count('/rest/')).toBe(0);
});

test('the confirmation link says the email is confirmed and asks the person to sign in', async ({ page }) => {
  const api = new MockSupabase();
  api.exchangeCodeFor = ALICE; // the link also starts a sign-in on its own; it must not be kept
  await api.install(page);
  await page.goto(APP + '/?code=abc123');
  await expect(page.getByText('Email confirmed. Now sign in with your email and password.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('');
  // The person signs in themselves, and that sign-in is kept.
  await signIn(page, ALICE);
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  // Moving around the app afterwards must never sign the person out again.
  await page.getByRole('button', { name: 'Inventory', exact: true }).first().click();
  await page.getByRole('button', { name: 'Expenses', exact: true }).first().click();
  await page.getByRole('button', { name: 'Inventory', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  await expect(page.getByText('Email confirmed.')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/inventory');
});

test('a confirmation link opened in another browser still says the email is confirmed', async ({ page }) => {
  const api = new MockSupabase(); // the code cannot be exchanged here
  await api.install(page);
  await page.goto(APP + '/?code=abc123');
  await expect(page.getByText('Email confirmed. Now sign in with your email and password.')).toBeVisible();
  await signIn(page, ALICE);
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
});

test('an expired or used confirmation link says so', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP + '/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.getByText(/This confirmation link has expired or was already used/)).toBeVisible();
  await expect(page.getByText('Email confirmed.')).toHaveCount(0);
});

test('password reset request shows a neutral message (no account enumeration)', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill('anyone@example.test');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/If anyone@example.test has a KARVEX account, we have sent it a link/)).toBeVisible();
  const recover = api.calls.find((c) => c.path.startsWith('/auth/v1/recover'));
  expect(recover).toBeTruthy();
});

test('a reset link from the email works in any browser (token link) and leaves no token in the address', async ({ page }) => {
  const api = new MockSupabase();
  api.verifyFor = ALICE;
  await api.install(page);
  await page.goto(`${APP}/reset-password?token_hash=good-reset&type=recovery`);
  await expect(page.getByText('Set a new password')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  expect(api.calls.find((c) => c.path.startsWith('/auth/v1/verify'))!.body).toMatchObject({ token_hash: 'good-reset', type: 'recovery' });
});

test('after saving a new password from a reset link, the sign-in page opens (not the reset screen again)', async ({ page }) => {
  const api = new MockSupabase();
  api.verifyFor = ALICE;
  await api.install(page);
  await page.goto(`${APP}/reset-password?token_hash=good-reset&type=recovery`);
  await expect(page.getByText('Set a new password')).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('a-brand-new-pass-42');
  await page.getByLabel('Confirm new password').fill('a-brand-new-pass-42');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Password changed. Sign in with your new password.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByText('Set a new password')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(api.calls.some((c) => c.path === '/auth/v1/user' && c.method === 'PUT')).toBe(true);
});

test('an expired or used reset link says so and offers a new one', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(`${APP}/reset-password?token_hash=old&type=recovery`);
  await expect(page.getByText(/That reset link has expired or was already used/)).toBeVisible();
  await expect(page.getByText('Set a new password')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Forgot password?' })).toBeVisible();
});

test('a confirmation link from the email (token link) confirms and asks the person to sign in', async ({ page }) => {
  const api = new MockSupabase();
  api.verifyFor = ALICE;
  await api.install(page);
  await page.goto(`${APP}/?token_hash=good-confirm&type=email`);
  await expect(page.getByText('Email confirmed. Now sign in with your email and password.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('');
  await signIn(page, ALICE);
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
});

test('opening /reset-password without a valid link does not offer to set a password', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  await page.goto(`${APP}/reset-password`);
  await expect(page.getByText('Set a new password')).toHaveCount(0);
  await expect(page.getByText('To Receive')).toBeVisible();
});

test('an ended session returns to sign-in with a notice', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText('To Receive')).toBeVisible();
  // The session is revoked on the server: data calls are refused and refreshing fails.
  api.refreshFails = true;
  api.failRpc.set('list_bills', { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } });
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText('Your session has ended. Please sign in again.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('an account signed up on the KARVEX Shop website, with no business yet, cannot set up a business here', async ({ page }) => {
  const viaShop: Account = { ...ALICE, signedUpFor: 'shop' };
  const api = new MockSupabase([viaShop]);
  api.noBusiness = true;
  await api.install(page);
  await page.goto(APP);
  await signIn(page, viaShop);
  await expect(page.getByText(/^This account was created for /)).toBeVisible();
  await expect(page.getByText('Set up your business')).toHaveCount(0);
});

test('switching accounts never shows the previous account\'s records', async ({ page }) => {
  const api = new MockSupabase();
  await api.install(page);
  const seen: string[] = [];
  await page.goto(APP);
  await signIn(page, ALICE);
  await expect(page.getByText(ALICE.company).first()).toBeVisible();
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText(`${ALICE.company} Customer`).first()).toBeVisible();

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Log out' }).click();
  await signIn(page, BOB);
  // Watch every render while Bob's screens load.
  for (let i = 0; i < 20; i++) {
    seen.push(await page.locator('body').innerText());
    await page.waitForTimeout(50);
  }
  await expect(page.getByText(BOB.company).first()).toBeVisible();
  await page.getByRole('button', { name: 'Sales', exact: true }).first().click();
  await expect(page.getByText(`${BOB.company} Customer`).first()).toBeVisible();
  seen.push(await page.locator('body').innerText());
  expect(seen.join('\n')).not.toContain(ALICE.company);
  // Every data request after the switch carried Bob's token.
  const after = api.calls.slice(api.calls.findLastIndex((c) => c.path.includes('grant_type=password')) + 1).filter((c) => c.path.startsWith('/rest/'));
  expect(after.length).toBeGreaterThan(0);
  const subOf = (auth: string) => JSON.parse(Buffer.from(auth.replace('Bearer ', '').split('.')[1], 'base64url').toString()).sub;
  for (const c of after) expect(subOf(c.auth)).toBe(BOB.id);
});
