// Exact decimal arithmetic for bills, matching PostgreSQL NUMERIC rounding (half away from zero).
// Amounts are held as whole paise (BigInt), quantities as thousandths and percentages as hundredths,
// so a preview in the browser always equals what the database stores.

const TEN = 10n;

/**
 * Parses a number into an integer scaled by 10^scale, e.g. ("12.5", 2) → 1250n.
 * Returns null when it has more decimals than allowed or is not a finite decimal.
 */
export function toScaled(value: number | string, scale: number): bigint | null {
  const s = typeof value === 'number' ? numberToPlain(value) : value.trim();
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null;
  const frac = (m[3] ?? '').replace(/0+$/, '');
  if (frac.length > scale) return null;
  const digits = (m[2] || '0') + frac.padEnd(scale, '0');
  const n = BigInt(digits);
  return m[1] === '-' ? -n : n;
}

/** Like toScaled, but rounds extra decimals half away from zero instead of refusing them. */
export function toScaledRounded(value: number | string, scale: number): bigint {
  const exact = toScaled(value, scale);
  if (exact !== null) return exact;
  // More decimals than allowed (e.g. 0.1 + 0.2 = 0.30000000000000004): keep them all, then round once.
  const s = typeof value === 'number' ? numberToPlain(value) : value.trim();
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return 0n;
  const frac = m[3] ?? '';
  const all = BigInt((m[2] || '0') + frac);
  const rounded = roundDiv(all, TEN ** BigInt(frac.length - scale));
  return m[1] === '-' ? -rounded : rounded;
}

/** Plain decimal text for a JS number (no exponent), using its shortest exact representation. */
function numberToPlain(n: number): string {
  if (!Number.isFinite(n)) return 'NaN';
  const s = String(n);
  if (!/e/i.test(s)) return s;
  // Expand exponent notation, e.g. 1e-7 → 0.0000001.
  const [mant, expStr] = s.toLowerCase().split('e');
  const exp = Number(expStr);
  const neg = mant.startsWith('-');
  const [ip, fp = ''] = mant.replace('-', '').split('.');
  const all = ip + fp;
  const point = ip.length + exp;
  let out: string;
  if (point <= 0) out = '0.' + '0'.repeat(-point) + all;
  else if (point >= all.length) out = all + '0'.repeat(point - all.length);
  else out = all.slice(0, point) + '.' + all.slice(point);
  return (neg ? '-' : '') + out;
}

/** a / b rounded half away from zero (b > 0). */
export function roundDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  if (r === 0n) return q;
  const twice = (r < 0n ? -r : r) * 2n;
  if (twice >= b) return a < 0n ? q - 1n : q + 1n;
  return q;
}

/** Paise → rupees as a number (exact for any amount a bill can hold). */
export const fromPaise = (p: bigint): number => Number(p) / 100;

/** Rupees → paise, rounding to the nearest paisa. */
export const toPaise = (rupees: number): bigint => toScaledRounded(rupees, 2);
