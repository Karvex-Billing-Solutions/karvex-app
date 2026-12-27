import { expect, test, type Page } from '@playwright/test';
import { ALICE, BOB, MockSupabase, signIn } from './mock';

const APP = 'http://127.0.0.1:4173';
const SAHIL = { id: 'inv-1', businessId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', businessName: 'Sahil Sea Foods', role: 'staff' as const, expiresAt: '2027-01-03T10:00:00Z' };

async function open(page: Page, api: MockSupabase, path = '') {
  await api.install(page);
  await page.goto(APP + path);
  await signIn(page, ALICE);
}
const openMembers = async (page: Page, api: MockSupabase, team = true) => {
  api.teamEnabled = team;
  await open(page, api, '/settings');
  await page.getByRole('button', { name: 'Members' }).click();
};

test('the owner invites a person and gets a WhatsApp message with the right email; the invitation can be cancelled', async ({ page }) => {
  const api = new MockSupabase();
  await openMembers(page, api);
  await page.getByLabel('Email', { exact: true }).fill(' Ravi@Example.test ');
  await page.locator('form').getByRole('combobox').selectOption('accountant');
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(page.getByText(/^Accountant · Waiting to join/)).toBeVisible();
  expect(api.calls.find((c) => c.path.includes('/rpc/invite_member'))!.body)
    .toEqual({ p_business: ALICE.businessId, p_email: 'ravi@example.test', p_role: 'accountant' });
  const href = await page.getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
  const text = new URL(href!).searchParams.get('text')!;
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(text).toContain('Alice Traders has invited you to KARVEX as Accountant.');
  expect(text).toContain('ravi@example.test');
  await page.getByRole('button', { name: 'Cancel invitation for ravi@example.test' }).click();
  await expect(page.getByText(/^Accountant · Waiting to join/)).toHaveCount(0);
});

test('the owner changes a role and removes a member after confirming; the owner has no such controls', async ({ page }) => {
  const api = new MockSupabase();
  api.members = [{ userId: BOB.id, email: BOB.email, name: 'Bob', role: 'staff', joinedAt: '2026-06-01T00:00:00Z' }];
  await openMembers(page, api);
  await page.getByLabel('Role of Bob').selectOption('accountant');
  await expect(page.getByText('Bob is now Accountant')).toBeVisible();
  await expect(page.getByLabel('Role of Alice')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove Alice' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Bob' }).click();
  expect(api.count('/rpc/remove_member')).toBe(0);
  await page.getByRole('button', { name: 'Remove', exact: true }).last().click();
  await expect(page.getByText('Bob removed')).toBeVisible();
  await expect(page.getByLabel('Role of Bob')).toHaveCount(0);
});

test('after the plan ends the owner can remove members but not invite', async ({ page }) => {
  const api = new MockSupabase();
  api.license[ALICE.id] = 'expired';
  api.members = [{ userId: BOB.id, email: BOB.email, name: 'Bob', role: 'staff', joinedAt: '2026-06-01T00:00:00Z' }];
  await openMembers(page, api);
  await expect(page.getByText('Renew your plan to invite people.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove Bob' })).toBeEnabled();
});

test('the owner sees who declined, and can invite them again or dismiss it', async ({ page }) => {
  const api = new MockSupabase();
  const declined = (id: string, email: string) => ({ id, email, role: 'staff', expiresAt: '2027-01-03T10:00:00Z', expired: false, declinedAt: '2026-12-27T10:00:00Z' });
  api.sentInvitations = [declined('d1', 'ravi@example.test'), declined('d2', 'asha@example.test')];
  await openMembers(page, api);
  await expect(page.getByText(/^Declined on 27 Dec 2026/)).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Dismiss invitation for asha@example.test' }).click();
  await expect(page.getByText('asha@example.test')).toHaveCount(0);
  await page.getByRole('button', { name: 'Invite again' }).click();
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toBeVisible();
  expect(api.calls.find((c) => c.path.includes('/rpc/invite_member'))!.body).toMatchObject({ p_email: 'ravi@example.test', p_role: 'staff' });
});

