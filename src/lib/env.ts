// Build-time settings, validated once. Production builds refuse to start without them (see vite.config.ts),
// and the app shows a configuration error instead of falling back to anything.
import { z } from 'zod';

// No runtime code generation: the Content-Security-Policy forbids eval, and Zod would otherwise
// probe for it (the probe fails safely, but browsers still report a policy violation).
// This module loads before any other schema is defined (supabase.ts imports it first).
z.config({ jitless: true });

const schema = z.object({
  supabaseUrl: z.url().refine((u) => u.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u), {
    message: 'must use https (http only for localhost)',
  }),
  supabaseKey: z
    .string()
    .min(20)
    // Only the publishable (anon) key may ever be in the browser.
    .refine((k) => !k.startsWith('sb_secret_') && !isServiceRoleJwt(k), { message: 'must be the publishable key, never a secret key' }),
  turnstileSiteKey: z.string().optional(),
  sentryDsn: z.string().optional(),
  appEnv: z.enum(['development', 'staging', 'production', 'test']).default('development'),
  // Which KARVEX product this website is: the full app (suite) or KARVEX Shop. Same code, separate deploys.
  product: z.enum(['suite', 'shop']).default('suite'),
}).refine((e) => (e.appEnv !== 'production' && e.appEnv !== 'staging') || !!e.turnstileSiteKey, {
  // A deployed copy without the CAPTCHA refuses to run rather than run without it.
  message: 'staging and production need VITE_TURNSTILE_SITE_KEY',
});

function isServiceRoleJwt(key: string): boolean {
  const part = key.split('.')[1];
  if (!part) return false;
  try {
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role';
  } catch {
    return false;
  }
}

const parsed = schema.safeParse({
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
  supabaseKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  turnstileSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY || undefined,
  sentryDsn: import.meta.env.VITE_SENTRY_DSN || undefined,
  appEnv: import.meta.env.VITE_APP_ENV || undefined,
  product: import.meta.env.VITE_PRODUCT || undefined,
});

/** Settings, or null when they are missing or unsafe. */
export const env = parsed.success ? parsed.data : null;

/** Why the settings were rejected, for the configuration error screen. */
export const envError = parsed.success
  ? ''
  : parsed.error.issues.map((i) => `${i.path.join('.') || 'settings'}: ${i.message}`).join('; ');

/** Cloudflare Turnstile is used on the sign-in screens only when its site key is set. */
export const captchaEnabled = !!env?.turnstileSiteKey;
