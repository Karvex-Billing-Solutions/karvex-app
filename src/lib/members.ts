import type { InviteRole, Role } from './types';
import { fmtDateTime } from './license';

/** Roles an owner can give. A company has one owner, so "owner" is not among them. */
export const INVITE_ROLES: InviteRole[] = ['staff', 'accountant'];

export const roleLabel = (r: Role): string => r[0].toUpperCase() + r.slice(1);

/** What the owner sends to the invited person. The link gives no access by itself: the email address does. */
export function inviteMessage(company: string, i: { email: string; role: InviteRole; expiresAt: string }, origin: string): string {
  return [
    `${company} has invited you to KARVEX as ${roleLabel(i.role)}.`,
    '',
    `1. Open ${origin}/?signup`,
    `2. Create an account with this email: ${i.email}`,
    '   (If you already have one, sign in with it.)',
    '3. Confirm your email, sign in and tap Join.',
    '',
    `Please join before ${fmtDateTime(i.expiresAt)}.`,
  ].join('\n');
}
