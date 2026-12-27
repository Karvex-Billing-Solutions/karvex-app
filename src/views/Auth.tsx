import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Mail, User, ArrowRight, Building2, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createBusiness, friendlyError } from '@/lib/api';
import Turnstile from '@/components/Turnstile';
import PasswordInput from '@/components/PasswordInput';
import { captchaEnabled } from '@/lib/env';
import { MIN_PASSWORD, authMessage } from '@/lib/authMessages';
import { useBusy } from '@/lib/useBusy';
import { EMAIL_RE } from '@/lib/format';
import { businessNameError, passwordError } from '@/lib/validation';
import { APP_NAME, PRODUCT, SUPPORT_EMAIL, isAdminAddress } from '@/lib/config';


export function Frame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  // The admin address (admin.karvexglobal.in) has its own look, so it is never mistaken for the customer app.
  const admin = isAdminAddress(window.location.hostname, window.location.pathname);
  if (admin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-3 justify-center mb-8">
            <img src="/logo-light.png" alt="" className="h-12 w-12 object-contain" />
            <p className="text-white font-semibold text-lg">{APP_NAME} Admin</p>
            <span className="rounded-full border border-amber-400/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">Restricted</span>
          </div>
          <div className="card p-6 sm:p-8 space-y-5">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
              {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
            </div>
            {children}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 justify-center mb-8">
          <img src="/logo-dark.png" alt="" className="h-14 w-14 object-contain" />
          <p className="text-slate-900 font-semibold text-lg">{APP_NAME}</p>
        </div>
        <div className="card p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
            <p className="text-sm text-slate-500 mt-1">{subtitle}</p>
          </div>
          {children}
        </div>
        <p className="text-center text-xs text-slate-500 mt-6">
          Need help? <a className="text-brand-700 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
        </p>
      </div>
    </div>
  );
}

export function Input({ icon: Icon, label, ...props }: { icon: typeof Mail; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <div className="relative">
        <Icon className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input className="input pl-9" {...props} />
      </div>
    </label>
  );
}

export function Message({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'}
      className={`text-sm rounded-md px-3 py-2 border ${tone === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
      {children}
    </p>
  );
}



type Mode = 'signin' | 'signup' | 'forgot';

/** Sign in, create an account, or request a password reset link. */
export function AuthScreen({ notice = '' }: { notice?: string }) {
  // No sign-up on the admin address: accounts are made in the customer app.
  const adminAddress = isAdminAddress(window.location.hostname, window.location.pathname);
  // The landing page's "Start free trial" links to /?signup, which opens the sign-up form.
  const [mode, setMode] = useState<Mode>(() =>
    !notice && !adminAddress && new URLSearchParams(window.location.search).has('signup') ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState(notice);
  const [busy, run] = useBusy();
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  // A token is single-use; ask for a new one after every attempt.
  const nextCaptcha = () => setCaptchaReset((n) => n + 1);

  const switchTo = (m: Mode) => { setMode(m); setError(''); setInfo(''); setPassword(''); setConfirm(''); };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(''); setInfo('');
    const mail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(mail)) { setError('Enter a valid email address.'); return; }
    if (captchaEnabled && !captchaToken) { setError('Complete the security check first.'); return; }
    const captcha = captchaToken || undefined;
    run(async () => {
      if (!supabase) return;
      try {
        await attempt(mail, captcha);
      } catch (err) {
        setError(authMessage(err instanceof Error ? err.message : String(err)));
      } finally {
        if (captchaEnabled) nextCaptcha();
      }
    });
  };

  const attempt = async (mail: string, captchaToken: string | undefined) => {
      if (!supabase) return;
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password, options: { captchaToken } });
        if (err) setError(authMessage(err.message));
      } else if (mode === 'signup') {
        if (!name.trim()) { setError('Enter your name.'); return; }
        if (name.trim().length > 100) { setError('Name is too long (100 characters at most).'); return; }
        const pwProblem = passwordError(password, MIN_PASSWORD);
        if (pwProblem) { setError(`${pwProblem}.`); return; }
        if (password !== confirm) { setError('Passwords do not match.'); return; }
        const { data, error: err } = await supabase.auth.signUp({
          email: mail, password, options: { data: { name: name.trim(), product: PRODUCT }, emailRedirectTo: window.location.origin, captchaToken },
        });
        if (err) { setError(authMessage(err.message)); return; }
        // With email confirmation on, there is no session until the link is clicked.
        if (!data.session) { switchTo('signin'); setInfo(`We sent a confirmation link to ${mail}. Open it, then sign in.`); }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${window.location.origin}/reset-password`, captchaToken });
        if (err) setError(authMessage(err.message));
        else setInfo(`Check your inbox (and spam folder). If ${mail} has a KARVEX account, we have sent it a link to set a new password. The link works once, within 1 hour, on any device.`);
      }
  };

  const titles: Record<Mode, [string, string]> = {
    signin: adminAddress ? ['Admin sign-in', ''] : ['Sign in', 'Welcome back. Enter your details to continue.'],
    signup: ['Create your account', 'Start billing in a few minutes.'],
    forgot: ['Reset your password', "We'll email you a link to set a new one."],
  };

  return (
    <Frame title={titles[mode][0]} subtitle={titles[mode][1]}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {mode === 'signup' && <Input icon={User} label="Your name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
        <Input icon={Mail} label="Email" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        {mode !== 'forgot' && (
          <label className="block"><span className="field-label">Password</span>
            <PasswordInput withLock value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} /></label>
        )}
        {mode === 'signup' && (
          <label className="block"><span className="field-label">Confirm password</span>
            <PasswordInput withLock value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        )}
        <Turnstile onToken={setCaptchaToken} resetKey={captchaReset} />
        {error && <Message tone="error">{error}</Message>}
        {info && <Message tone="info">{info}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          {!busy && <ArrowRight className="h-4 w-4" />}
        </button>
      </form>
      <div className="text-sm text-center space-y-2">
        {mode === 'signin' && (
          <>
            <button type="button" className="text-brand-700 hover:underline" onClick={() => switchTo('forgot')}>Forgot password?</button>
            {!adminAddress && <p className="text-slate-600">New here? <button type="button" className="text-brand-700 font-medium hover:underline" onClick={() => switchTo('signup')}>Create an account</button></p>}
          </>
        )}
        {mode !== 'signin' && (
          <button type="button" className="text-brand-700 hover:underline" onClick={() => switchTo('signin')}>Back to sign in</button>
        )}
      </div>
    </Frame>
  );
}

