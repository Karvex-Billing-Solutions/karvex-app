// Error reporting. Sentry loads only when VITE_SENTRY_DSN is set, and everything sent is scrubbed:
// no request bodies, no cookies, no form values, no emails, phone numbers, GSTINs or tokens.
import { env } from './env';

type Sentry = typeof import('@sentry/react');
let sentry: Sentry | null = null;

const PATTERNS: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/gi, '[gstin]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]'],
  [/\b(?:sb_(?:publishable|secret)_)[\w-]+/g, '[key]'],
  [/(access_token|refresh_token|token|code|apikey)=[^&\s]+/gi, '$1=[redacted]'],
  [/\+?\d[\d\s-]{8,}\d/g, '[number]'],
];

export function scrub(text: string): string {
  return PATTERNS.reduce((s, [re, rep]) => s.replace(re, rep), text);
}

function scrubDeep<T>(v: T): T {
  if (typeof v === 'string') return scrub(v) as T;
  if (Array.isArray(v)) return v.map(scrubDeep) as T;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x)])) as T;
  }
  return v;
}

export async function initMonitoring(): Promise<void> {
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, { kind: 'unhandledrejection' }));
  window.addEventListener('error', (e) => { if (e.error) reportError(e.error, { kind: 'window.error' }); });
  if (!env?.sentryDsn) return;
  try {
    const s = await import('@sentry/react');
    s.init({
      dsn: env.sentryDsn,
      environment: env.appEnv,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      integrations: [],
      beforeBreadcrumb: (b) => (b.category === 'ui.input' || b.category === 'console' ? null : scrubDeep(b)),
      beforeSend: (event) => {
        if (event.request) {
          delete event.request.data;
          delete event.request.cookies;
          delete event.request.headers;
          if (event.request.url) event.request.url = scrub(event.request.url.split('#')[0]);
          delete event.request.query_string;
        }
        delete event.user;
        return scrubDeep(event);
      },
    });
    sentry = s;
  } catch {
    /* monitoring must never break the app */
  }
}

export function reportError(err: unknown, extra?: Record<string, string>): void {
  if (import.meta.env.DEV) console.error(err, extra);
  if (!sentry) return;
  try {
    sentry.captureException(err instanceof Error ? err : new Error(scrub(String(err))), { extra: scrubDeep(extra ?? {}) });
  } catch { /* ignore */ }
}

/** Forget the signed-in user's context on sign-out. */
export function resetMonitoring(): void {
  try { sentry?.getCurrentScope().clear(); } catch { /* ignore */ }
}
