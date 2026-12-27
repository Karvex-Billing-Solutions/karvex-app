import { useEffect, useRef, useState } from 'react';
import { Search, Bell, Menu, UserCircle, LogOut, Settings as SettingsIcon, ChevronDown, Building2, Check } from 'lucide-react';
import { useBusiness } from '@/store/session';
import { useNotifications, useSearch } from '@/lib/queries';
import { useDebounced } from '@/lib/hooks';
import { formatINR } from '@/lib/format';
import type { Membership } from '@/lib/types';
import type { ViewKey } from './Sidebar';

interface TopbarProps {
  title: string;
  subtitle: string;
  onMenu: () => void;
  onNavigate: (v: ViewKey) => void;
  onLogout: () => void;
  /** Every company this person can open; with more than one, the account menu switches between them. */
  companies: Membership[];
  onSwitchCompany: (businessId: string) => void;
}

const searchView = (type: string, kind: string): ViewKey => {
  if (type === 'item') return 'inventory';
  if (type === 'party') return kind === 'Supplier' ? 'suppliers' : 'customers';
  if (type === 'bill') return kind === 'Purchase' ? 'purchases' : 'sales';
  return 'expenses';
};

export default function Topbar({ title, subtitle, onMenu, onNavigate, onLogout, companies, onSwitchCompany }: TopbarProps) {
  const { displayName, initials, email, preferences, company, businessId } = useBusiness();
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query.trim(), 250);
  const [showResults, setShowResults] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const search = useSearch(debounced);
  const notes = useNotifications();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (bellRef.current && !bellRef.current.contains(t)) setBellOpen(false);
      if (profileRef.current && !profileRef.current.contains(t)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const results = debounced ? (search.data ?? []) : [];

  const notifications = [
    ...(notes.data?.overdue ?? []).map((v) => ({
      id: `due-${v.id}`,
      text: `${v.kind === 'Sale' ? 'Overdue' : 'Payment overdue'}: ${v.number} · ${v.partyName} · ${formatINR(v.balance)}`,
      view: (v.kind === 'Sale' ? 'sales' : 'purchases') as ViewKey,
    })),
    ...(preferences.lowStockAlerts
      ? (notes.data?.low ?? []).map((i) => ({ id: `stock-${i.id}`, text: `Low stock: ${i.name} (${i.stock} ${i.unit})`, view: 'inventory' as ViewKey }))
      : []),
  ];

  return (
    <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
      <div className="px-4 sm:px-6 py-3 flex items-center gap-3">
        <button onClick={onMenu} aria-label="Open menu" className="md:hidden icon-btn !h-9 !w-9">
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-slate-900 truncate leading-6">{title}</h1>
          <p className="text-xs text-slate-600 truncate">{subtitle}</p>
        </div>

        <div className="hidden md:flex relative w-72" onBlur={() => setTimeout(() => setShowResults(false), 150)}>
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            maxLength={100}
            onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
            onFocus={() => setShowResults(true)}
            placeholder="Search items, parties, invoices..."
            className="input pl-9 bg-slate-50"
          />
          {showResults && results.length > 0 && (
            <div className="absolute top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-72 overflow-y-auto">
              {results.map((r, i) => (
                <button
                  key={i}
                  onMouseDown={() => { onNavigate(searchView(r.type, r.kind)); setQuery(''); setShowResults(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50"
                >
                  <p className="text-sm font-medium text-slate-800">{r.label}</p>
                  <p className="text-xs text-slate-500">{r.sub}</p>
                </button>
              ))}
            </div>
          )}
          {showResults && debounced && !search.isFetching && results.length === 0 && (
            <div className="absolute top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg py-3 px-3 text-sm text-slate-500">
              {search.isError ? 'Search is unavailable right now' : 'No matches found'}
            </div>
          )}
        </div>

        <div className="relative" ref={bellRef}>
          <button onClick={() => setBellOpen((v) => !v)} aria-label="Notifications" aria-expanded={bellOpen} className="relative icon-btn !h-9 !w-9">
            <Bell className="h-5 w-5" />
            {notifications.length > 0 && <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-red-600 ring-2 ring-white" />}
          </button>
          {bellOpen && (
            <div className="absolute right-0 top-full mt-1 w-80 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-50 max-h-96 overflow-y-auto">
              <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">Notifications</p>
              {notes.isError && <p className="px-3 py-4 text-sm text-slate-500">Could not load notifications.</p>}
              {!notes.isError && notifications.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">{notes.isPending ? 'Loading…' : "You're all caught up."}</p>}
              {notifications.map((n) => (
                <button key={n.id} onClick={() => { onNavigate(n.view); setBellOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-start gap-2">
                  <span className="mt-1.5 h-2 w-2 rounded-full bg-red-600" />
                  <span className="text-sm text-slate-700">{n.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button onClick={() => setProfileOpen((v) => !v)} aria-label="Account menu" aria-expanded={profileOpen} className="flex items-center gap-1.5 rounded-full">
            <span className="h-8 w-8 rounded-full bg-brand-700 text-white flex items-center justify-center text-xs font-semibold">
              {initials}
            </span>
            <ChevronDown className="hidden sm:block h-4 w-4 text-slate-500" />
          </button>
          {profileOpen && (
            <div className="absolute right-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
              <div className="px-3 py-3 border-b border-slate-100">
                <p className="text-sm font-semibold text-slate-900 truncate">{displayName}</p>
                <p className="text-xs text-slate-500 truncate">{email}</p>
                <p className="text-xs text-slate-700 truncate mt-1">{company.name}</p>
              </div>
              {companies.length > 1 && (
                <div role="group" aria-label="Switch company" className="border-b border-slate-100 py-1 max-h-48 overflow-y-auto">
                  <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Switch company</p>
                  {companies.map((c) => {
                    const open = c.businessId === businessId;
                    return (
                      <button key={c.businessId} aria-current={open ? 'true' : undefined}
                        onClick={() => { setProfileOpen(false); if (!open) onSwitchCompany(c.businessId); }}
                        className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                        <Building2 className="h-4 w-4 shrink-0 text-slate-500" />
                        <span className="flex-1 truncate">{c.name}</span>
                        {open && <Check className="h-4 w-4 shrink-0 text-brand-700" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <button onClick={() => { onNavigate('account'); setProfileOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                <UserCircle className="h-4 w-4 text-slate-500" /> My Account
              </button>
              <button onClick={() => { onNavigate('settings'); setProfileOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                <SettingsIcon className="h-4 w-4 text-slate-500" /> Settings
              </button>
              <button onClick={onLogout} className="w-full text-left px-3 py-2.5 hover:bg-red-50 flex items-center gap-2 text-sm text-red-700 border-t border-slate-100">
                <LogOut className="h-4 w-4" /> Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
