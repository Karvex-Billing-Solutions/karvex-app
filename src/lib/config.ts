
export type Product = 'suite' | 'shop';
export const PRODUCT_NAMES: Record<Product, string> = { suite: 'KARVEX', shop: 'KARVEX Shop' };
/** This app is KARVEX. KARVEX Shop accounts share the database but use their own app (repo karvex-medical). */
export const PRODUCT: Product = 'suite';
export const APP_NAME = PRODUCT_NAMES[PRODUCT];
export const SUPPORT_EMAIL = 'supportkarvexglobal@gmail.com';