/** Shown after opening a password reset link. */
export function ResetPasswordScreen({ onDone }: { onDone: () => void | Promise<void> }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();
  // With two-step verification on, Supabase only accepts a new password from a session confirmed with a
  // code, so the reset link alone is not enough: the code from the authenticator app is asked for too.
  const [factorId, setFactorId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    supabase!.auth.mfa.listFactors().then(({ data }) => {
      if (live) setFactorId(data?.totp.find((f) => f.status === 'verified')?.id ?? null);
    });
    return () => { live = false; };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const pwProblem = passwordError(password, MIN_PASSWORD);
    if (pwProblem) { setError(`${pwProblem}.`); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (factorId && !/^\d{6}$/.test(code)) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    run(async () => {
      if (factorId) {
        const { error: codeErr } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code });
        if (codeErr) { setError(authMessage(codeErr.message)); return; }
      }
      const { error: err } = await supabase!.auth.updateUser({ password });
      if (err) { setError(authMessage(err.message)); return; }
      // Whoever had the old password may still be signed in elsewhere: end those sessions.
      await supabase!.auth.signOut({ scope: 'others' });
      await onDone();
    });
  };

  return (
    <Frame title="Set a new password" subtitle="Choose a password you have not used before.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <label className="block"><span className="field-label">New password</span><PasswordInput withLock value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
        <label className="block"><span className="field-label">Confirm new password</span><PasswordInput withLock value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></label>
        {factorId && (
          <label className="block"><span className="field-label">Code from your authenticator app</span>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
        )}
        {error && <Message tone="error">{error}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </Frame>
  );
}

/** First sign-in: name the business. The user becomes its owner. */
export function CreateBusinessScreen({ email, onCreated, onCheckInvitations, onSignOut }: {
  email: string; onCreated: (id: string) => void; 
  /** Looks again; false when there is no open invitation. */
  onCheckInvitations: () => Promise<boolean>; onSignOut: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const nameProblem = businessNameError(name);
    if (nameProblem) { setError(`${nameProblem}.`); return; }
    run(async () => {
      try { onCreated(await createBusiness(name.trim(), PRODUCT)); }
      catch (err) { setError(friendlyError(err).message); }
    });
  };

  return (
    <Frame title="Set up your business" subtitle="You can add GSTIN, address and bank details in Settings next.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input icon={Building2} label="Business name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sharma Seafoods" />
        {error && <Message tone="error">{error}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">{busy ? 'Creating…' : 'Continue'}</button>
      </form>
      <p className="text-sm text-slate-600 border-t border-slate-100 pt-4">
        Joining a company that already uses {APP_NAME}? Do not create it again. Ask its owner to invite <strong className="break-all">{email}</strong>, then{' '}
        <button type="button" disabled={busy} className="text-brand-700 font-medium hover:underline" onClick={() => run(async () => {
          setError('');
          if (!await onCheckInvitations()) setError(`No open invitation for ${email} yet.`);
        })}>check for an invitation</button>.
      </p>
      <p className="text-center text-sm"><button type="button" className="text-slate-600 hover:underline" onClick={onSignOut}>Sign out</button></p>
    </Frame>
  );
}

/** Signed in with a password, and the account has an authenticator app: ask for its code. */
export function MfaChallengeScreen({ onSignOut }: { onSignOut: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(code.trim())) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    run(async () => {
      const { data, error: err } = await supabase!.auth.mfa.listFactors();
      if (err) { setError(authMessage(err.message)); return; }
      const factor = data.totp.find((f) => f.status === 'verified');
      if (!factor) { setError('No authenticator app is set up for this account.'); return; }
      const { error: vErr } = await supabase!.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
      // On success the session is upgraded and the app continues by itself.
      if (vErr) setError(authMessage(vErr.message));
    });
  };

  return (
    <Frame title="Two-step verification" subtitle="Enter the 6-digit code from your authenticator app.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input icon={ShieldCheck} label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
        {error && <Message tone="error">{error}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">{busy ? 'Checking…' : 'Verify'}</button>
      </form>
      <p className="text-center text-sm"><button type="button" className="text-slate-600 hover:underline" onClick={onSignOut}>Sign out</button></p>
    </Frame>
  );
}
