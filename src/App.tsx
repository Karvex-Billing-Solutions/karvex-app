import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, useLocation, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import Sidebar, { type ViewKey } from '@/components/Sidebar';
import Topbar from '@/components/Topbar';
import { StoreProvider } from '@/store/StoreContext';
import { ToastProvider } from '@/components/Toast';
import { ConfirmProvider, useConfirm } from '@/components/ConfirmProvider';
import { useToast } from '@/components/Toast';
import Dashboard from '@/views/Dashboard';
import Ledger from '@/views/Ledger';
import PartyList from '@/views/PartyList';
import Inventory from '@/views/Inventory';
import VoucherForm from '@/views/VoucherForm';
import Payments from '@/views/Payments';
import Expenses from '@/views/Expenses';
import ProfitLoss from '@/views/ProfitLoss';
import Reports from '@/views/Reports';
import Settings from '@/views/Settings';
import UserAccount from '@/views/UserAccount';
import Login from '@/views/Login';
import { AuthScreen, CreateBusinessScreen, ResetPasswordScreen } from '@/views/Auth';
import { SUPPORT_EMAIL } from '@/lib/config';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { listMemberships, type Membership } from '@/lib/remote';

const viewMeta: Record<ViewKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard', subtitle: 'What you are owed, what you owe, and this month at a glance' },
  sales: { title: 'Sales', subtitle: 'Create GST invoices, print them and track collections' },
  purchases: { title: 'Purchases', subtitle: 'Record supplier bills; stock goes up automatically' },
  paymentIn: { title: 'Payment In', subtitle: 'Money received from customers' },
  paymentOut: { title: 'Payment Out', subtitle: 'Money paid to suppliers' },
  inventory: { title: 'Inventory', subtitle: 'Manage items, stock levels and low-stock alerts' },
  expenses: { title: 'Expenses', subtitle: 'Track and categorize operating expenses' },
  ledger: { title: 'Ledger', subtitle: 'Party statements and outstanding balances' },
  reports: { title: 'Reports', subtitle: 'Sales, purchases, GST, stock and P&L reports' },
  pnl: { title: 'Profit & Loss', subtitle: 'Sales, cost of goods sold, expenses and net profit' },
  settings: { title: 'Settings', subtitle: 'Company info, preferences and data management' },
  customers: { title: 'Customers', subtitle: 'Manage buyer accounts and balances' },
  suppliers: { title: 'Suppliers', subtitle: 'Manage vendor accounts and balances' },
  account: { title: 'My Account', subtitle: 'Your profile and sign-in' },
};

const viewPath: Record<ViewKey, string> = {
  dashboard: '/',
  sales: '/sales',
  purchases: '/purchases',
  paymentIn: '/payment-in',
  paymentOut: '/payment-out',
  inventory: '/inventory',
  expenses: '/expenses',
  ledger: '/ledger',
  reports: '/reports',
  pnl: '/profit-loss',
  settings: '/settings',
  customers: '/customers',
  suppliers: '/suppliers',
  account: '/account',
};

const pathToView = Object.fromEntries(
  Object.entries(viewPath).map(([k, p]) => [p, k as ViewKey]),
) as Record<string, ViewKey>;

