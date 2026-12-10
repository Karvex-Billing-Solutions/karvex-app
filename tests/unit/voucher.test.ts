import { describe, expect, it } from 'vitest';
import { computeTotals, lineAmounts, lineError, rateWise } from '@/lib/voucher';

const line = (qty: number, price: number, gstRate: number, discount = 0) => ({ qty, price, gstRate, discount });

describe('line amounts (GST and discount)', () => {
  it('applies discount before GST and rounds each step to the paisa', () => {
    // gross 3 × 33.33 = 99.99; discount 10% = 9.999 → 10.00; taxable 89.99; GST 18% = 16.1982 → 16.20
    expect(lineAmounts(line(3, 33.33, 18, 10))).toEqual({ gross: 99.99, discount: 10, taxable: 89.99, tax: 16.2, amount: 106.19 });
  });

  it('handles fractional quantities and rates', () => {
    // 1.255 × 99.99 = 125.487... → 125.49; GST 0.25% = 0.3137 → 0.31
    const a = lineAmounts(line(1.255, 99.99, 0.25));
    expect(a.taxable).toBe(125.49);
    expect(a.tax).toBe(0.31);
  });

  it('rounds half away from zero like PostgreSQL', () => {
    // 0.5 paise boundary: taxable 0.25 at 18% = 0.045 → 0.05 (Math.round on floats can give 0.04)
    expect(lineAmounts(line(1, 0.25, 18)).tax).toBe(0.05);
    expect(lineAmounts(line(1, 1.005, 0)).taxable).toBe(1.01);
  });

  it('100% discount gives zero', () => {
    expect(lineAmounts(line(5, 10, 18, 100))).toMatchObject({ taxable: 0, tax: 0, amount: 0 });
  });
});

describe('bill totals', () => {
  it('splits CGST/SGST per line and rounds the bill total to the rupee', () => {
    const lines = [line(1, 10.01, 5), line(1, 10.01, 5)]; // tax 0.50 each → CGST 0.25 + SGST 0.25 per line
    const t = computeTotals(lines, false);
    expect(t.gst).toBe(1);
    expect(t.cgst).toBe(0.5);
    expect(t.sgst).toBe(0.5);
    expect(t.igst).toBe(0);
    expect(t.total).toBe(21);
    expect(t.roundOff).toBe(-0.02);
  });

  it('uses IGST only between states', () => {
    const t = computeTotals([line(2, 50, 12)], true);
    expect(t).toMatchObject({ taxable: 100, gst: 12, igst: 12, cgst: 0, sgst: 0, total: 112, roundOff: 0 });
  });

  it('odd tax paise go to SGST on each line', () => {
    // tax 0.05 → CGST 0.03 (half rounded up), SGST 0.02
    const t = computeTotals([line(1, 0.25, 18)], false);
    expect(t.cgst).toBe(0.03);
    expect(t.sgst).toBe(0.02);
  });

  it('totals stay exact over many lines', () => {
    const lines = Array.from({ length: 200 }, () => line(0.1, 0.1, 18));
    const t = computeTotals(lines, false);
    expect(t.taxable).toBe(2); // 0.01 × 200
    expect(t.gst).toBe(0); // 0.0018 → 0.00 per line
  });

  it('rate-wise summary matches the totals', () => {
    const v = { interState: false, lines: [line(1, 100, 18), line(2, 50, 5), line(1, 10, 18, 50)] };
    const rows = rateWise([v]);
    const t = computeTotals(v.lines, false);
    const sum = rows.reduce((s, r) => s + r.tax * 100, 0) / 100;
    expect(sum).toBe(t.gst);
    expect(rows.map((r) => r.rate)).toEqual([5, 18]);
  });
});

describe('line validation (mirrors the database)', () => {
  it('refuses values the server would refuse', () => {
    expect(lineError({ ...line(0, 1, 18), name: 'X' })).toMatch(/more than 0/);
    expect(lineError({ ...line(1.0001, 1, 18), name: 'X' })).toMatch(/3 decimal/);
    expect(lineError({ ...line(1, 1.001, 18), name: 'X' })).toMatch(/2 decimal/);
    expect(lineError({ ...line(1, -1, 18), name: 'X' })).toMatch(/negative/);
    expect(lineError({ ...line(1, 1, 18, 101), name: 'X' })).toMatch(/between 0 and 100/);
    expect(lineError({ ...line(1, 1, 18, 5), name: 'X' })).toBe('');
  });
});
