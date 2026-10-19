import { useState } from 'react';
import Sidebar, { type ViewKey } from '@/components/Sidebar';
import Topbar from '@/components/Topbar';
import { StoreProvider } from '@/store/StoreContext';
import { ToastProvider } from '@/components/Toast';
import { ConfirmProvider, useConfirm } from '@/components/ConfirmProvider';
import { useToast } from '@/components/Toast';
import Dashboard from '@/views/Dashboard';
import Ledger from '@/views/Ledger';
import Invoices from '@/views/Invoices';
import PartyList from '@/views/PartyList';
import Inventory from '@/views/Inventory';
import VoucherForm from '@/views/VoucherForm';
import Expenses from '@/views/Expenses';
import ProfitLoss from '@/views/ProfitLoss';
import Reports from '@/views/Reports';
import Settings from '@/views/Settings';
import UserAccount from '@/views/UserAccount';
import Login from '@/views/Login';

const viewMeta: Record<ViewKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard', subtitle: 'Overview of receivables, payables and cash flow' },
  sales: { title: 'Sales', subtitle: 'Record sales invoices with GST, discounts and totals' },
  purchases: { title: 'Purchases', subtitle: 'Record purchase orders with GST and stock updates' },
  inventory: { title: 'Inventory', subtitle: 'Manage items, stock levels and low-stock alerts' },
  expenses: { title: 'Expenses', subtitle: 'Track and categorize operating expenses' },
  ledger: { title: 'Ledger', subtitle: 'Customer & supplier debit/credit with running balances' },
  reports: { title: 'Reports', subtitle: 'Sales, purchases, GST, stock and P&L reports' },
  pnl: { title: 'Profit & Loss', subtitle: 'Revenue, COGS, expenses and net profit by date range' },
  settings: { title: 'Settings', subtitle: 'Company info, preferences and data management' },
  invoices: { title: 'Invoices', subtitle: 'Sales invoices and collection status' },
  customers: { title: 'Customers', subtitle: 'Manage buyer accounts and balances' },
  suppliers: { title: 'Suppliers', subtitle: 'Manage vendor accounts and balances' },
  account: { title: 'My Account', subtitle: 'Profile, security and preferences' },
};

function Shell() {
  const [view, setView] = useState<ViewKey>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [authed, setAuthed] = useState(() => localStorage.getItem('bkh_authed') !== 'false');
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
      localStorage.setItem('bkh_authed', 'false');
      setAuthed(false);
      notify('You have been logged out', 'info');
    }
  };

  const login = () => {
    localStorage.setItem('bkh_authed', 'true');
    setAuthed(true);
    setView('dashboard');
  };

  if (!authed) return <Login onLogin={login} />;

  return (
    <div className="flex min-h-screen bg-slate-100 font-sans antialiased text-slate-800">
      <Sidebar active={view} onChange={setView} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onLogout={logout} />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar title={meta.title} subtitle={meta.subtitle} onMenu={() => setSidebarOpen(true)} onNavigate={setView} onLogout={logout} />
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          {view === 'dashboard' && <Dashboard onNavigate={setView} />}
          {view === 'sales' && <VoucherForm kind="Sale" />}
          {view === 'purchases' && <VoucherForm kind="Purchase" />}
          {view === 'inventory' && <Inventory />}
          {view === 'expenses' && <Expenses />}
          {view === 'ledger' && <Ledger />}
          {view === 'reports' && <Reports />}
          {view === 'pnl' && <ProfitLoss />}
          {view === 'settings' && <Settings />}
          {view === 'invoices' && <Invoices onNavigate={setView} />}
          {view === 'customers' && <PartyList kind="Customer" />}
          {view === 'suppliers' && <PartyList kind="Supplier" />}
          {view === 'account' && <UserAccount onLogout={logout} />}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <ConfirmProvider>
          <Shell />
        </ConfirmProvider>
      </ToastProvider>
    </StoreProvider>
  );
}
