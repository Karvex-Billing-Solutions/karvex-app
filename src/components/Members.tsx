import { useState, type FormEvent } from 'react';
import { Copy, MessageCircle, UserPlus } from 'lucide-react';
import * as api from '@/lib/api';
import { useMembers, useSave } from '@/lib/queries';
import { useBusiness } from '@/store/session';
import { useBusy } from '@/lib/useBusy';
import { EMAIL_RE, fmtDay } from '@/lib/format';
import { fmtDateTime } from '@/lib/license';
import { INVITE_ROLES, inviteMessage, roleLabel } from '@/lib/members';
import type { InviteRole } from '@/lib/types';
import Field, { inputClass } from '@/components/Field';
import { LoadError } from '@/components/QueryState';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '@/lib/config';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';

/** Settings → Members (owner only): invite people, change their role, remove them. The database checks every action. */
export default function Members() {
  const { company, licensed } = useBusiness();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const canInvite = company.teamEnabled && licensed;
  const [busy, run] = useBusy();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('staff');
  const q = useMembers();
  const invite = useSave('member', (b, a: { email: string; role: InviteRole }) => api.inviteMember(b, a.email, a.role));
  const cancel = useSave('member', (b, id: string) => api.cancelInvitation(b, id));
  const changeRole = useSave('member', (b, a: { userId: string; role: InviteRole }) => api.setMemberRole(b, a.userId, a.role));
  const remove = useSave('member', (b, id: string) => api.removeMember(b, id));

  /** Runs one action; a refusal is shown with the database's reason. */
  const act = (fn: () => Promise<unknown>, done: string) => run(async () => {
    try { await fn(); notify(done); } catch (e) { notify(api.friendlyError(e).message, 'error'); }
  });

  const send = (address: string, as: InviteRole) => act(async () => {
    await invite.mutateAsync({ email: address, role: as });
    setEmail('');
  }, 'Invitation ready. Send it to them on WhatsApp.');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const address = email.trim().toLowerCase();
    if (!EMAIL_RE.test(address)) { notify('Enter a valid email address.', 'error'); return; }
    send(address, role);
  };

  const removeMember = async (m: api.Member) => {
    const who = m.name || m.email;
    if (await confirm({ title: `Remove ${who}?`, message: 'They lose access to this company at once. The records they entered stay.', confirmLabel: 'Remove' })) {
      act(() => remove.mutateAsync(m.userId), `${who} removed`);
    }
  };

  const message = (i: api.Invitation) => inviteMessage(company.name, i, window.location.origin);
  const copy = async (i: api.Invitation) => {
    try { await navigator.clipboard.writeText(message(i)); notify('Message copied'); }
    catch { notify('Could not copy. Use the WhatsApp button instead.', 'error'); }
  };

  return (
    <div className="space-y-4">
      <div className="card p-5 space-y-4">
        <div>
          <h3 className="card-title mb-1">Invite someone</h3>
          <p className="text-xs text-slate-500">They join with this email address. No email is sent: share the invitation on WhatsApp.</p>
        </div>
        {!company.teamEnabled ? (
          <p className="text-sm text-slate-700">
            Inviting people is not turned on for your company. To add your team, write to{' '}
            <a className="text-brand-700 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or call {SUPPORT_PHONE}.
          </p>
        ) : licensed ? (
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
            <Field label="Email" className="flex-1 min-w-[14rem]"><input type="email" className={inputClass} maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" /></Field>
            <Field label="Role">
              <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as InviteRole)}>
                {INVITE_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </select>
            </Field>
            <button type="submit" disabled={busy} className="btn btn-primary disabled:opacity-60"><UserPlus className="h-4 w-4" /> Invite</button>
          </form>
        ) : <p className="text-sm text-amber-900">Renew your plan to invite people. You can still remove members.</p>}
        <p className="text-xs text-slate-500">
          <strong>Staff</strong> add and change bills, payments, expenses, items and parties, and can see reports, profit and purchase prices.{' '}
          <strong>Accountants</strong> can only view, print and export.
        </p>
      </div>

      {q.isError && <div className="card p-3"><LoadError error={q.error} onRetry={() => q.refetch()} /></div>}
      {q.isPending && <div className="card"><p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p></div>}

      {!!q.data?.invitations.length && (
        <div className="card overflow-hidden">
          <div className="card-header"><h3 className="card-title">Invitations</h3></div>
          <ul className="divide-y divide-slate-100">
            {q.data.invitations.map((i) => (
              <li key={i.id} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm text-slate-800 break-all">{i.email}</p>
                  <p className="text-xs text-slate-500">{roleLabel(i.role)} · {i.declinedAt
                    ? <span className="font-medium text-red-700">Declined on {fmtDateTime(i.declinedAt)}</span>
                    : i.expired ? 'Expired' : !company.teamEnabled ? 'On hold: inviting is turned off' : `Waiting to join · valid until ${fmtDateTime(i.expiresAt)}`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {i.expired || i.declinedAt
                    ? canInvite && <button type="button" disabled={busy} className="btn btn-secondary" onClick={() => send(i.email, i.role)}>Invite again</button>
                    : company.teamEnabled && (
                      <>
                        <a className="btn btn-primary" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(message(i))}`}>
                          <MessageCircle className="h-4 w-4" /> WhatsApp
                        </a>
                        <button type="button" className="btn btn-secondary" onClick={() => copy(i)}><Copy className="h-4 w-4" /> Copy</button>
                      </>
                    )}
                  <button type="button" disabled={busy} className="btn btn-secondary" aria-label={`${i.declinedAt ? 'Dismiss' : 'Cancel'} invitation for ${i.email}`}
                    onClick={() => act(() => cancel.mutateAsync(i.id), i.declinedAt ? 'Invitation dismissed' : 'Invitation cancelled')}>{i.declinedAt ? 'Dismiss' : 'Cancel'}</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {q.data && (
        <div className="card overflow-hidden">
          <div className="card-header"><h3 className="card-title">Members</h3></div>
          <ul className="divide-y divide-slate-100">
            {q.data.members.map((m) => (
              <li key={m.userId} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-medium text-slate-800 break-words">{m.name || m.email}</p>
                  <p className="text-xs text-slate-500 break-all">{m.name && `${m.email} · `}Joined {fmtDay(m.joinedAt.slice(0, 10))}</p>
                </div>
                {m.role === 'staff' || m.role === 'accountant' ? (
                  <div className="flex gap-2">
                    <select aria-label={`Role of ${m.name || m.email}`} className={`${inputClass} !w-auto`} value={m.role} disabled={busy}
                      onChange={(e) => { const r = e.target.value as InviteRole; act(() => changeRole.mutateAsync({ userId: m.userId, role: r }), `${m.name || m.email} is now ${roleLabel(r)}`); }}>
                      {INVITE_ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                    </select>
                    <button type="button" disabled={busy} className="btn btn-secondary" aria-label={`Remove ${m.name || m.email}`} onClick={() => removeMember(m)}>Remove</button>
                  </div>
                ) : <span className="pill pill-neutral">{roleLabel(m.role)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
