import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { admin, asUser, pool, sale, saveVoucher, seed } from './db';

afterAll(() => pool.end());

describe('concurrent invoice creation', () => {
  it('gives 25 simultaneous sales 25 different, gap-free numbers', async () => {
    const s = await seed('Numbers');
    const results = await Promise.all(Array.from({ length: 25 }, () => saveVoucher(s, sale(s.item, 1))));
    const numbers = results.map((r) => r.number);
    expect(new Set(numbers).size).toBe(25);
    const seqs = numbers.map((n) => Number(n.replace(/\D/g, ''))).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 25 }, (_, i) => seqs[0] + i));
  });

  it('never reuses a number after cancellation', async () => {
    const s = await seed('NoReuse');
    const a = await saveVoucher(s, sale(s.item, 1));
    await asUser(s.user, 'select public.cancel_voucher($1, $2, $3)', [s.business, a.id, 'test']);
    const b = await saveVoucher(s, sale(s.item, 1));
    expect(b.number).not.toBe(a.number);
    await expect(saveVoucher(s, sale(s.item, 1, 100, { number: a.number }))).rejects.toThrow(/already used/);
  });
});

describe('concurrent stock changes', () => {
  it('sells exactly the available stock when 20 sales race for it', async () => {
    const s = await seed('Race');
    // 100 in stock; 20 sales of 10 each: exactly 10 can succeed.
    const settled = await Promise.allSettled(Array.from({ length: 20 }, () => saveVoucher(s, sale(s.item, 10))));
    const ok = settled.filter((r) => r.status === 'fulfilled').length;
    expect(ok).toBe(10);
    for (const r of settled) if (r.status === 'rejected') expect(String(r.reason)).toMatch(/stock/i);
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(0);
  });

  it('keeps every adjustment when 40 adjustments run at once', async () => {
    const s = await seed('Adjust');
    const changes = [...Array(20).fill(1), ...Array(20).fill(-1)];
    await Promise.all(changes.map((c) => asUser(s.user, 'select public.adjust_stock($1, $2, $3, $4, $5)', [s.business, s.item, c, 'count', randomUUID()])));
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(100);
    const moves = await admin<{ change: string; balance_after: string }>(
      `select change, balance_after from stock_movements where item_id = $1 and kind = 'Adjustment' order by created_at, id`, [s.item]);
    expect(moves).toHaveLength(40);
    // The ledger of movements adds up to the item's stock.
    const [{ total }] = await admin<{ total: string }>('select sum(change) as total from stock_movements where item_id = $1', [s.item]);
    expect(Number(total)).toBe(100);
  });

  it('refuses an adjustment that would make stock negative', async () => {
    const s = await seed('Negative');
    await expect(asUser(s.user, 'select public.adjust_stock($1, $2, $3, $4, $5)', [s.business, s.item, -101, 'loss', randomUUID()]))
      .rejects.toThrow();
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(100);
  });
});

describe('duplicate submissions', () => {
  it('saves a sale once when the same request arrives 8 times at once', async () => {
    const s = await seed('DupSale');
    const payload = sale(s.item, 2);
    const settled = await Promise.allSettled(Array.from({ length: 8 }, () => saveVoucher(s, payload)));
    const ids = new Set(settled.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<{ id: string }>).value.id));
    expect(ids.size).toBe(1);
    const [{ n }] = await admin<{ n: string }>('select count(*) as n from vouchers where business_id = $1', [s.business]);
    expect(Number(n)).toBe(1);
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(98);
  });

  it('records a payment once when it is submitted 8 times at once', async () => {
    const s = await seed('DupPay');
    const bill = await saveVoucher(s, sale(s.item, 1));
    const p = { idempotency_key: randomUUID(), kind: 'In', party_id: s.customer, date: '2026-06-16', amount: 50, mode: 'UPI', reference: '', note: '', voucher_id: bill.id };
    await Promise.allSettled(Array.from({ length: 8 }, () =>
      asUser(s.user, 'select public.save_payment($1, $2, $3)', [s.business, null, JSON.stringify(p)])));
    const rows = await admin('select id from payments where business_id = $1', [s.business]);
    expect(rows).toHaveLength(1);
  });

  it('refuses a payment above what is due, even when two race', async () => {
    const s = await seed('Overpay');
    const bill = await saveVoucher(s, sale(s.item, 1)); // total 118
    const pay = () => asUser(s.user, 'select public.save_payment($1, $2, $3)', [s.business, null, JSON.stringify({
      idempotency_key: randomUUID(), kind: 'In', party_id: s.customer, date: '2026-06-16', amount: 100, mode: 'Cash', voucher_id: bill.id,
    })]);
    const settled = await Promise.allSettled([pay(), pay()]);
    expect(settled.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('transaction rollback', () => {
  it('leaves nothing behind when one line of a bill is invalid', async () => {
    const s = await seed('Rollback');
    const payload = sale(s.item, 5);
    payload.lines.push({ item_id: randomUUID(), qty: 1, price: 1, discount: 0, gst_rate: 18 });
    await expect(saveVoucher(s, payload)).rejects.toThrow(/no longer exists/);
    const [{ n }] = await admin<{ n: string }>('select count(*) as n from vouchers where business_id = $1', [s.business]);
    expect(Number(n)).toBe(0);
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(100);
    // The number was not used up either.
    const ok = await saveVoucher(s, sale(s.item, 1));
    expect(ok.number).toMatch(/0*1$/);
  });
});
