import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { computeTotals, lineAmounts } from '@/lib/voucher';
import { admin, asUser, pool, sale, saveVoucher, seed } from './db';

afterAll(() => pool.end());

// Deterministic pseudo-random numbers, so a failure can be reproduced.
function rng(seedValue: number) {
  let x = seedValue;
  return () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
}

describe('browser preview equals what the database stores', () => {
  it('matches on 150 random bills (discounts, fractional quantities, all GST rates, both supply types)', async () => {
    const s = await seed('Parity');
    const r = rng(42);
    const rates = [0, 0.25, 3, 5, 12, 18, 28, 40];
    for (let b = 0; b < 150; b++) {
      const inter = r() < 0.4;
      const lines = Array.from({ length: 1 + Math.floor(r() * 6) }, () => ({
        item_id: s.item,
        qty: Math.round((0.001 + r() * 50) * 1000) / 1000,
        price: Math.round(r() * 100000) / 100,
        discount: r() < 0.5 ? 0 : Math.round(r() * 10000) / 100,
        gst_rate: rates[Math.floor(r() * rates.length)],
      }));
      const saved = await saveVoucher(s, {
        idempotency_key: randomUUID(), kind: 'Purchase', number: `P-${b}`, party_name: 'Supplier One', date: '2026-06-15',
        place_of_supply: inter ? '29' : '27', lines,
      });
      const [v] = await admin<Record<string, string>>('select * from vouchers where id = $1', [saved.id]);
      const t = computeTotals(lines.map((l) => ({ qty: l.qty, price: l.price, discount: l.discount, gstRate: l.gst_rate })), inter);
      expect({ taxable: +v.taxable, gst: +v.gst, cgst: +v.cgst, sgst: +v.sgst, igst: +v.igst, roundOff: +v.round_off, total: +v.total })
        .toEqual({ taxable: t.taxable, gst: t.gst, cgst: t.cgst, sgst: t.sgst, igst: t.igst, roundOff: t.roundOff, total: t.total });
      const stored = await admin<Record<string, string>>('select qty, price, discount, gst_rate, taxable, tax, amount from voucher_lines where voucher_id = $1 order by position', [saved.id]).catch(() => null)
        ?? await admin<Record<string, string>>('select qty, price, discount, gst_rate, taxable, tax, amount from voucher_lines where voucher_id = $1', [saved.id]);
      for (const l of stored) {
        const a = lineAmounts({ qty: +l.qty, price: +l.price, discount: +l.discount, gstRate: +l.gst_rate });
        expect([+l.taxable, +l.tax, +l.amount]).toEqual([a.taxable, a.tax, a.amount]);
      }
    }
  });

  it('ignores totals sent by the client', async () => {
    const s = await seed('Tamper');
    const saved = await saveVoucher(s, { ...sale(s.item, 1), total: 1, taxable: 1, gst: 0, lines: [{ item_id: s.item, qty: 1, price: 100, discount: 0, gst_rate: 18, amount: 1 }] });
    const [v] = await admin<{ total: string }>('select total from vouchers where id = $1', [saved.id]);
    expect(Number(v.total)).toBe(118);
  });
});

describe('ledger accuracy', () => {
  it('party balance, statement and bill balances agree after sales, payments, edits and cancellations', async () => {
    const s = await seed('Ledger');
    await admin('update parties set opening_balance = 500 where id = $1', [s.customer]);
    const a = await saveVoucher(s, sale(s.item, 2, 100, { paid_now: 36 })); // 236, 36 paid with bill
    const b = await saveVoucher(s, sale(s.item, 1, 50)); // 59
    const c = await saveVoucher(s, sale(s.item, 3, 10)); // 35.4 → 35
    await asUser(s.user, 'select public.save_payment($1, null, $2)', [s.business, JSON.stringify({
      idempotency_key: randomUUID(), kind: 'In', party_id: s.customer, date: '2026-06-20', amount: 100, mode: 'UPI', voucher_id: a.id })]);
    const onAccount = await asUser<string>(s.user, 'select public.save_payment($1, null, $2)', [s.business, JSON.stringify({
      idempotency_key: randomUUID(), kind: 'In', party_id: s.customer, date: '2026-06-21', amount: 40, mode: 'Cash' })]);
    await asUser(s.user, 'select public.cancel_voucher($1, $2, $3)', [s.business, c.id, 'wrong']);
    await asUser(s.user, 'select public.cancel_payment($1, $2, $3)', [s.business, onAccount, 'duplicate']);
    // Edit b: 2 units instead of 1 → 118.
    await saveVoucher(s, { ...sale(s.item, 2, 50), number: b.number }, b.id);

    const expected = 500 + 236 + 118 - 36 - 100; // = 718
    const [row] = await admin<{ balance: string }>('select balance from party_balance_rows where id = $1', [s.customer]);
    expect(Number(row.balance)).toBe(expected);
    const statement = await asUser<{ rows: { balance: number }[] }>(s.user, 'select public.party_statement($1, $2)', [s.business, s.customer]);
    expect(Number(statement.rows.at(-1)!.balance)).toBe(expected);
    const bills = await admin<{ id: string; balance: string; status: string }>('select id, balance, status from bill_rows where business_id = $1', [s.business]);
    const byId = Object.fromEntries(bills.map((x) => [x.id, x]));
    expect(Number(byId[a.id].balance)).toBe(100);
    expect(byId[c.id].status).toBe('Cancelled');
    // Stock: 100 − 2 − 2 (edited b) = 96; cancelled c returned its 3.
    const [{ stock }] = await admin<{ stock: string }>('select stock from items where id = $1', [s.item]);
    expect(Number(stock)).toBe(96);
  });
});

describe('profit and loss accuracy', () => {
  it('counts only active bills and expenses in the range, with cost saved at sale time', async () => {
    const s = await seed('PnL');
    await saveVoucher(s, sale(s.item, 2, 100)); // revenue 200, cost 2 × 60
    const x = await saveVoucher(s, sale(s.item, 1, 100));
    await asUser(s.user, 'select public.cancel_voucher($1, $2, $3)', [s.business, x.id, 'test']);
    await admin('update items set purchase_price = 999 where id = $1', [s.item]); // later price change must not alter COGS
    await saveVoucher(s, { ...sale(s.item, 1, 100), date: '2026-08-01' }); // outside range
    await asUser(s.user, 'select public.save_expense($1, null, $2)', [s.business, JSON.stringify({ idempotency_key: randomUUID(), date: '2026-06-10', category: 'Rent', description: 'June rent', amount: 30, mode: 'Bank' })]);
    const e2 = await asUser<string>(s.user, 'select public.save_expense($1, null, $2)', [s.business, JSON.stringify({ idempotency_key: randomUUID(), date: '2026-06-11', category: 'Misc', description: 'x', amount: 1000, mode: 'Cash' })]);
    await asUser(s.user, 'select public.cancel_expense($1, $2, $3)', [s.business, e2, 'test']);

    const p = await asUser<Record<string, number>>(s.user, 'select public.pnl($1, $2, $3)', [s.business, '2026-06-01', '2026-06-30']);
    expect(Number(p.revenue)).toBe(200);
    expect(Number(p.cogs)).toBe(120);
    expect(Number(p.grossProfit)).toBe(80);
    expect(Number(p.operatingExpenses)).toBe(30);
    expect(Number(p.netProfit)).toBe(50);
    expect(Number(p.gstOut)).toBe(36);
    expect(Number(p.salesCount)).toBe(1);
  });
});
