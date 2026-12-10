import pg from 'pg';
import { randomUUID } from 'node:crypto';

const host = process.env.TEST_PGHOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Integration tests only run against a local database');

export const config = {
  host, port: Number(process.env.TEST_PGPORT || 54329), user: process.env.TEST_PGUSER || 'postgres',
  database: process.env.TEST_PGDATABASE || 'karvex_test',
};

export const pool = new pg.Pool({ ...config, max: 40 });

/** Runs one call the way PostgREST would: its own transaction, as the signed-in user. */
export async function asUser<T = unknown>(userId: string, sql: string, params: unknown[] = []): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('select tests.login_as($1)', [userId]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows[0] ? (Object.values(r.rows[0])[0] as T) : (undefined as T);
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

export interface Seed { user: string; business: string; customer: string; supplier: string; item: string }

export async function seed(name = 'Biz'): Promise<Seed> {
  const [{ id: user }] = await admin<{ id: string }>('select tests.create_user($1) as id', [`${randomUUID()}@test.local`]);
  const [{ s }] = await admin<{ s: Record<string, string> }>('select tests.seed_business($1, $2) as s', [user, name]);
  return { user, business: s.business, customer: s.customer, supplier: s.supplier, item: s.item };
}

export const sale = (item: string, qty: number, price = 100, extra: Record<string, unknown> = {}) => ({
  idempotency_key: randomUUID(), kind: 'Sale', party_name: 'Customer One', date: '2026-06-15', place_of_supply: '27',
  paid_now: 0, pay_mode: 'Cash',
  lines: [{ item_id: item, qty, price, discount: 0, gst_rate: 18 }],
  ...extra,
});

export const saveVoucher = (s: Seed, payload: unknown, id: string | null = null) =>
  asUser<{ id: string; number: string }>(s.user, 'select public.save_voucher($1, $2, $3)', [s.business, id, JSON.stringify(payload)]);
