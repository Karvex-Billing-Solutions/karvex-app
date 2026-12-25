import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * The one Supabase client, or null when the app is not configured (the app then shows a
 * configuration error; there is no offline or demo mode).
 *
 * PKCE: sign-in links and password-reset links only work in the browser that asked for them.
 */
/**
 * What the address says about an email link, read before the client starts and tidies the address:
 * 'confirmed' = the sign-up confirmation link was opened (Supabase has confirmed the email and sent the
 * visitor back with a code), 'expired' = the link was refused (too old, or already used).
 * A password-reset link comes back to /reset-password and is handled separately.
 */
export type EmailLink = 'confirmed' | 'expired' | null;
function readEmailLink(): EmailLink {
  if (typeof window === 'undefined' || window.location.pathname !== '/') return null;
  const q = new URLSearchParams(`${window.location.search}&${window.location.hash.slice(1)}`);
  if (q.get('error_code') || q.get('error')) return 'expired';
  if (q.has('code') || q.get('type') === 'signup') return 'confirmed';
  return null;
}
const arrivedBy: EmailLink = readEmailLink();
let emailLinkDone = false;
/** The email link this page was opened with, until the app has dealt with it once. Later page changes inside the app never see it again. */
export const pendingEmailLink = (): EmailLink => (emailLinkDone ? null : arrivedBy);
export const finishEmailLink = () => { emailLinkDone = true; };

export const supabase: SupabaseClient | null = env
  ? createClient(env.supabaseUrl, env.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    })
  : null;

export const supabaseConfigured = supabase !== null;

/** The client, for code that only runs once the app is configured. */
export function db(): SupabaseClient {
  if (!supabase) throw new Error('KARVEX is not configured');
  return supabase;
}

// A password-reset link is reported once, while the client starts up. Listen from the start so the
// event is never missed, and let the app ask for it once it has rendered.
let recoveryPending = false;
supabase?.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') recoveryPending = true;
});

/** True once if this page load came from a valid password-reset link opened in this browser. */
export function takeRecovery(): boolean {
  const r = recoveryPending;
  recoveryPending = false;
  return r;
}

/**
 * Checks an account's password without touching this browser's session: it signs in on a separate,
 * unsaved client and ends that sign-in at once. Returns Supabase's error message, or null when right.
 */
export async function checkPassword(email: string, password: string, captchaToken?: string): Promise<string | null> {
  if (!env) return 'The app is not configured';
  const probe = createClient(env.supabaseUrl, env.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'karvex-password-check' },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password, options: { captchaToken } });
  if (error) return error.message;
  await probe.auth.signOut({ scope: 'local' });
  return null;
}
