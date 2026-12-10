import { useRef, useState } from 'react';
import { useStore, normalizeData, type Company } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import Field, { inputClass } from '@/components/Field';
import { STATES, gstinError, stateFromGstin } from '@/lib/gst';
import { EMAIL_RE, PHONE_RE, todayISO } from '@/lib/format';
import { useBusy } from '@/lib/useBusy';
import { Settings as SettingsIcon, Database, Building2, RotateCcw, Upload, Download, Sparkles } from 'lucide-react';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function Settings() {
  const store = useStore();
  const { company, preferences, updateCompany, updatePreferences, replaceData, resetData, loadSampleData, isEmpty, mode } = store;
  const cloud = mode === 'cloud';
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const [tab, setTab] = useState<'company' | 'preferences' | 'data'>('company');
  const [form, setForm] = useState<Company>(company);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (patch: Partial<Company>) => setForm({ ...form, ...patch });

  const saveCompany = () => {
    if (!form.name.trim()) { notify('Company name is required', 'error'); return; }
    const gstErr = gstinError(form.gstin);
    if (gstErr) { notify(gstErr, 'error'); return; }
    if (form.gstin && form.state && stateFromGstin(form.gstin) !== form.state) {
      notify('State does not match the first two digits of your GSTIN', 'error'); return;
    }
    if (form.email && !EMAIL_RE.test(form.email)) { notify('Enter a valid email address', 'error'); return; }
    if (form.phone && !PHONE_RE.test(form.phone)) { notify('Enter a valid phone number', 'error'); return; }
    run(async () => {
      const res = await updateCompany({ ...form, name: form.name.trim(), gstin: form.gstin.trim().toUpperCase(), ifsc: form.ifsc.trim().toUpperCase() });
      if (res.ok) notify('Company details saved'); else notify(res.error, 'error');
    });
  };

  const exportBackup = () => {
    const { items, parties, vouchers, payments, expenses } = store;
    const blob = new Blob([JSON.stringify({ app: 'karvex', version: 1, exportedAt: new Date().toISOString(), items, parties, vouchers, payments, expenses, company }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `karvex-backup-${todayISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Backup downloaded. Keep it somewhere safe.');
  };

  const restoreBackup = async (file: File) => {
    try {
      const data = normalizeData(JSON.parse(await file.text()));
      const ok = await confirm({
        title: 'Restore this backup?',
        message: `It contains ${data.vouchers.length} bills, ${data.parties.length} parties and ${data.items.length} items. Everything currently in the app will be replaced.`,
        confirmLabel: 'Restore',
      });
      if (!ok) return;
      replaceData(data);
      setForm(data.company);
      notify('Backup restored');
    } catch {
      notify('Could not read that file. Choose a KARVEX backup (.json).', 'error');
    }
  };

  const erase = async () => {
    const ok = await confirm({
      title: 'Erase all records?',
      message: 'All items, parties, bills, payments and expenses will be deleted. Company details are kept. Download a backup first if you may need them.',
      confirmLabel: 'Erase everything',
    });
    if (ok) { resetData(); notify('All records erased', 'info'); }
  };

  const sample = async () => {
    const ok = isEmpty || await confirm({
      title: 'Replace with sample data?',
      message: 'Your current records will be replaced with demo records. Download a backup first if you need them.',
      confirmLabel: 'Load sample data',
    });
    if (ok) { loadSampleData(); notify('Sample data loaded'); }
  };

  const tabs = [
    { key: 'company' as const, label: 'Company', icon: Building2 },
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
            <p className="text-xs text-slate-500">Printed on your invoices. Your state decides whether CGST + SGST or IGST applies.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Company Name"><input className={inputClass} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="GSTIN">
              <input className={inputClass} value={form.gstin} maxLength={15} placeholder="27ABCDE1234F1Z5"
                onChange={(e) => { const g = e.target.value.toUpperCase(); set({ gstin: g, state: stateFromGstin(g) || form.state }); }} />
            </Field>
            <Field label="Address" className="sm:col-span-2"><input className={inputClass} value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label="City"><input className={inputClass} value={form.city} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="PIN Code"><input className={inputClass} value={form.pincode} inputMode="numeric" maxLength={6} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="State">
              <select className={inputClass} value={form.state} onChange={(e) => set({ state: e.target.value })}>
                <option value="">Select state</option>
                {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
              </select>
            </Field>
            <Field label="Phone"><input className={inputClass} value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
            <Field label="Email"><input className={inputClass} value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Bank &amp; UPI (shown on invoices)</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Bank Name"><input className={inputClass} value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} /></Field>
              <Field label="Account Number"><input className={inputClass} value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} /></Field>
              <Field label="IFSC"><input className={inputClass} value={form.ifsc} maxLength={11} onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} /></Field>
              <Field label="UPI ID"><input className={inputClass} value={form.upiId} placeholder="name@bank" onChange={(e) => set({ upiId: e.target.value })} /></Field>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Invoice Settings</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Sales invoice prefix"><input className={inputClass} value={form.salePrefix} placeholder="INV-" onChange={(e) => set({ salePrefix: e.target.value })} /></Field>
              <Field label="Purchase prefix (when no bill number is entered)"><input className={inputClass} value={form.purchasePrefix} placeholder="PUR-" onChange={(e) => set({ purchasePrefix: e.target.value })} /></Field>
              <Field label="Terms printed on invoices" className="sm:col-span-2">
                <textarea className={`${inputClass} min-h-[4.5rem] py-2`} value={form.terms} onChange={(e) => set({ terms: e.target.value })} />
              </Field>
            </div>
          </div>

          <div className="flex gap-2">
            <button onClick={saveCompany} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save Company Details'}</button>
            <button onClick={() => setForm(company)} className="btn btn-secondary">Discard Changes</button>
          </div>
        </div>
      )}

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
              {cloud
                ? 'Your records are saved securely online and available on any device you sign in from. You can also download a copy for your own files.'
                : 'Records are currently saved in this browser on this device. Download a backup regularly, especially before clearing browser data.'}
            </p>
          </div>
          {cloud ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button onClick={exportBackup} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition">
                <Download className="h-6 w-6 text-emerald-700" />
                <span className="text-sm font-medium text-slate-800">Download a Copy</span>
                <span className="text-xs text-slate-500 text-center">All records as a .json file</span>
              </button>
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button onClick={exportBackup} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition">
              <Download className="h-6 w-6 text-emerald-700" />
              <span className="text-sm font-medium text-slate-800">Download Backup</span>
              <span className="text-xs text-slate-500 text-center">All records as a .json file</span>
            </button>
            <button onClick={() => fileRef.current?.click()} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition">
              <Upload className="h-6 w-6 text-brand-700" />
              <span className="text-sm font-medium text-slate-800">Restore Backup</span>
              <span className="text-xs text-slate-500 text-center">Replace records from a file</span>
            </button>
            <button onClick={sample} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50 transition">
              <Sparkles className="h-6 w-6 text-amber-700" />
              <span className="text-sm font-medium text-slate-800">Load Sample Data</span>
              <span className="text-xs text-slate-500 text-center">For demos and training</span>
            </button>
            <button onClick={erase} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-red-300 hover:bg-red-50 transition">
              <RotateCcw className="h-6 w-6 text-rose-700" />
              <span className="text-sm font-medium text-slate-800">Erase All Records</span>
              <span className="text-xs text-slate-500 text-center">Start with an empty book</span>
            </button>
          </div>
          )}
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreBackup(f); e.target.value = ''; }} />
        </div>
      )}
    </div>
  );
}
