import { useState, type FormEvent, type ReactNode } from 'react';
import { Mail, Lock, User, ArrowRight, Building2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createBusiness } from '@/lib/remote';
import { useBusy } from '@/lib/useBusy';
import { EMAIL_RE } from '@/lib/format';
import { SUPPORT_EMAIL } from '@/lib/config';

const MIN_PASSWORD = 8;

function Frame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 justify-center mb-8">
          <img src="/logo-dark.png" alt="" className="h-14 w-14 object-contain" />
          <p className="text-slate-900 font-semibold text-lg">KARVEX</p>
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

function Input({ icon: Icon, label, ...props }: { icon: typeof Mail; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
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

function Message({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'}
      className={`text-sm rounded-md px-3 py-2 border ${tone === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
      {children}
    </p>
  );
}

const authMessage = (msg: string): string => {
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.';
  if (/already registered|already been registered/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/Failed to fetch|network/i.test(msg)) return 'Cannot reach the server. Check your internet connection.';
  return msg;
};

type Mode = 'signin' | 'signup' | 'forgot';

/** Sign in, create an account, or request a password reset link. */
export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, run] = useBusy();

  const switchTo = (m: Mode) => { setMode(m); setError(''); setInfo(''); setPassword(''); setConfirm(''); };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(''); setInfo('');
    const mail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(mail)) { setError('Enter a valid email address.'); return; }
    run(async () => {
      if (!supabase) return;
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (err) setError(authMessage(err.message));
      } else if (mode === 'signup') {
        if (!name.trim()) { setError('Enter your name.'); return; }
        if (password.length < MIN_PASSWORD) { setError(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
        if (password !== confirm) { setError('Passwords do not match.'); return; }
        const { data, error: err } = await supabase.auth.signUp({
          email: mail, password, options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (err) { setError(authMessage(err.message)); return; }
        // With email confirmation on, there is no session until the link is clicked.
        if (!data.session) { switchTo('signin'); setInfo(`We sent a confirmation link to ${mail}. Open it, then sign in.`); }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: `${window.location.origin}/reset-password` });
        if (err) setError(authMessage(err.message));
        else setInfo(`If an account exists for ${mail}, a password reset link is on its way.`);
      }
    });
  };

  const titles: Record<Mode, [string, string]> = {
    signin: ['Sign in', 'Welcome back. Enter your details to continue.'],
    signup: ['Create your account', 'Start billing in a few minutes.'],
    forgot: ['Reset your password', "We'll email you a link to set a new one."],
  };

  return (
    <Frame title={titles[mode][0]} subtitle={titles[mode][1]}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {mode === 'signup' && <Input icon={User} label="Your name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />}
        <Input icon={Mail} label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        {mode !== 'forgot' && (
          <Input icon={Lock} label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
        )}
        {mode === 'signup' && (
          <Input icon={Lock} label="Confirm password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        )}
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
            <p className="text-slate-600">New here? <button type="button" className="text-brand-700 font-medium hover:underline" onClick={() => switchTo('signup')}>Create an account</button></p>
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
export function ResetPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < MIN_PASSWORD) { setError(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    run(async () => {
      const { error: err } = await supabase!.auth.updateUser({ password });
      if (err) setError(authMessage(err.message)); else onDone();
    });
  };

  return (
    <Frame title="Set a new password" subtitle="Choose a password you have not used before.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input icon={Lock} label="New password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        <Input icon={Lock} label="Confirm new password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        {error && <Message tone="error">{error}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </Frame>
  );
}

/** First sign-in: name the business. The user becomes its owner. */
export function CreateBusinessScreen({ onCreated, onSignOut }: { onCreated: (id: string) => void; onSignOut: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, run] = useBusy();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Enter your business name.'); return; }
    run(async () => {
      try { onCreated(await createBusiness(name.trim())); }
      catch (err) { setError(err instanceof Error ? err.message : 'Could not create the business.'); }
    });
  };

  return (
    <Frame title="Set up your business" subtitle="You can add GSTIN, address and bank details in Settings next.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input icon={Building2} label="Business name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sharma Seafoods" />
        {error && <Message tone="error">{error}</Message>}
        <button type="submit" disabled={busy} className="btn btn-primary w-full !h-10 disabled:opacity-60">{busy ? 'Creating…' : 'Continue'}</button>
      </form>
      <p className="text-center text-sm"><button type="button" className="text-slate-600 hover:underline" onClick={onSignOut}>Sign out</button></p>
    </Frame>
  );
}
