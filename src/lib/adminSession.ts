/* Admin sign-ins are kept short, as in most admin tools: they end after 30 minutes without activity,
 * and 12 hours after the authenticator code was entered, whatever happens. Enforced in the browser on the
 * admin panel; every admin action is still checked by the database. */
export const ADMIN_IDLE_MS = 30 * 60_000;
export const ADMIN_MAX_MS = 12 * 3600_000;

/** When this sign-in's authenticator code was entered (ms), from the access token's amr claim. */
export function secondStepAt(accessToken: string): number | null {
  try {
    const part = accessToken.split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const amr = (JSON.parse(atob(b64)).amr ?? []) as { method?: string; timestamp?: number }[];
    const times = amr.filter((a) => a.method === 'totp' && typeof a.timestamp === 'number').map((a) => a.timestamp! * 1000);
    return times.length ? Math.max(...times) : null;
  } catch {
    return null;
  }
}

/** Why the admin sign-in has to end now, or null. */
export function adminSessionOver(now: number, lastActivity: number, codeAt: number | null): string | null {
  if (now - lastActivity >= ADMIN_IDLE_MS) return 'You were signed out of administration after 30 minutes without activity.';
  if (codeAt !== null && now - codeAt >= ADMIN_MAX_MS) return 'Administration sign-ins last 12 hours. Please sign in again.';
  return null;
}
