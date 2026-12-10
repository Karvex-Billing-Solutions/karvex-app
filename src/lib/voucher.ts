// Bill arithmetic. Kept free of React so the same rules can move to the backend.
import { round2 } from './format';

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

export function lineAmounts(l: LineInput): LineAmounts {
  const gross = (l.qty || 0) * (l.price || 0);
  const discount = (gross * (l.discount || 0)) / 100;
  const taxable = gross - discount;
  const tax = (taxable * (l.gstRate || 0)) / 100;
  return { gross: round2(gross), discount: round2(discount), taxable: round2(taxable), tax: round2(tax), amount: round2(taxable + tax) };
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

/** Same state → CGST + SGST (half each). Different state → IGST. */
export function computeTotals(lines: LineInput[], interState: boolean): Totals {
  let subtotal = 0, discount = 0, taxable = 0, gst = 0;
  for (const l of lines) {
    const a = lineAmounts(l);
    subtotal += a.gross; discount += a.discount; taxable += a.taxable; gst += a.tax;
  }
  subtotal = round2(subtotal); discount = round2(discount); taxable = round2(taxable); gst = round2(gst);
  const exact = round2(taxable + gst);
  const total = Math.round(exact);
  const cgst = interState ? 0 : round2(gst / 2);
  const sgst = interState ? 0 : round2(gst - cgst);
  return { subtotal, discount, taxable, gst, cgst, sgst, igst: interState ? gst : 0, roundOff: round2(total - exact), total };
}

export interface RateRow { rate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }

/** GST grouped by rate, for GST reports and invoice tax summaries. */
export function rateWise(vouchers: { interState: boolean; lines: LineInput[] }[]): RateRow[] {
  const map = new Map<number, { rate: number; taxable: number; intra: number; igst: number }>();
  for (const v of vouchers) {
    for (const l of v.lines) {
      const a = lineAmounts(l);
      const row = map.get(l.gstRate) ?? { rate: l.gstRate, taxable: 0, intra: 0, igst: 0 };
      row.taxable += a.taxable;
      if (v.interState) row.igst += a.tax; else row.intra += a.tax;
      map.set(l.gstRate, row);
    }
  }
  return [...map.values()]
    .sort((a, b) => a.rate - b.rate)
    .map((r) => {
      // Split same-state tax so CGST + SGST always equals the tax exactly.
      const intra = round2(r.intra);
      const cgst = round2(intra / 2);
      const igst = round2(r.igst);
      return { rate: r.rate, taxable: round2(r.taxable), cgst, sgst: round2(intra - cgst), igst, tax: round2(intra + igst) };
    });
}
