import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ChangePassword from '@/components/ChangePassword';
import TwoStepSetup from '@/components/TwoStepSetup';
import { supabase } from '@/lib/supabase';
import { authMessage } from '@/lib/authMessages';
import { fmtDateTime } from '@/lib/license';

interface Factor { id: string; name: string; createdAt: string }

/** The administrator's own sign-in: password, authenticator apps (with a backup) and sessions. */
export default function AdminSecurity({ email }: { email: string }) {
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [adding, setAdding] = useState(false);

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);
  useEffect(() => {
    let live = true;
    supabase!.auth.mfa.listFactors().then(({ data }) => {
      if (!live) return;
      setFactors((data?.totp ?? []).filter((f) => f.status === 'verified')
        .map((f) => ({ id: f.id, name: f.friendly_name || 'Authenticator app', createdAt: f.created_at })));
    });
    return () => { live = false; };
  }, [version]);

  const remove = async (f: Factor) => {
    if (!factors || factors.length < 2) return;
    const ok = await confirm({ title: `Remove “${f.name}”?`, message: 'Codes from that app will stop working. Your other authenticator app keeps working.', confirmLabel: 'Remove' });
    if (!ok) return;
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: f.id });
    if (error) { notify(authMessage(error.message), 'error'); return; }
    notify('Authenticator app removed', 'info');
    load();
  };

  const signOutEverywhere = async () => {
    const ok = await confirm({ title: 'Sign out on all devices?', message: 'Every browser signed in to this account, including this one, is signed out.', confirmLabel: 'Sign out everywhere' });
    if (!ok) return;
    await supabase!.auth.signOut({ scope: 'global' });
  };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h3 className="card-title mb-1">Password</h3>
        <p className="text-xs text-slate-500 mb-5">Enter your current password and a code from your authenticator app to set a new one. Other devices are signed out afterwards.</p>
        <ChangePassword email={email} />
      </div>

      <div className="card p-5 space-y-4">
        <div>
          <h3 className="card-title mb-1">Authenticator apps</h3>
          <p className="text-xs text-slate-500">Add a second app (for example on another phone) as a backup, so losing one phone does not lock you out.</p>
        </div>
        {!factors && <p className="text-sm text-slate-500">Loading…</p>}
        {factors && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {factors.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-700" /> {f.name} <span className="text-xs text-slate-500">added {fmtDateTime(f.createdAt)}</span></span>
                {factors.length > 1 && <button className="btn btn-secondary" onClick={() => remove(f)}>Remove</button>}
              </li>
            ))}
          </ul>
        )}
        {factors && factors.length === 1 && <p className="text-xs text-amber-700">Only one authenticator app is set up. If you lose that phone, you cannot sign in to administration.</p>}
        {adding
          ? <TwoStepSetup onDone={() => { setAdding(false); load(); }} />
          : <button className="btn btn-secondary" onClick={() => setAdding(true)}>Add a backup authenticator app</button>}
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Sessions</h3>
        <p className="text-xs text-slate-500 mb-3">Administration signs you out after 30 minutes without activity, and 12 hours after you entered your code.</p>
        <button className="btn btn-secondary" onClick={signOutEverywhere}>Sign out on all devices</button>
      </div>
    </div>
  );
}
