import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useToast } from '@/components/toast-context';
import Field, { inputClass } from '@/components/Field';
import Turnstile from '@/components/Turnstile';
import { useBusy } from '@/lib/useBusy';
import { checkPassword, supabase } from '@/lib/supabase';
import { passwordError } from '@/lib/validation';
import { MIN_PASSWORD, authMessage } from '@/lib/authMessages';
import { captchaEnabled } from '@/lib/env';

/**
 * Password change, as in My Account and on the admin panel. The current password is checked without
 * replacing this sign-in; with two-step verification on, a fresh authenticator code is asked for too.
 * Other devices are signed out afterwards.
 */
export default function ChangePassword({ email }: { email: string }) {
  const { notify } = useToast();
  const [busy, run] = useBusy();
  const [pw, setPw] = useState({ current: '', next: '', confirm: '', code: '' });
  const [factorId, setFactorId] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);

  useEffect(() => {
    let live = true;
    supabase!.auth.mfa.listFactors().then(({ data }) => {
      if (live) setFactorId(data?.totp.find((f) => f.status === 'verified')?.id ?? null);
    });
    return () => { live = false; };
  }, []);

  const submit = () => {
    if (captchaEnabled && !captchaToken) { notify('Complete the security check first', 'error'); return; }
    if (!pw.current) { notify('Enter your current password', 'error'); return; }
    const problem = passwordError(pw.next, MIN_PASSWORD);
    if (problem) { notify(`New ${problem.toLowerCase()}`, 'error'); return; }
    if (pw.next !== pw.confirm) { notify('New passwords do not match', 'error'); return; }
    if (pw.next === pw.current) { notify('Choose a password different from the current one', 'error'); return; }
    if (factorId && !/^\d{6}$/.test(pw.code)) { notify('Enter the 6-digit code from your authenticator app', 'error'); return; }
    run(async () => {
      const auth = supabase!.auth;
      const bad = await checkPassword(email, pw.current, captchaToken || undefined);
      if (captchaEnabled) setCaptchaReset((n) => n + 1);
      if (bad) { notify(/invalid login/i.test(bad) ? 'Current password is not correct' : authMessage(bad), 'error'); return; }
      if (factorId) {
        const { error } = await auth.mfa.challengeAndVerify({ factorId, code: pw.code });
        if (error) { notify(authMessage(error.message), 'error'); return; }
      }
      const { error } = await auth.updateUser({ password: pw.next });
      if (error) { notify(authMessage(error.message), 'error'); return; }
      await auth.signOut({ scope: 'others' });
      setPw({ current: '', next: '', confirm: '', code: '' });
      notify('Password changed. Other devices have been signed out.');
    });
  };

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field required label="Current password"><div className="relative"><Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input type="password" autoComplete="current-password" className={`${inputClass} pl-9`} value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></div></Field>
        <Field required label="New password"><input type="password" autoComplete="new-password" className={inputClass} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
        <Field required label="Confirm new password"><input type="password" autoComplete="new-password" className={inputClass} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        {factorId && (
          <Field required label="Authenticator code"><input className={`${inputClass} !w-40`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={pw.code} onChange={(e) => setPw({ ...pw, code: e.target.value.replace(/\D/g, '') })} /></Field>
        )}
      </div>
      {captchaEnabled && <div className="mt-4 flex"><Turnstile onToken={setCaptchaToken} resetKey={captchaReset} /></div>}
      <div className="mt-6"><button onClick={submit} disabled={busy} className="btn btn-primary disabled:opacity-60">Change Password</button></div>
    </>
  );
}
