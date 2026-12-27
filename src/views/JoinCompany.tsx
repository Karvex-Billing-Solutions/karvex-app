import { useState } from 'react';
import * as api from '@/lib/api';
import { useBusy } from '@/lib/useBusy';
import { roleLabel } from '@/lib/members';
import { Frame, Message } from '@/views/Auth';

interface Props {
  invitations: api.MyInvitation[];
  /** Joined this business. Resolves when the app has loaded it. */
  onJoined: (businessId: string) => Promise<unknown>;
  onDeclined: () => Promise<unknown>;
  /** Only for someone who already has a company to open. */
  onLater?: () => void;
  onSignOut: () => void;
}

const CAN: Record<api.MyInvitation['role'], string> = {
  staff: 'You can add and change bills, payments, expenses, items and parties.',
  accountant: 'You can view, print and export records.',
};

/** Shown after sign-in to an invited person, before "Set up your business". */
export default function JoinCompanyScreen({ invitations, onJoined, onDeclined, onLater, onSignOut }: Props) {
  const [error, setError] = useState('');
  const [busy, run] = useBusy();

  const respond = (id: string, accept: boolean) => run(async () => {
    setError('');
    try {
      const businessId = await api.respondInvitation(id, accept);
      await (accept && businessId ? onJoined(businessId) : onDeclined());
    } catch (e) { setError(api.friendlyError(e).message); }
  });

  return (
    <Frame title="You've been invited" subtitle="Join only if you know this company.">
      <ul className="space-y-3">
        {invitations.map((i) => (
          <li key={i.id} className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div>
              <p className="text-sm text-slate-800 break-words"><strong>{i.businessName}</strong> invited you to join as {roleLabel(i.role)}.</p>
              <p className="text-xs text-slate-500 mt-1">{CAN[i.role]}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={busy} className="btn btn-primary disabled:opacity-60" aria-label={`Join ${i.businessName}`} onClick={() => respond(i.id, true)}>Join</button>
              <button type="button" disabled={busy} className="btn btn-secondary disabled:opacity-60" aria-label={`Decline ${i.businessName}`} onClick={() => respond(i.id, false)}>Decline</button>
            </div>
          </li>
        ))}
      </ul>
      {error && <Message tone="error">{error}</Message>}
      <p className="text-center text-sm space-x-4">
        {onLater && <button type="button" className="text-brand-700 hover:underline" onClick={onLater}>Decide later</button>}
        <button type="button" className="text-slate-600 hover:underline" onClick={onSignOut}>Sign out</button>
      </p>
    </Frame>
  );
}
