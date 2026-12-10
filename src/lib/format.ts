// Money, date and number helpers shared by every screen.

/** Rounds to paise, avoiding floating-point drift (1.005 → 1.01). */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** ₹1,23,456.5 — Indian grouping, up to 2 decimals. */
export const formatINR = (n: number): string => {
  const v = round2(n || 0);
  return (v < 0 ? '-' : '') + '₹' + Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

/** 1,23,456.50 — always 2 decimals, no symbol (for invoices). */
export const formatAmount = (n: number): string =>
  round2(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Local-time YYYY-MM-DD (avoids the UTC shift of toISOString in IST). */
export const toISODate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const parseISODate = (s: string): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

export const todayISO = (): string => toISODate(new Date());

/** 05 Dec 2026 */
export const fmtDay = (iso: string): string =>
  iso ? parseISODate(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

/** 05 Dec */
export const fmtShort = (iso: string): string =>
  iso ? parseISODate(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';

/** First day of the current financial year, given a start like "04-01". */
export function financialYearStart(fiscalYearStart: string, today = new Date()): string {
  const [m, d] = fiscalYearStart.split('-').map(Number);
  let start = new Date(today.getFullYear(), (m || 4) - 1, d || 1);
  if (start > today) start = new Date(today.getFullYear() - 1, (m || 4) - 1, d || 1);
  return toISODate(start);
}

export const monthStart = (today = new Date()): string => toISODate(new Date(today.getFullYear(), today.getMonth(), 1));

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[\d\s+()-]{8,}$/;
