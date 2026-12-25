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
export default function AdminSecurity({ email, onNoAuthenticator }: { email: string; onNoAuthenticator: () => void }) {
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  // 'new' = adding another app; a factor id = replacing that app (the new one is set up first).
  const [setup, setSetup] = useState<'new' | string | null>(null);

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
    if (!factors) return;
    const last = factors.length === 1;
    const ok = await confirm({
      title: `Remove “${f.name}”?`,
      message: last
        ? 'This is your only authenticator app. Administration needs one, so you will set up a new one straight after. To change phones without that step, use Replace instead.'
        : 'Codes from that app will stop working. Your other authenticator app keeps working.',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: f.id });
    if (error) { notify(authMessage(error.message), 'error'); return; }
    notify('Authenticator app removed', 'info');
    if (last) { await supabase!.auth.refreshSession(); onNoAuthenticator(); return; }
    load();
  };

  // Replace: the new app is verified first, then the old one is removed, so there is never a moment without one.
  const replaced = async (oldId: string) => {
    setSetup(null);
    const { error } = await supabase!.auth.mfa.unenroll({ factorId: oldId });
    if (error) notify(`The new app works, but the old one could not be removed: ${authMessage(error.message)}`, 'error');
    else notify('Authenticator app replaced. Use the new app from now on.');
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
          <p className="text-xs text-slate-500">Replace an app when you change phones, or add a second one (for example on another phone) as a backup.</p>
        </div>
        {!factors && <p className="text-sm text-slate-500">Loading…</p>}
        {factors && (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {factors.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-700" /> {f.name} <span className="text-xs text-slate-500">added {fmtDateTime(f.createdAt)}</span></span>
                <span className="flex gap-2">
                  <button className="btn btn-secondary" disabled={setup !== null} onClick={() => setSetup(f.id)}>Replace</button>
                  <button className="btn btn-secondary" disabled={setup !== null} onClick={() => remove(f)}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {factors && factors.length === 1 && <p className="text-xs text-amber-700">Only one authenticator app is set up. If you lose that phone, you cannot sign in to administration.</p>}
        {setup === null && <button className="btn btn-secondary" onClick={() => setSetup('new')}>Add new authenticator app</button>}
        {setup !== null && (
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <p className="text-sm font-medium text-slate-900">
              {setup === 'new' ? 'Add a new authenticator app' : `Replace “${factors?.find((f) => f.id === setup)?.name ?? 'authenticator app'}”: scan this with the new app`}
            </p>
            <TwoStepSetup onDone={() => { if (setup === 'new') { setSetup(null); load(); } else void replaced(setup); }} />
            <button className="text-xs text-slate-500 hover:underline" onClick={() => setSetup(null)}>Close</button>
          </div>
        )}
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Sessions</h3>
        <p className="text-xs text-slate-500 mb-3">Administration signs you out after 30 minutes without activity, and 12 hours after you entered your code.</p>
        <button className="btn btn-secondary" onClick={signOutEverywhere}>Sign out on all devices</button>
      </div>
    </div>
  );
}
