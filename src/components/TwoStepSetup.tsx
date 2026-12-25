import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useToast } from '@/components/toast-context';
import Field, { inputClass } from '@/components/Field';
import { useBusy } from '@/lib/useBusy';
import { supabase } from '@/lib/supabase';
import { authMessage } from '@/lib/authMessages';

/** Turn on two-step verification (authenticator app, TOTP): button, QR code, 6-digit code. Used in My Account
 * and on the admin panel, which needs it before anything else. */
export default function TwoStepSetup({ onDone }: { onDone: (factorId: string) => void }) {
  const { notify } = useToast();
  const [busy, run] = useBusy();
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');

  const start = () => run(async () => {
    const mfa = supabase!.auth.mfa;
    // Remove an unfinished earlier attempt so a new QR code can be issued.
    const { data: list } = await mfa.listFactors();
    for (const f of list?.all ?? []) if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
    const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: `KARVEX ${new Date().toISOString().slice(0, 19).replace('T', ' ')}` });
    if (error || !data) { notify(authMessage(error?.message ?? 'Could not start setup'), 'error'); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setCode('');
  });

  const finish = () => run(async () => {
    if (!enroll) return;
    if (!/^\d{6}$/.test(code)) { notify('Enter the 6-digit code from your app', 'error'); return; }
    const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) { notify(authMessage(error.message), 'error'); return; }
    const id = enroll.id;
    setEnroll(null);
    notify('Two-step verification is on. You will be asked for a code when you sign in.');
    onDone(id);
  });

  if (!enroll) {
    return (
      <button onClick={start} disabled={busy} className="btn btn-primary disabled:opacity-60"><ShieldCheck className="h-4 w-4" /> Set up authenticator app</button>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-start">
      <img src={enroll.qr} alt="QR code for your authenticator app" className="h-40 w-40 border border-slate-200 rounded-md bg-white" />
      <div className="space-y-3">
        <p className="text-sm text-slate-700">Scan the code with your app, or enter this key: <span className="font-mono text-xs break-all">{enroll.secret}</span></p>
        <Field required label="6-digit code"><input className={`${inputClass} !w-40`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
        <div className="flex gap-2">
          <button onClick={finish} disabled={busy} className="btn btn-primary disabled:opacity-60">Verify and turn on</button>
          <button onClick={() => setEnroll(null)} className="btn btn-secondary">Cancel</button>
        </div>
      </div>
    </div>
  );
}
