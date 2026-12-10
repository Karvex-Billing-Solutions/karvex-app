import { useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import Field, { inputClass } from '@/components/Field';
import { EMAIL_RE, PHONE_RE } from '@/lib/format';
import { User, Mail, Phone, MapPin, Save, LogOut } from 'lucide-react';

interface UserAccountProps {
  onLogout: () => void;
}

export default function UserAccount({ onLogout }: UserAccountProps) {
  const { user, company, updateUser } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [form, setForm] = useState(user);

  const saveProfile = () => {
    if (!form.name.trim()) { notify('Name cannot be empty', 'error'); return; }
    if (form.email && !EMAIL_RE.test(form.email)) { notify('Enter a valid email address', 'error'); return; }
    if (form.phone && !PHONE_RE.test(form.phone)) { notify('Enter a valid phone number', 'error'); return; }
    updateUser({ name: form.name.trim(), email: form.email.trim(), phone: form.phone, city: form.city, role: form.role });
    notify('Profile updated');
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
            {user.avatarInitials}
          </div>
          <div className="min-w-0">
            <p className="text-xl font-semibold text-slate-900 truncate">{user.name}</p>
            <p className="text-sm text-slate-700 truncate">{[user.role, company.name].filter(Boolean).join(' · ')}</p>
            {user.email && <p className="text-xs text-slate-600 mt-1 truncate">{user.email}</p>}
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Profile</h3>
        <p className="text-xs text-slate-500 mb-5">Company details are in Settings.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Full Name"><div className="relative"><User className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div></Field>
          <Field label="Role"><input className={inputClass} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></Field>
          <Field label="Email"><div className="relative"><Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div></Field>
          <Field label="Phone"><div className="relative"><Phone className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div></Field>
          <Field label="City"><div className="relative"><MapPin className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" /><input className={`${inputClass} pl-9`} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div></Field>
        </div>
        <div className="mt-6 flex items-center gap-2">
          <button onClick={saveProfile} className="btn btn-primary"><Save className="h-4 w-4" /> Save Changes</button>
          <button onClick={() => setForm(user)} className="btn btn-secondary">Reset</button>
        </div>
      </div>

      <div className="card p-5">
        <h3 className="card-title mb-1">Session</h3>
        <p className="text-xs text-slate-500 mb-3">End your session on this device.</p>
        <button onClick={doLogout} className="btn btn-danger"><LogOut className="h-4 w-4" /> Log out</button>
      </div>
    </div>
  );
}
