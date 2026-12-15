import { env } from '@/lib/env';

export type Product = 'suite' | 'shop';
export const PRODUCT_NAMES: Record<Product, string> = { suite: 'KARVEX', shop: 'KARVEX Shop' };
/** The product this website serves, set at build time by VITE_PRODUCT. */
export const PRODUCT: Product = env?.product ?? 'suite';
export const APP_NAME = PRODUCT_NAMES[PRODUCT];
/** KARVEX Shop: simple billing without GST, purchases or ledgers. */
export const IS_SHOP = PRODUCT === 'shop';
export const SUPPORT_EMAIL = 'team@karvex.in';
