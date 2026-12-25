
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

/** The customer app's home, as a link from the admin panel. */
export function customerAppUrl(host: string): string {
  return onProdDomain(host) ? `https://${APP_HOST}/` : '/';
}
