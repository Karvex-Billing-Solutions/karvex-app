import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import Field, { inputClass } from '@/components/Field';
import { PHONE_RE } from '@/lib/format';
import { useBusy } from '@/lib/useBusy';
import { supabase } from '@/lib/supabase';
import * as api from '@/lib/api';
import { MIN_PASSWORD, authMessage } from '@/lib/authMessages';
import { useBusiness } from '@/store/session';
import { captchaEnabled } from '@/lib/env';
import Turnstile from '@/components/Turnstile';
import { User, Mail, Phone, MapPin, Save, LogOut, Lock, ShieldCheck } from 'lucide-react';

interface UserAccountProps {
  onLogout: () => void;
}

const roleLabel = (r: string) => r[0].toUpperCase() + r.slice(1);

export default function UserAccount({ onLogout }: UserAccountProps) {
  const { profile, displayName, initials, email, role, company, userId, isOwner } = useBusiness();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const qc = useQueryClient();
  const [busy, run] = useBusy();
  const [form, setForm] = useState({ ...profile, name: profile.name || displayName });

  const saveProfile = () => {
    if (!form.name.trim()) { notify('Name cannot be empty', 'error'); return; }
    if (form.phone && !PHONE_RE.test(form.phone)) { notify('Enter a valid phone number', 'error'); return; }
    run(async () => {
      try {
        await api.saveProfile({ name: form.name.trim(), phone: form.phone.trim(), city: form.city.trim() });
        await qc.invalidateQueries({ queryKey: ['u', userId, 'profile'] });
        notify('Profile updated');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  // Password change: the current password is checked again first, then other sessions are ended.
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const changePassword = () => {
    if (captchaEnabled && !captchaToken) { notify('Complete the security check first', 'error'); return; }
    if (!pw.current) { notify('Enter your current password', 'error'); return; }
    if (pw.next.length < MIN_PASSWORD) { notify(`New password must be at least ${MIN_PASSWORD} characters`, 'error'); return; }
    if (pw.next !== pw.confirm) { notify('New passwords do not match', 'error'); return; }
    run(async () => {
      const auth = supabase!.auth;
      const check = await auth.signInWithPassword({ email, password: pw.current, options: { captchaToken: captchaToken || undefined } });
      if (captchaEnabled) setCaptchaReset((n) => n + 1);
      if (check.error) { notify(/invalid login/i.test(check.error.message) ? 'Current password is not correct' : authMessage(check.error.message), 'error'); return; }
      const { error } = await auth.updateUser({ password: pw.next });
      if (error) { notify(authMessage(error.message), 'error'); return; }
      await auth.signOut({ scope: 'others' });
      setPw({ current: '', next: '', confirm: '' });
      notify('Password changed. Other devices have been signed out.');
    });
  };

  // Two-step verification (authenticator app, TOTP).
  const [factorId, setFactorId] = useState<string | null>(null);
  const [mfaLoaded, setMfaLoaded] = useState(false);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    let live = true;
    supabase!.auth.mfa.listFactors().then(({ data }) => {
      if (!live) return;
      setFactorId(data?.totp.find((f) => f.status === 'verified')?.id ?? null);
      setMfaLoaded(true);
    });
    return () => { live = false; };
  }, []);

  const startEnroll = () => run(async () => {
    const mfa = supabase!.auth.mfa;
    // Remove an unfinished earlier attempt so a new QR code can be issued.
    const { data: list } = await mfa.listFactors();
    for (const f of list?.all ?? []) if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
    const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: `KARVEX ${new Date().toISOString().slice(0, 10)}` });
    if (error || !data) { notify(authMessage(error?.message ?? 'Could not start setup'), 'error'); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setCode('');
  });

  const finishEnroll = () => run(async () => {
    if (!enroll) return;
    if (!/^\d{6}$/.test(code)) { notify('Enter the 6-digit code from your app', 'error'); return; }
    const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) { notify(authMessage(error.message), 'error'); return; }
    setFactorId(enroll.id);
    setEnroll(null);
    notify('Two-step verification is on. You will be asked for a code when you sign in.');
  });

  const disableMfa = async () => {
    if (!factorId) return;
    const ok = await confirm({
      title: 'Turn off two-step verification?',
      message: 'Anyone with your password will be able to sign in. Owners are strongly advised to keep it on.',
      confirmLabel: 'Turn off',
    });
    if (!ok) return;
    await run(async () => {
      const { error } = await supabase!.auth.mfa.unenroll({ factorId });
      if (error) { notify(authMessage(error.message), 'error'); return; }
      await supabase!.auth.refreshSession();
      setFactorId(null);
      notify('Two-step verification turned off', 'info');
    });
  };

  const signOutEverywhere = async () => {
    const ok = await confirm({
      title: 'Sign out on all devices?',
      message: 'Every session, including this one, will end. Use this if a device was lost or someone else may know your password.',
      confirmLabel: 'Sign out everywhere',
    });
    if (!ok) return;
    await run(async () => {
      const { error } = await supabase!.auth.signOut({ scope: 'global' });
      if (error) notify(authMessage(error.message), 'error');
    });
  };

  const doLogout = async () => {
    const ok = await confirm({
      title: 'Log out?',
      message: 'You will return to the sign-in screen. Your records stay saved.',
      confirmLabel: 'Log out',
      tone: 'neutral',
    });
    if (ok) onLogout();
  };

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="bg-slate-50 px-5 py-5 flex items-center gap-4">
          <div className="h-14 w-14 rounded-md bg-brand-700 text-white flex items-center justify-center text-xl font-semibold">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-xl font-semibold text-slate-900 truncate">{displayName}</p>
            <p className="text-sm text-slate-700 truncate">{[roleLabel(role), company.name].filter(Boolean).join(' · ')}</p>
            {email && <p className="text-xs text-slate-600 mt-1 truncate">{email}</p>}
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Profile</h3>
        <p className="text-xs text-slate-500 mb-5">Company details are in Settings. Your email and role cannot be changed here.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Full Name"><div className="relative"><User className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div></Field>
          <Field label="Role"><input className={inputClass} value={roleLabel(role)} readOnly /></Field>
          <Field label="Email"><div className="relative"><Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} value={email} readOnly /></div></Field>
          <Field label="Phone"><div className="relative"><Phone className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div></Field>
          <Field label="City"><div className="relative"><MapPin className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} maxLength={100} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div></Field>
        </div>
        <div className="mt-6 flex items-center gap-2">
          <button onClick={saveProfile} disabled={busy} className="btn btn-primary disabled:opacity-60"><Save className="h-4 w-4" /> Save Changes</button>
          <button onClick={() => setForm({ ...profile, name: profile.name || displayName })} className="btn btn-secondary">Reset</button>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Password</h3>
        <p className="text-xs text-slate-500 mb-5">Enter your current password to set a new one. Other devices are signed out afterwards.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Current password"><div className="relative"><Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input type="password" autoComplete="current-password" className={`${inputClass} pl-9`} value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></div></Field>
          <Field label="New password"><input type="password" autoComplete="new-password" className={inputClass} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Field label="Confirm new password"><input type="password" autoComplete="new-password" className={inputClass} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        </div>
        {captchaEnabled && <div className="mt-4 flex"><Turnstile onToken={setCaptchaToken} resetKey={captchaReset} /></div>}
        <div className="mt-6"><button onClick={changePassword} disabled={busy} className="btn btn-primary disabled:opacity-60">Change Password</button></div>
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Two-step verification</h3>
        <p className="text-xs text-slate-500 mb-4">
          {isOwner ? 'Recommended for owners. ' : ''}After your password, sign-in asks for a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and others).
        </p>
        {!mfaLoaded && <p className="text-sm text-slate-500">Loading…</p>}
        {mfaLoaded && factorId && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="pill pill-success"><ShieldCheck className="h-3.5 w-3.5 inline -mt-0.5" /> On</span>
            <button onClick={disableMfa} disabled={busy} className="btn btn-secondary">Turn off</button>
          </div>
        )}
        {mfaLoaded && !factorId && !enroll && (
          <button onClick={startEnroll} disabled={busy} className="btn btn-primary disabled:opacity-60"><ShieldCheck className="h-4 w-4" /> Set up authenticator app</button>
        )}
        {enroll && (
          <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-4 items-start">
            <img src={enroll.qr} alt="QR code for your authenticator app" className="h-40 w-40 border border-slate-200 rounded-md bg-white" />
            <div className="space-y-3">
              <p className="text-sm text-slate-700">Scan the code with your app, or enter this key: <span className="font-mono text-xs break-all">{enroll.secret}</span></p>
              <Field label="6-digit code"><input className={`${inputClass} !w-40`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
              <div className="flex gap-2">
                <button onClick={finishEnroll} disabled={busy} className="btn btn-primary disabled:opacity-60">Verify and turn on</button>
                <button onClick={() => setEnroll(null)} className="btn btn-secondary">Cancel</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Session</h3>
        <p className="text-xs text-slate-500 mb-3">End your session on this device, or on every device signed in to your account.</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={doLogout} className="btn btn-danger"><LogOut className="h-4 w-4" /> Log out</button>
          <button onClick={signOutEverywhere} disabled={busy} className="btn btn-secondary">Sign out on all devices</button>
        </div>
      </div>
    </div>
  );
}
