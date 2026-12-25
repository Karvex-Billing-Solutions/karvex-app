import { describe, expect, it } from 'vitest';
import { customerAppUrl, isAdminAddress } from '@/lib/config';

describe('admin address', () => {
  it('on the production domain, only admin.karvexglobal.in shows the admin panel', () => {
    expect(isAdminAddress('admin.karvexglobal.in', '/')).toBe(true);
    expect(isAdminAddress('admin.karvexglobal.in', '/anything')).toBe(true);
    expect(isAdminAddress('app.karvexglobal.in', '/admin')).toBe(false);
    expect(isAdminAddress('app.karvexglobal.in', '/')).toBe(false);
    expect(isAdminAddress('karvexglobal.in', '/admin')).toBe(false);
  });
  it('elsewhere (local, staging) it is the /admin page', () => {
    expect(isAdminAddress('127.0.0.1', '/admin')).toBe(true);
    expect(isAdminAddress('karvex-staging.example.workers.dev', '/admin/')).toBe(true);
    expect(isAdminAddress('127.0.0.1', '/')).toBe(false);
    expect(isAdminAddress('notkarvexglobal.in', '/admin')).toBe(true);
  });
  it('links back to the customer app', () => {
    expect(customerAppUrl('admin.karvexglobal.in')).toBe('https://app.karvexglobal.in/');
    expect(customerAppUrl('127.0.0.1')).toBe('/');
  });
});
