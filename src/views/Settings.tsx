import { useState } from 'react';
import type { Company } from '@/lib/types';
import { useBusiness } from '@/store/session';
import { useToast } from '@/components/toast-context';
import Field, { inputClass } from '@/components/Field';
import * as api from '@/lib/api';
import { useSave } from '@/lib/queries';
import { STATES, stateFromGstin } from '@/lib/gst';
import { todayISO } from '@/lib/format';
import { companyError } from '@/lib/validation';
import { useBusy } from '@/lib/useBusy';
import { logoFromFile } from '@/lib/logo';
import { Settings as SettingsIcon, Database, Building2, Download, Users } from 'lucide-react';
import Members from '@/components/Members';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function Settings() {
  const { company, preferences, updatePreferences, isOwner, businessId } = useBusiness();
  const { notify } = useToast();
  const [busy, run] = useBusy();
  const [tab, setTab] = useState<'company' | 'members' | 'preferences' | 'data'>('company');
  const [form, setForm] = useState<Company>(company);
  const update = useSave('company', (b, c: Company) => api.updateCompany(b, c));

  const set = (patch: Partial<Company>) => setForm({ ...form, ...patch });

  const saveCompany = () => {
    const problem = companyError(form);
    if (problem) { notify(problem, 'error'); return; }
    run(async () => {
      try {
        const saved = await update.mutateAsync({ ...form, name: form.name.trim(), gstin: form.gstin.trim().toUpperCase(), ifsc: form.ifsc.trim().toUpperCase() });
        setForm(saved);
        notify('Company details saved');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    try { set({ logo: await logoFromFile(file) }); }
    catch (e) { notify(e instanceof Error ? e.message : 'This picture could not be used.', 'error'); }
  };

  const exportBackup = () => run(async () => {
    try {
      const data = await api.exportAll(businessId);
      const blob = new Blob([JSON.stringify({ app: 'karvex', version: 2, exportedAt: new Date().toISOString(), company, ...data }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `karvex-copy-${todayISO()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('Copy downloaded. Keep it somewhere safe.');
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const tabs = [
    { key: 'company' as const, label: 'Company', icon: Building2 },
    ...(isOwner ? [{ key: 'members' as const, label: 'Members', icon: Users }] : []),
    { key: 'preferences' as const, label: 'Preferences', icon: SettingsIcon },
    { key: 'data' as const, label: 'Data & Backup', icon: Database },
  ];

  const [fyMonth] = preferences.fiscalYearStart.split('-').map(Number);

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="px-4 sm:px-6 border-b border-slate-100 flex gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex items-center gap-1.5 px-3 py-3 text-sm font-medium border-b-2 -mb-px transition whitespace-nowrap ${tab === t.key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
              >
                <Icon className="h-4 w-4" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'company' && (
        <div className="card p-5 space-y-5">
          <div>
            <h3 className="card-title mb-1">Company Information</h3>
            <p className="text-xs text-slate-500">Printed on your invoices. Your state decides whether CGST + SGST or IGST applies.{isOwner ? '' : ' Only the owner can change these details.'}</p>
          </div>
          <div>
            <p className="field-label">Logo (printed on your bills)</p>
            <div className="flex flex-wrap items-center gap-3">
              {form.logo
                ? <img src={form.logo} alt="Your logo" className="h-14 max-w-[12rem] object-contain rounded-md border border-slate-200 bg-white p-1" />
                : <span className="text-sm text-slate-500">No logo yet</span>}
              {isOwner && (
                <>
                  <label className="btn btn-secondary cursor-pointer">
                    {form.logo ? 'Change logo' : 'Upload logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
                      onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  {form.logo && <button type="button" onClick={() => set({ logo: '' })} className="btn btn-secondary">Remove</button>}
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">PNG, JPG or WebP. Click "Save Company Details" to keep it.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field required label="Company Name"><input className={inputClass} maxLength={200} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="GSTIN">
              <input className={inputClass} value={form.gstin} maxLength={15} placeholder="27ABCDE1234F1Z5"
                onChange={(e) => { const g = e.target.value.toUpperCase(); set({ gstin: g, state: stateFromGstin(g) || form.state }); }} />
            </Field>
            <Field label="Address" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label="City"><input className={inputClass} maxLength={100} value={form.city} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="PIN Code"><input className={inputClass} value={form.pincode} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="State">
              <select className={inputClass} value={form.state} onChange={(e) => set({ state: e.target.value })}>
                <option value="">Select state</option>
                {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
              </select>
            </Field>
            <Field label="Phone"><input className={inputClass} maxLength={20} value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label="Email"><input className={inputClass} maxLength={200} value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Bank &amp; UPI (shown on invoices)</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Bank Name"><input className={inputClass} maxLength={100} value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} /></Field>
              <Field label="Account Number"><input className={inputClass} maxLength={30} value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} /></Field>
              <Field label="IFSC"><input className={inputClass} value={form.ifsc} maxLength={11} onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} /></Field>
              <Field label="UPI ID"><input className={inputClass} maxLength={100} value={form.upiId} placeholder="name@bank" onChange={(e) => set({ upiId: e.target.value })} /></Field>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Invoice Settings</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Sales invoice prefix"><input className={inputClass} maxLength={10} value={form.salePrefix} placeholder="INV-" onChange={(e) => set({ salePrefix: e.target.value })} /></Field>
              <Field label="Purchase prefix (when no bill number is entered)"><input className={inputClass} maxLength={10} value={form.purchasePrefix} placeholder="PUR-" onChange={(e) => set({ purchasePrefix: e.target.value })} /></Field>
              <Field label="Terms printed on invoices" className="sm:col-span-2">
                <textarea className={`${inputClass} min-h-[4.5rem] py-2`} maxLength={1000} value={form.terms} onChange={(e) => set({ terms: e.target.value })} />
              </Field>
            </div>
          </div>

          <div className="flex gap-2">
            <button onClick={saveCompany} disabled={busy || !isOwner} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save Company Details'}</button>
            <button onClick={() => setForm(company)} className="btn btn-secondary">Discard Changes</button>
          </div>
        </div>
      )}

      {tab === 'members' && isOwner && <Members />}

      {tab === 'preferences' && (
        <div className="card p-5">
          <h3 className="card-title mb-1">Preferences</h3>
          <p className="text-xs text-slate-500 mb-5">These apply on this device.</p>
          <div className="flex items-center justify-between py-4 gap-4">
            <div><p className="text-sm font-medium text-slate-800">Low-stock alerts</p><p className="text-xs text-slate-500">Show items at or below their reorder level in notifications and Inventory</p></div>
            <button
              role="switch"
              aria-checked={preferences.lowStockAlerts}
              aria-label="Low-stock alerts"
              onClick={() => { updatePreferences({ lowStockAlerts: !preferences.lowStockAlerts }); notify(`Low-stock alerts ${!preferences.lowStockAlerts ? 'on' : 'off'}`); }}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${preferences.lowStockAlerts ? 'bg-brand-600' : 'bg-slate-300'}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${preferences.lowStockAlerts ? 'left-[1.375rem]' : 'left-0.5'}`} />
            </button>
          </div>
          <div className="flex items-center justify-between py-4 gap-4 border-t border-slate-100">
            <div><p className="text-sm font-medium text-slate-800">Financial year starts in</p><p className="text-xs text-slate-500">Used for "This financial year" and report defaults</p></div>
            <select className={`${inputClass} !w-auto`} value={fyMonth || 4}
              onChange={(e) => { updatePreferences({ fiscalYearStart: `${String(+e.target.value).padStart(2, '0')}-01` }); notify('Financial year updated'); }}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
        </div>
      )}

      {tab === 'data' && (
        <div className="card p-5 space-y-5">
          <div>
            <h3 className="card-title mb-1">Data &amp; Backup</h3>
            <p className="text-xs text-slate-500">
              Your records are saved securely online and available on any device you sign in from. You can also download a copy for your own files.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button onClick={exportBackup} disabled={busy} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition disabled:opacity-60">
              <Download className="h-6 w-6 text-emerald-700" />
              <span className="text-sm font-medium text-slate-800">{busy ? 'Preparing…' : 'Download a Copy'}</span>
              <span className="text-xs text-slate-500 text-center">All records as a .json file</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
