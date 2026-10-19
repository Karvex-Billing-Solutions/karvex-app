import { useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import Field, { inputClass } from '@/components/Field';
import { User, Mail, Phone, Building2, MapPin, BadgeCheck, Save, LogOut, Shield, Bell } from 'lucide-react';

interface UserAccountProps {
  onLogout: () => void;
}

export default function UserAccount({ onLogout }: UserAccountProps) {
  const { user, preferences, updateUser, updatePreferences } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [tab, setTab] = useState<'profile' | 'security' | 'preferences'>('profile');
  const [form, setForm] = useState(user);

  const saveProfile = () => {
    if (!form.name.trim()) { notify('Name cannot be empty', 'error'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) { notify('Enter a valid email address', 'error'); return; }
    updateUser({
      name: form.name,
      email: form.email,
      phone: form.phone,
      company: form.company,
      gstin: form.gstin,
      city: form.city,
    });
    notify('Profile updated successfully');
  };

  const doLogout = async () => {
    const ok = await confirm({
      title: 'Log out?',
      message: 'You will return to the sign-in screen. Unsaved changes in forms may be lost.',
      confirmLabel: 'Log out',
      tone: 'neutral',
    });
    if (ok) {
      notify('You have been logged out', 'info');
      onLogout();
    }
  };

  const tabs = [
    { key: 'profile' as const, label: 'Profile', icon: User },
    { key: 'security' as const, label: 'Security', icon: Shield },
    { key: 'preferences' as const, label: 'Preferences', icon: Bell },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 px-6 py-8 text-white flex items-center gap-4">
          <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-xl font-semibold">
            {user.avatarInitials}
          </div>
          <div>
            <p className="text-xl font-semibold flex items-center gap-2">{user.name} <BadgeCheck className="h-4 w-4 text-emerald-300" /></p>
            <p className="text-sm opacity-80">{user.role} · {user.company}</p>
            <p className="text-xs opacity-70 mt-1">{user.email}</p>
          </div>
        </div>
        <div className="px-6 border-b border-slate-100 flex gap-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex items-center gap-1.5 px-3 py-3 text-sm font-medium border-b-2 -mb-px transition ${tab === t.key ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              >
                <Icon className="h-4 w-4" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'profile' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h3 className="text-base font-semibold text-slate-900 mb-1">Edit Profile</h3>
          <p className="text-xs text-slate-500 mb-5">Update your account details. Changes are saved locally.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Full Name"><div className="relative"><User className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} pl-9`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div></Field>
            <Field label="Email"><div className="relative"><Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} pl-9`} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div></Field>
            <Field label="Phone"><div className="relative"><Phone className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} pl-9`} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div></Field>
            <Field label="City"><div className="relative"><MapPin className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} pl-9`} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div></Field>
            <Field label="Company"><div className="relative"><Building2 className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input className={`${inputClass} pl-9`} value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} /></div></Field>
            <Field label="GSTIN"><input className={inputClass} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} /></Field>
          </div>
          <div className="mt-6 flex items-center gap-2">
            <button onClick={saveProfile} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition">
              <Save className="h-4 w-4" /> Save Changes
            </button>
            <button onClick={() => setForm(user)} className="px-4 py-2 text-sm rounded-lg text-slate-600 hover:bg-slate-100">Reset</button>
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 mb-1">Security</h3>
            <p className="text-xs text-slate-500 mb-5">Manage your sign-in and session.</p>
            <div className="space-y-4 max-w-md">
              <Field label="Current Password"><input type="password" className={inputClass} defaultValue="" placeholder="••••••••" /></Field>
              <Field label="New Password"><input type="password" className={inputClass} defaultValue="" placeholder="••••••••" /></Field>
              <Field label="Confirm New Password"><input type="password" className={inputClass} defaultValue="" placeholder="••••••••" /></Field>
              <button onClick={() => notify('Password updated successfully')} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition">
                <Shield className="h-4 w-4" /> Update Password
              </button>
            </div>
          </div>
          <div className="pt-5 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-1">Session</h4>
            <p className="text-xs text-slate-500 mb-3">End your current session on this device.</p>
            <button onClick={doLogout} className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition">
              <LogOut className="h-4 w-4" /> Log out
            </button>
          </div>
        </div>
      )}

      {tab === 'preferences' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h3 className="text-base font-semibold text-slate-900 mb-1">Preferences</h3>
          <p className="text-xs text-slate-500 mb-5">Control notifications and accounting behaviour.</p>
          <div className="divide-y divide-slate-100">
            {([
              { key: 'gstEnabled', label: 'Enable GST calculations', hint: 'Apply GST on sales and purchases' },
              { key: 'lowStockAlerts', label: 'Low-stock alerts', hint: 'Warn when items drop below reorder level' },
              { key: 'emailNotifications', label: 'Email notifications', hint: 'Receive invoice and payment emails' },
              { key: 'compactMode', label: 'Compact mode', hint: 'Reduce padding in tables and cards' },
            ] as const).map((p) => (
              <div key={p.key} className="flex items-center justify-between py-4">
                <div>
                  <p className="text-sm font-medium text-slate-800">{p.label}</p>
                  <p className="text-xs text-slate-500">{p.hint}</p>
                </div>
                <button
                  onClick={() => { updatePreferences({ [p.key]: !preferences[p.key] }); notify(`${p.label} ${!preferences[p.key] ? 'enabled' : 'disabled'}`); }}
                  className={`relative h-6 w-11 rounded-full transition ${preferences[p.key] ? 'bg-emerald-600' : 'bg-slate-300'}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${preferences[p.key] ? 'left-[1.375rem]' : 'left-0.5'}`} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
