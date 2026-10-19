import { useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';
import Field, { inputClass } from '@/components/Field';
import { Settings as SettingsIcon, Database, Palette, Building2, RotateCcw, Trash2, Download } from 'lucide-react';

const CURRENCIES = [
  { code: 'INR', label: 'Indian Rupee (₹)' },
  { code: 'USD', label: 'US Dollar ($)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'GBP', label: 'British Pound (£)' },
];

export default function Settings() {
  const { preferences, updatePreferences } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [tab, setTab] = useState<'company' | 'preferences' | 'data'>('company');

  const resetData = async () => {
    const ok = await confirm({
      title: 'Reset all data?',
      message: 'This will clear vouchers, expenses, inventory and parties from local state, restoring demo defaults. This cannot be undone.',
      confirmLabel: 'Reset',
    });
    if (ok) {
      localStorage.removeItem('bkh_user');
      localStorage.removeItem('bkh_prefs');
      notify('All data has been reset', 'info');
      setTimeout(() => window.location.reload(), 600);
    }
  };

  const clearProfile = async () => {
    const ok = await confirm({
      title: 'Clear saved profile?',
      message: 'Your saved name, email and preferences will be removed from this browser.',
      confirmLabel: 'Clear',
    });
    if (ok) {
      localStorage.removeItem('bkh_user');
      localStorage.removeItem('bkh_prefs');
      notify('Saved profile cleared', 'info');
    }
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ preferences, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'karvex-settings.json';
    a.click();
    URL.revokeObjectURL(url);
    notify('Settings exported');
  };

  const tabs = [
    { key: 'company' as const, label: 'Company', icon: Building2 },
    { key: 'preferences' as const, label: 'Preferences', icon: SettingsIcon },
    { key: 'data' as const, label: 'Data', icon: Database },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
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

      {tab === 'company' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 mb-1">Company Information</h3>
            <p className="text-xs text-slate-500 mb-5">These details appear on invoices and reports.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Company Name"><input className={inputClass} defaultValue="Agarwal General Store" /></Field>
            <Field label="GSTIN"><input className={inputClass} defaultValue="27ABCDE1234F1Z5" /></Field>
            <Field label="Registered Address"><input className={inputClass} defaultValue="Shop 12, Crawford Market, Mumbai 400001" /></Field>
            <Field label="Contact Phone"><input className={inputClass} defaultValue="+91 98300 12345" /></Field>
            <Field label="Currency">
              <select className={inputClass} value={preferences.currency} onChange={(e) => { updatePreferences({ currency: e.target.value }); notify('Currency updated'); }}>
                {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Fiscal Year Start"><input type="date" className={inputClass} defaultValue="2026-04-01" /></Field>
          </div>
          <button onClick={() => notify('Company settings saved')} className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition">Save Company Settings</button>
        </div>
      )}

      {tab === 'preferences' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h3 className="text-base font-semibold text-slate-900 mb-1">Application Preferences</h3>
          <p className="text-xs text-slate-500 mb-5">Toggle features and behaviours.</p>
          <div className="divide-y divide-slate-100">
            {([
              { key: 'gstEnabled', label: 'Enable GST calculations', hint: 'Apply GST on sales and purchases' },
              { key: 'lowStockAlerts', label: 'Low-stock alerts', hint: 'Show banner when stock is below reorder level' },
              { key: 'emailNotifications', label: 'Email notifications', hint: 'Send invoice and payment reminders' },
              { key: 'compactMode', label: 'Compact mode', hint: 'Denser layout for tables and cards' },
            ] as const).map((p) => (
              <div key={p.key} className="flex items-center justify-between py-4">
                <div><p className="text-sm font-medium text-slate-800">{p.label}</p><p className="text-xs text-slate-500">{p.hint}</p></div>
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

      {tab === 'data' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 mb-1">Data Management</h3>
            <p className="text-xs text-slate-500 mb-5">Export, clear or reset your local data.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button onClick={exportData} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/40 transition">
              <Download className="h-6 w-6 text-emerald-600" />
              <span className="text-sm font-medium text-slate-800">Export Settings</span>
              <span className="text-xs text-slate-500">Download as JSON</span>
            </button>
            <button onClick={clearProfile} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 transition">
              <Trash2 className="h-6 w-6 text-amber-600" />
              <span className="text-sm font-medium text-slate-800">Clear Saved Profile</span>
              <span className="text-xs text-slate-500">Remove local user data</span>
            </button>
            <button onClick={resetData} className="flex flex-col items-center gap-2 p-5 rounded-xl border border-slate-200 hover:border-rose-400 hover:bg-rose-50/40 transition">
              <RotateCcw className="h-6 w-6 text-rose-600" />
              <span className="text-sm font-medium text-slate-800">Reset All Data</span>
              <span className="text-xs text-slate-500">Restore demo defaults</span>
            </button>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 flex items-center gap-3">
            <Palette className="h-5 w-5 text-slate-400" />
            <p className="text-xs text-slate-500">All data is stored locally in your browser. No backend or cloud sync is used.</p>
          </div>
        </div>
      )}
    </div>
  );
}
