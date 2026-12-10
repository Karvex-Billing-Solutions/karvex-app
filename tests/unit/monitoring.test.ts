import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/env', () => ({ env: null, envError: '', captchaEnabled: false }));
const { scrub } = await import('@/lib/monitoring');

describe('error report scrubbing', () => {
  it('removes personal data and credentials', () => {
    const s = scrub('user a.b+c@shop.in GSTIN 27ABCDE1234F1Z5 phone +91 98765 43210 token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc ?access_token=xyz&x=1 sb_publishable_abcdef');
    expect(s).not.toMatch(/a\.b\+c@shop\.in/);
    expect(s).not.toMatch(/27ABCDE1234F1Z5/);
    expect(s).not.toMatch(/98765/);
    expect(s).not.toMatch(/eyJhbGciOiJIUzI1NiJ9/);
    expect(s).not.toMatch(/access_token=xyz/);
    expect(s).not.toMatch(/sb_publishable_abcdef/);
  });
});
