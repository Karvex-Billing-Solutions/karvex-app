import { describe, expect, it } from 'vitest';
import { INVITE_ROLES, inviteMessage } from '@/lib/members';

describe('inviting members', () => {
  it('never offers the owner role', () => {
    expect(INVITE_ROLES).toEqual(['staff', 'accountant']);
  });
  it('tells the person which email to use, where to go and until when', () => {
    const text = inviteMessage('Sahil Sea Foods', { email: 'ravi@example.test', role: 'staff', expiresAt: '2027-01-03T10:00:00Z' }, 'https://app.example.test');
    expect(text).toContain('Sahil Sea Foods has invited you to KARVEX as Staff.');
    expect(text).toContain('https://app.example.test/?signup');
    expect(text).toContain('Create an account with this email: ravi@example.test');
    expect(text).toMatch(/Please join before 3 Jan 2027/);
  });
});
