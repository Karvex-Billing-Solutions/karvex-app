// How the KARVEX plan is described on screen. Times are measured against the server's clock (the
// subscription status carries the server time), never the device's, so a wrong device clock cannot
// show a different expiry. The database decides what may be saved; this only describes it.
import type { LicenseState, Subscription } from './api';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Milliseconds left until `endIso`, using the server time captured at `fetchedAt` (device ms) plus the time since. */
export function msLeft(endIso: string | null, serverIso: string, fetchedAt: number, now: number): number {
  if (!endIso) return 0;
  const serverNow = new Date(serverIso).getTime() + Math.max(0, now - fetchedAt);
  return Math.max(0, new Date(endIso).getTime() - serverNow);
}

/** "2 days 5 hours left", "5 hours left", "less than an hour left", "ended". */
export function describeLeft(ms: number): string {
  if (ms <= 0) return 'ended';
  if (ms < HOUR) return 'less than an hour left';
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const d = days ? `${days} day${days === 1 ? '' : 's'}` : '';
  const h = hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '';
  return `${[d, h].filter(Boolean).join(' ')} left`;
}

export const stateLabel: Record<LicenseState, string> = {
  trial: 'Free trial',
  pro: 'Pro',
  expired: 'Expired',
  suspended: 'Suspended',
  none: 'No plan',
};

export const statePill: Record<LicenseState, string> = {
  trial: 'pill-info',
  pro: 'pill-success',
  expired: 'pill-warning',
  suspended: 'pill-danger',
  none: 'pill-neutral',
};

/** Display name of a plan code, e.g. "Pro 3 years". */
/** Display names for plans (the database keeps its own labels). */
export const PLAN_LABELS: Record<string, string> = { trial: 'Free trial', pro_2y: 'Pro 2 years', pro_3y: 'Pro 3 years' };

export function planName(s: Pick<Subscription, 'plans'>, code: string | null): string {
  if (!code) return '';
  return PLAN_LABELS[code] ?? s.plans.find((p) => p.code === code)?.name ?? '';
}

/** Long date with time in Indian time, e.g. "12 Dec 2026, 4:05 pm". */
export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
  });
}

/** Days until a paid plan ends (whole days, rounded down). */
export function daysLeft(ms: number): number {
  return Math.floor(ms / DAY);
}
