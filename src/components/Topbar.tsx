import { useEffect, useRef, useState } from 'react';
import { Search, Bell, Menu, UserCircle, LogOut, Settings as SettingsIcon, ChevronDown } from 'lucide-react';
import { useStore } from '@/store/StoreContext';
import { formatINR } from '@/lib/format';
import type { ViewKey } from './Sidebar';

interface TopbarProps {
  title: string;
  subtitle: string;
  onMenu: () => void;
  onNavigate: (v: ViewKey) => void;
  onLogout: () => void;
}

interface SearchResult {
  label: string;
  sub: string;
  view: ViewKey;
}

export default function Topbar({ title, subtitle, onMenu, onNavigate, onLogout }: TopbarProps) {
  const { user, items, parties, vouchers, expenses, bills, lowStock, preferences } = useStore();
  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (bellRef.current && !bellRef.current.contains(t)) setBellOpen(false);
      if (profileRef.current && !profileRef.current.contains(t)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const results: SearchResult[] = query.trim().length > 0
    ? [
        ...items.filter((i) => `${i.name} ${i.sku}`.toLowerCase().includes(query.toLowerCase())).slice(0, 3).map((i) => ({ label: i.name, sub: `Item · ${i.sku}`, view: 'inventory' as ViewKey })),
        ...parties.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 3).map((p) => ({ label: p.name, sub: `${p.type} · ${p.city}`, view: p.type === 'Customer' ? ('customers' as ViewKey) : ('suppliers' as ViewKey) })),
        ...vouchers.filter((v) => v.number.toLowerCase().includes(query.toLowerCase())).slice(0, 3).map((v) => ({ label: v.number, sub: `${v.kind} · ${v.partyName}`, view: v.kind === 'Sale' ? ('sales' as ViewKey) : ('purchases' as ViewKey) })),
        ...expenses.filter((e) => e.description.toLowerCase().includes(query.toLowerCase())).slice(0, 2).map((e) => ({ label: e.description, sub: `Expense · ${e.category}`, view: 'expenses' as ViewKey })),
      ]
    : [];

  const notifications = [
    ...vouchers
      .filter((v) => bills[v.id]?.status === 'Overdue')
      .map((v) => ({
        id: `due-${v.id}`,
        text: `${v.kind === 'Sale' ? 'Overdue' : 'Payment overdue'}: ${v.number} · ${v.partyName} · ${formatINR(bills[v.id].balance)}`,
        view: (v.kind === 'Sale' ? 'sales' : 'purchases') as ViewKey,
      })),
    ...(preferences.lowStockAlerts
      ? lowStock.map((i) => ({ id: `stock-${i.id}`, text: `Low stock: ${i.name} (${i.stock} ${i.unit})`, view: 'inventory' as ViewKey }))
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
                  onMouseDown={() => { onNavigate(r.view); setQuery(''); setShowResults(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50"
                >
                  <p className="text-sm font-medium text-slate-800">{r.label}</p>
                  <p className="text-xs text-slate-500">{r.sub}</p>
                </button>
              ))}
            </div>
          )}
          {showResults && query.trim() && results.length === 0 && (
            <div className="absolute top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg py-3 px-3 text-sm text-slate-500">No matches found</div>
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
              {notifications.length === 0 && <p className="px-3 py-4 text-sm text-slate-500">You're all caught up.</p>}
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
              {user.avatarInitials}
            </span>
            <ChevronDown className="hidden sm:block h-4 w-4 text-slate-500" />
          </button>
          {profileOpen && (
            <div className="absolute right-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
              <div className="px-3 py-3 border-b border-slate-100">
                <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
                <p className="text-xs text-slate-500 truncate">{user.email}</p>
              </div>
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
