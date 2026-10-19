import { useEffect, useRef, useState } from 'react';
import { Search, Bell, Menu, Plus, ShoppingCart, Receipt, Package, TrendingUp, UserCircle, LogOut, Settings as SettingsIcon, ChevronDown } from 'lucide-react';
import { useStore } from '@/store/StoreContext';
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
  const { user, items, parties, vouchers, expenses } = useStore();
  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (bellRef.current && !bellRef.current.contains(t)) setBellOpen(false);
      if (newRef.current && !newRef.current.contains(t)) setNewMenu(false);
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
    { id: 1, text: 'Low stock: Cod (3 Box)', view: 'inventory' as ViewKey },
    { id: 2, text: 'Low stock: Tuna (5 Box)', view: 'inventory' as ViewKey },
    { id: 3, text: 'GST filing due 20 Oct', view: 'reports' as ViewKey },
  ];

  const newItems = [
    { label: 'New Sale', icon: ShoppingCart, view: 'sales' as ViewKey },
    { label: 'New Purchase', icon: Receipt, view: 'purchases' as ViewKey },
    { label: 'New Item', icon: Package, view: 'inventory' as ViewKey },
    { label: 'New Expense', icon: TrendingUp, view: 'expenses' as ViewKey },
  ];

  return (
    <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200">
      <div className="px-4 sm:px-6 lg:px-8 py-4 flex items-center gap-3">
        <button onClick={onMenu} className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100">
          <Menu className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl font-semibold text-slate-900 truncate">{title}</h1>
          <p className="text-xs sm:text-sm text-slate-500 truncate">{subtitle}</p>
        </div>

        <div className="hidden md:flex relative w-72" onBlur={() => setTimeout(() => setShowResults(false), 150)}>
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
            onFocus={() => setShowResults(true)}
            placeholder="Search items, parties, invoices..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-100 border border-transparent focus:bg-white focus:border-emerald-400 focus:outline-none transition"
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
            <div className="absolute top-full mt-1 left-0 right-0 bg-white border border-slate-200 rounded-xl shadow-lg py-3 px-3 text-sm text-slate-400">No matches found</div>
          )}
        </div>

        <div className="relative" ref={bellRef}>
          <button onClick={() => setBellOpen((v) => !v)} className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100">
            <Bell className="h-5 w-5" />
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500" />
          </button>
          {bellOpen && (
            <div className="absolute right-0 top-full mt-1 w-72 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
              <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400 border-b border-slate-100">Notifications</p>
              {notifications.map((n) => (
                <button key={n.id} onClick={() => { onNavigate(n.view); setBellOpen(false); }} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-start gap-2">
                  <span className="mt-1 h-2 w-2 rounded-full bg-rose-500" />
                  <span className="text-sm text-slate-700">{n.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative" ref={newRef}>
          <button onClick={() => setNewMenu((v) => !v)} className="hidden sm:flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition">
            <Plus className="h-4 w-4" /> New <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {newMenu && (
            <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
              {newItems.map((n) => {
                const Icon = n.icon;
                return (
                  <button key={n.label} onClick={() => { onNavigate(n.view); setNewMenu(false); }} className="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-2 text-sm text-slate-700">
                    <Icon className="h-4 w-4 text-slate-500" /> {n.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="relative" ref={profileRef}>
          <button onClick={() => setProfileOpen((v) => !v)} className="flex items-center gap-1.5">
            <span className="h-9 w-9 rounded-full bg-gradient-to-br from-slate-700 to-slate-900 text-white flex items-center justify-center text-sm font-semibold">
              {user.avatarInitials}
            </span>
            <ChevronDown className="hidden sm:block h-4 w-4 text-slate-400" />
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
              <button onClick={onLogout} className="w-full text-left px-3 py-2.5 hover:bg-rose-50 flex items-center gap-2 text-sm text-rose-600 border-t border-slate-100">
                <LogOut className="h-4 w-4" /> Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
