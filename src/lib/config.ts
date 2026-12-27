
export type Product = 'suite' | 'shop';
export const PRODUCT_NAMES: Record<Product, string> = { suite: 'KARVEX', shop: 'KARVEX Shop' };
/** This app is KARVEX. KARVEX Shop accounts share the database but use their own app (repo karvex-medical). */
export const PRODUCT: Product = 'suite';
export const APP_NAME = PRODUCT_NAMES[PRODUCT];
export const SUPPORT_EMAIL = 'supportkarvexglobal@gmail.com';
export const SUPPORT_PHONE = '+91 97415 09434';

/* Where administration lives. On the production domain it has its own address (admin.karvexglobal.in),
 * so it can sit behind Cloudflare Access and keeps its own sign-in; the customer app has no /admin there.
 * Anywhere else (local, staging, tests) it is the /admin page of the same app. Who may use it is decided
 * by the database either way. */
const PROD_DOMAIN = 'karvexglobal.in';
export const ADMIN_HOST = `admin.${PROD_DOMAIN}`;
const APP_HOST = `app.${PROD_DOMAIN}`;
const onProdDomain = (host: string) => host === PROD_DOMAIN || host.endsWith(`.${PROD_DOMAIN}`);

/** True when this address shows the admin panel. */
export function isAdminAddress(host: string, path: string): boolean {
  return onProdDomain(host) ? host === ADMIN_HOST : path.replace(/\/$/, '') === '/admin';
}

/* The staging database (Supabase project karvex-billing-app), used by local development and the staging site. */
const STAGING_DB_HOST = 'buekdcijlltntijvvvmw.supabase.co';

/** Whether the admin panel is working on test data. Decided by the database the app is connected to, not by
 * the web address, so a local copy pointed at production is not shown as staging. Anything not known to be
 * a test database counts as production. */
export function isTestDatabase(supabaseUrl: string | undefined): boolean {
  try {
    return [STAGING_DB_HOST, 'localhost', '127.0.0.1'].includes(new URL(supabaseUrl ?? '').hostname);
  } catch {
    return false;
  }
}

/** The customer app's home, as a link from the admin panel. */
export function customerAppUrl(host: string): string {
  return onProdDomain(host) ? `https://${APP_HOST}/` : '/';
}
