import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * The one Supabase client, or null when the app is not configured (the app then shows a
 * configuration error; there is no offline or demo mode).
 *
 * PKCE: sign-in links and password-reset links only work in the browser that asked for them.
 */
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