test('while the team switch is off the owner cannot invite, but can still manage members', async ({ page }) => {
  const api = new MockSupabase();
  api.members = [{ userId: BOB.id, email: BOB.email, name: 'Bob', role: 'staff', joinedAt: '2026-06-01T00:00:00Z' }];
  api.sentInvitations = [{ id: 'i1', email: 'ravi@example.test', role: 'staff', expiresAt: '2027-01-03T10:00:00Z', expired: false }];
  await openMembers(page, api, false);
  await expect(page.getByText(/Inviting people is not turned on for your company/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Invite', exact: true })).toHaveCount(0);
  await expect(page.getByText(/On hold: inviting is turned off/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove Bob' })).toBeEnabled();
});

test('the administrator turns team members on for a company', async ({ page }) => {
  const api = new MockSupabase();
  api.adminStatus[ALICE.id] = 'ok';
  await open(page, api, '/admin');
  await page.getByRole('cell', { name: BOB.email }).click();
  const team = page.getByRole('switch', { name: `Team members for ${BOB.company}` });
  await expect(team).toHaveAttribute('aria-checked', 'false');
  await team.click();
  await expect(team).toHaveAttribute('aria-checked', 'true');
  expect(api.calls.find((c) => c.path.includes('/rpc/admin_set_team'))!.body).toEqual({ p_business: BOB.businessId, p_enabled: true });
});

test('staff do not see the Members tab', async ({ page }) => {
  await open(page, new MockSupabase([{ ...ALICE, role: 'staff' }]), '/settings');
  await expect(page.getByRole('button', { name: 'Preferences' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Members' })).toHaveCount(0);
});

test('an invited person is asked to join before "Set up your business" and goes straight into the company', async ({ page }) => {
  const api = new MockSupabase();
  api.noBusiness = true;
  api.invitations[ALICE.id] = [SAHIL];
  await open(page, api);
  await expect(page.getByText('Sahil Sea Foods invited you to join as Staff.')).toBeVisible();
  await expect(page.getByText('Set up your business')).toHaveCount(0);
  await page.getByRole('button', { name: 'Join Sahil Sea Foods' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByText('Sahil Sea Foods')).toBeVisible();
  expect(api.count('/rpc/create_business')).toBe(0);
});

test('declining leads to "Set up your business", which can look for a new invitation', async ({ page }) => {
  const api = new MockSupabase();
  api.noBusiness = true;
  api.invitations[ALICE.id] = [SAHIL];
  await open(page, api);
  await page.getByRole('button', { name: 'Decline Sahil Sea Foods' }).click();
  await expect(page.getByText('Set up your business')).toBeVisible();
  await page.getByRole('button', { name: 'check for an invitation' }).click();
  await expect(page.getByText(`No open invitation for ${ALICE.email} yet.`)).toBeVisible();
  api.invitations[ALICE.id] = [SAHIL];
  await page.getByRole('button', { name: 'check for an invitation' }).click();
  await expect(page.getByRole('button', { name: 'Join Sahil Sea Foods' })).toBeVisible();
});

test('someone with a company can decide later, or join and switch between both', async ({ page }) => {
  const api = new MockSupabase();
  api.invitations[ALICE.id] = [SAHIL];
  await open(page, api);
  await page.getByRole('button', { name: 'Decide later' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByText('Switch company')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Join Sahil Sea Foods' }).click();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('button', { name: 'Sahil Sea Foods' })).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: ALICE.company }).click();
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('button', { name: ALICE.company })).toHaveAttribute('aria-current', 'true');
  await page.reload(); // the choice is remembered
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByRole('button', { name: ALICE.company })).toHaveAttribute('aria-current', 'true');
});

test('sign-in still works when the database does not have invitations yet', async ({ page }) => {
  const api = new MockSupabase();
  api.failRpc.set('my_invitations', { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.my_invitations' } });
  await open(page, api);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
});
