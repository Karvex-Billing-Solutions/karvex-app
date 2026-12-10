import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { admin, asUser, pool, sale, saveVoucher, seed } from './db';

/** One request as a platform administrator who has passed two-step verification. */
async function asAdmin<T = unknown>(adminId: string, sql: string, params: unknown[] = []): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`select tests.login_as($1, 'aal2')`, [adminId]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return Object.values(r.rows[0])[0] as T;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

async function newAdmin(): Promise<string> {
  const [{ id }] = await admin<{ id: string }>('select tests.create_user($1) as id', [`${randomUUID()}@admin.test`]);
  await admin('insert into public.platform_admins (user_id) values ($1)', [id]);
  return id;
}

const activate = (adminId: string, user: string, plan: string, ref: string, key: string) =>
  asAdmin<{ id: string; starts_at: string; expires_at: string; replayed: boolean }>(adminId,
    'select public.admin_activate_plan($1, $2, 4999, $3, current_date, $4)', [user, plan, ref, key]);

describe('plan activation under concurrency', () => {
  it('extends a plan once when the same activation request arrives 8 times at once', async () => {
    const s = await seed('Dup');
    const adm = await newAdmin();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 8 }, () => activate(adm, s.user, 'pro_2y', `UTR-${key}`, key)));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    const [{ n }] = await admin<{ n: string }>('select count(*) as n from public.subscription_payments where user_id = $1', [s.user]);
    expect(Number(n)).toBe(1);
    const [{ ok }] = await admin<{ ok: boolean }>(
      'select paid_until = $2::timestamptz as ok from public.account_licenses where user_id = $1', [s.user, results[0].expires_at]);
    expect(ok).toBe(true);
  });

  it('applies two different payments one after the other, the second following on from the first', async () => {
    const s = await seed('Two');
    const adm = await newAdmin();
    const [a, b] = await Promise.all([
      activate(adm, s.user, 'pro_2y', `UTR-A-${randomUUID()}`, randomUUID()),
      activate(adm, s.user, 'pro_3y', `UTR-B-${randomUUID()}`, randomUUID()),
    ]);
    const [first, second] = new Date(a.starts_at) < new Date(b.starts_at) ? [a, b] : [b, a];
    expect(new Date(second.starts_at).getTime()).toBe(new Date(first.expires_at).getTime());
    const [{ ok }] = await admin<{ ok: boolean }>(
      'select paid_until = $2::timestamptz as ok from public.account_licenses where user_id = $1', [s.user, second.expires_at]);
    expect(ok).toBe(true);
  });
});

describe('credit notes under concurrency', () => {
  it('returns exactly the quantity sold when 6 returns of 1 race for a 3-unit invoice', async () => {
    const s = await seed('Returns');
    const inv = await saveVoucher(s, sale(s.item, 3));
    const attempts = await Promise.allSettled(Array.from({ length: 6 }, () =>
      asUser(s.user, 'select public.save_credit_note($1, $2)', [s.business, JSON.stringify({
        idempotency_key: randomUUID(), voucher_id: inv.id, date: '2026-06-20', reason: 'Returned', restock: true,
        lines: [{ invoice_line: 1, qty: 1 }],
      })])));
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(3);
    const [{ stock, credited }] = await admin<{ stock: string; credited: string }>(
      'select (select stock from public.items where id = $1) as stock, (select credited from public.vouchers where id = $2) as credited',
      [s.item, inv.id]);
    expect(Number(stock)).toBe(100);
    expect(Number(credited)).toBe(354);
  });
});

describe('many customers at once', () => {
  it('keeps 8 businesses saving 10 invoices each at the same time separate and gap-free', async () => {
    const shops = await Promise.all(Array.from({ length: 8 }, (_, i) => seed(`Shop ${i}`)));
    await Promise.all(shops.flatMap((s) => Array.from({ length: 10 }, () => saveVoucher(s, sale(s.item, 1)))));
    for (const s of shops) {
      const rows = await admin<{ number: string }>('select number from public.vouchers where business_id = $1 order by number', [s.business]);
      expect(rows.map((r) => r.number)).toEqual(Array.from({ length: 10 }, (_, i) => `INV-${String(i + 1).padStart(4, '0')}`));
    }
  });
});

describe('expiry between requests', () => {
  it('refuses the next save once the trial has ended, and accepts it again after activation', async () => {
    const s = await seed('Expiring');
    await saveVoucher(s, sale(s.item, 1));
    await admin(`update public.account_licenses set trial_started_at = now() - interval '73 hours',
                 trial_ends_at = now() - interval '1 hour' where user_id = $1`, [s.user]);
    await expect(saveVoucher(s, sale(s.item, 1))).rejects.toMatchObject({ code: 'KX402' });
    await expect(asUser(s.user, `insert into public.items (business_id, name) values ($1, 'Direct') returning id`, [s.business]))
      .rejects.toMatchObject({ code: 'KX402' });
    const status = await asUser<{ state: string }>(s.user, 'select public.subscription_status($1)', [s.business]);
    expect(status.state).toBe('expired');
    const adm = await newAdmin();
    await activate(adm, s.user, 'pro_3y', `UTR-${randomUUID()}`, randomUUID());
    await expect(saveVoucher(s, sale(s.item, 1))).resolves.toMatchObject({ number: 'INV-0002' });
  });
});