function Shell({ onSignOut }: { onSignOut: () => void | Promise<void> }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const view: ViewKey = pathToView[pathname.replace(/(.)\/$/, '$1')] ?? 'dashboard';
  const setView = (v: ViewKey) => navigate(viewPath[v]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { confirm } = useConfirm();
  const { notify } = useToast();
  const meta = viewMeta[view];

  const logout = async () => {
    const ok = await confirm({
      title: 'Log out?',
      message: 'You will return to the sign-in screen.',
      confirmLabel: 'Log out',
      tone: 'neutral',
    });
    if (ok) {
      await onSignOut();
      notify('You have been logged out', 'info');
    }
  };

  return (
    <div className="flex min-h-screen font-sans antialiased text-slate-800">
      <Sidebar active={view} onChange={setView} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onLogout={logout} />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar title={meta.title} subtitle={meta.subtitle} onMenu={() => setSidebarOpen(true)} onNavigate={setView} onLogout={logout} />
        <main className="flex-1 p-4 sm:p-6 w-full max-w-[1440px] mx-auto">
          {view === 'dashboard' && <Dashboard onNavigate={setView} />}
          {view === 'sales' && <VoucherForm kind="Sale" />}
          {view === 'paymentIn' && <Payments kind="In" />}
          {view === 'purchases' && <VoucherForm kind="Purchase" />}
          {view === 'paymentOut' && <Payments kind="Out" />}
          {view === 'inventory' && <Inventory />}
          {view === 'expenses' && <Expenses />}
          {view === 'ledger' && <Ledger />}
          {view === 'reports' && <Reports />}
          {view === 'pnl' && <ProfitLoss />}
          {view === 'settings' && <Settings />}
          {view === 'customers' && <PartyList kind="Customer" />}
          {view === 'suppliers' && <PartyList kind="Supplier" />}
          {view === 'account' && <UserAccount onLogout={logout} />}
        </main>
        <footer className="no-print px-4 sm:px-6 py-3 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap justify-between gap-2">
          <span>© {new Date().getFullYear()} KARVEX</span>
          <span>Need help? <a className="text-brand-700 hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></span>
        </footer>
      </div>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="card p-6 max-w-sm w-full text-center space-y-3">{children}</div>
    </div>
  );
}

/** Without Supabase settings: demo sign-in, records kept in this browser. */
function LocalRoot() {
  const [authed, setAuthed] = useState(() => localStorage.getItem('bkh_authed') !== 'false');
  const setAuth = (v: boolean) => { localStorage.setItem('bkh_authed', String(v)); setAuthed(v); };
  return (
    <StoreProvider>
      {authed ? <Shell onSignOut={() => setAuth(false)} /> : <Login onLogin={() => setAuth(true)} />}
    </StoreProvider>
  );
}

const BUSINESS_KEY = 'karvex_business';

/** With Supabase: real accounts, and each business's records stored online. */
function CloudRoot() {
  const navigate = useNavigate();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovery, setRecovery] = useState(() => window.location.pathname === '/reset-password');
  const [memberships, setMemberships] = useState<Membership[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    supabase!.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase!.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    setMemberships(null);
    setError('');
    if (!userId) return;
    listMemberships(userId)
      .then(setMemberships)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your account'));
  }, [userId, attempt]);

  const signOut = async () => { await supabase!.auth.signOut(); };

  if (session === undefined) return <Centered><p className="text-sm text-slate-600">Loading…</p></Centered>;
  if (recovery && session) {
    return <ResetPasswordScreen onDone={() => { setRecovery(false); navigate('/', { replace: true }); }} />;
  }
  if (!session) return <AuthScreen />;
  if (error) {
    return (
      <Centered>
        <p className="text-sm font-semibold text-slate-900">Could not load your account</p>
        <p className="text-sm text-slate-600">{error}</p>
        <div className="flex justify-center gap-2">
          <button className="btn btn-primary" onClick={() => setAttempt((a) => a + 1)}>Try again</button>
          <button className="btn btn-secondary" onClick={signOut}>Sign out</button>
        </div>
      </Centered>
    );
  }
  if (!memberships) return <Centered><p className="text-sm text-slate-600">Loading your business…</p></Centered>;
  if (memberships.length === 0) {
    return (
      <CreateBusinessScreen
        onCreated={(id) => { localStorage.setItem(BUSINESS_KEY, id); setAttempt((a) => a + 1); }}
        onSignOut={signOut}
      />
    );
  }

  const saved = localStorage.getItem(BUSINESS_KEY);
  const current = memberships.find((m) => m.businessId === saved) ?? memberships[0];
  const meta = session.user.user_metadata as { name?: string } | undefined;
  const email = session.user.email ?? '';
  return (
    <StoreProvider
      key={current.businessId}
      businessId={current.businessId}
      account={{ email, name: meta?.name || email.split('@')[0], role: current.role[0].toUpperCase() + current.role.slice(1) }}
    >
      <Shell onSignOut={signOut} />
    </StoreProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          {supabaseConfigured ? <CloudRoot /> : <LocalRoot />}
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
