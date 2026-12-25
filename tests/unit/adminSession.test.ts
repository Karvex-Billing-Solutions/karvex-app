import { describe, expect, it } from 'vitest';
import { ADMIN_IDLE_MS, ADMIN_MAX_MS, adminSessionOver, secondStepAt } from '@/lib/adminSession';

const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (payload: unknown) => `${b64url({ alg: 'HS256' })}.${b64url(payload)}.sig`;

describe('admin session limits', () => {
  it('reads when the authenticator code was entered from the token', () => {
    expect(secondStepAt(token({ amr: [{ method: 'password', timestamp: 100 }, { method: 'totp', timestamp: 200 }] }))).toBe(200_000);
    expect(secondStepAt(token({ amr: [{ method: 'password', timestamp: 100 }] }))).toBeNull();
    expect(secondStepAt('not-a-token')).toBeNull();
  });
  it('ends after 30 idle minutes or 12 hours after the code', () => {
    const now = 1_000_000_000_000;
    expect(adminSessionOver(now, now - 60_000, now - 3600_000)).toBeNull();
    expect(adminSessionOver(now, now - ADMIN_IDLE_MS, now)).toMatch(/30 minutes/);
    expect(adminSessionOver(now, now, now - ADMIN_MAX_MS)).toMatch(/12 hours/);
    expect(adminSessionOver(now, now, null)).toBeNull();
  });
});

describe('token session id', () => {
  it('reads the sign-in a token belongs to', async () => {
    const { tokenSessionId } = await import('@/lib/jwt');
    expect(tokenSessionId(token({ session_id: 'abc-123' }))).toBe('abc-123');
    expect(tokenSessionId(token({}))).toBeNull();
    expect(tokenSessionId('garbage')).toBeNull();
  });
});
