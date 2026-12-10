// Bill arithmetic, identical to save_voucher in the database (exact paise, half away from zero):
//   gross    = round(qty × price, 2)
//   discount = round(gross × discount% / 100, 2)
//   taxable  = gross − discount
//   tax      = round(taxable × GST% / 100, 2)
//   CGST     = round(tax / 2, 2), SGST = tax − CGST (same state); IGST = tax (other state)
//   total    = round(Σ taxable + Σ tax, 0), round off = total − exact
// The database recomputes and stores these; the browser uses them only to preview.
import { fromPaise, roundDiv, toScaledRounded } from './money';

export interface LineInput {
  qty: number;
  price: number;
  discount: number; // percent
  gstRate: number; // percent
}

export interface LineAmounts {
  gross: number;
  discount: number;
  taxable: number;
  tax: number;
  amount: number;
}

interface LinePaise { gross: bigint; discount: bigint; taxable: bigint; tax: bigint }

function linePaise(l: LineInput): LinePaise {
  const qty = toScaledRounded(l.qty || 0, 3); // thousandths
  const price = toScaledRounded(l.price || 0, 2); // paise
  const disc = toScaledRounded(l.discount || 0, 2); // hundredths of a percent
  const rate = toScaledRounded(l.gstRate || 0, 2);
  const gross = roundDiv(qty * price, 1000n);
  const discount = roundDiv(gross * disc, 10000n);
  const taxable = gross - discount;
  const tax = roundDiv(taxable * rate, 10000n);
  return { gross, discount, taxable, tax };
}

export function lineAmounts(l: LineInput): LineAmounts {
  const p = linePaise(l);
  return { gross: fromPaise(p.gross), discount: fromPaise(p.discount), taxable: fromPaise(p.taxable), tax: fromPaise(p.tax), amount: fromPaise(p.taxable + p.tax) };
}

export interface Totals {
  subtotal: number; // before discount
  discount: number;
  taxable: number;
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number; // rounded to the nearest rupee
}

/** Same state → CGST + SGST (half each, per line). Different state → IGST. */
export function computeTotals(lines: LineInput[], interState: boolean): Totals {
  let subtotal = 0n, discount = 0n, taxable = 0n, gst = 0n, cgst = 0n;
  for (const l of lines) {
    const p = linePaise(l);
    subtotal += p.gross; discount += p.discount; taxable += p.taxable; gst += p.tax;
    if (!interState) cgst += roundDiv(p.tax, 2n);
  }
  const exact = taxable + gst;
  const total = roundDiv(exact, 100n) * 100n;
  return {
    subtotal: fromPaise(subtotal), discount: fromPaise(discount), taxable: fromPaise(taxable), gst: fromPaise(gst),
    cgst: fromPaise(cgst), sgst: fromPaise(interState ? 0n : gst - cgst), igst: fromPaise(interState ? gst : 0n),
    roundOff: fromPaise(total - exact), total: fromPaise(total),
  };
}

export interface RateRow { rate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }

/** GST grouped by rate, for invoice tax summaries. Splits each line's tax the same way as the totals. */
export function rateWise(vouchers: { interState: boolean; lines: LineInput[] }[]): RateRow[] {
  const map = new Map<number, { taxable: bigint; cgst: bigint; sgst: bigint; igst: bigint }>();
  for (const v of vouchers) {
    for (const l of v.lines) {
      const p = linePaise(l);
      const row = map.get(l.gstRate) ?? { taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n };
      row.taxable += p.taxable;
      if (v.interState) row.igst += p.tax;
      else {
        const c = roundDiv(p.tax, 2n);
        row.cgst += c;
        row.sgst += p.tax - c;
      }
      map.set(l.gstRate, row);
    }
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rate, r]) => ({
      rate, taxable: fromPaise(r.taxable), cgst: fromPaise(r.cgst), sgst: fromPaise(r.sgst), igst: fromPaise(r.igst),
      tax: fromPaise(r.cgst + r.sgst + r.igst),
    }));
}

/** Why a line would be refused by the database, or '' if it is fine. */
export function lineError(l: LineInput & { name: string }): string {
  const decimals = (n: number) => (String(n).split('.')[1] ?? '').length;
  if (!(l.qty > 0)) return `Quantity for ${l.name} must be more than 0`;
  if (decimals(l.qty) > 3) return `Quantity for ${l.name} can have at most 3 decimal places`;
  if (!(l.price >= 0)) return `Price for ${l.name} cannot be negative`;
  if (decimals(l.price) > 2) return `Price for ${l.name} can have at most 2 decimal places`;
  if (!(l.discount >= 0 && l.discount <= 100)) return `Discount for ${l.name} must be between 0 and 100%`;
  if (decimals(l.discount) > 2) return `Discount for ${l.name} can have at most 2 decimal places`;
  return '';
}
