import {
  LayoutDashboard,
  BookOpen,
  FileText,
  Users,
  Truck,
  IndianRupee,
  Package,
  ShoppingCart,
  TrendingUp,
  Receipt,
  BarChart3,
  Settings as SettingsIcon,
  UserCircle,
  LogOut,
} from 'lucide-react';
import { useStore } from '@/store/StoreContext';

export type ViewKey =
  | 'dashboard'
  | 'sales'
  | 'purchases'
  | 'inventory'
  | 'expenses'
  | 'ledger'
  | 'reports'
  | 'pnl'
  | 'settings'
  | 'invoices'
  | 'customers'
  | 'suppliers'
  | 'account';

interface NavItem {
  key: ViewKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const mainNav: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'sales', label: 'Sales', icon: ShoppingCart },
  { key: 'purchases', label: 'Purchases', icon: Receipt },
  { key: 'inventory', label: 'Inventory', icon: Package },
  { key: 'expenses', label: 'Expenses', icon: TrendingUp },
  { key: 'ledger', label: 'Ledger', icon: BookOpen },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'pnl', label: 'Profit & Loss', icon: IndianRupee },
];

const secondaryNav: NavItem[] = [
  { key: 'invoices', label: 'Invoices', icon: FileText },
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'suppliers', label: 'Suppliers', icon: Truck },
  { key: 'settings', label: 'Settings', icon: SettingsIcon },
];

interface SidebarProps {
  active: ViewKey;
  onChange: (view: ViewKey) => void;
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export default function Sidebar({ active, onChange, open, onClose, onLogout }: SidebarProps) {
  const { user } = useStore();

  const NavSection = ({ items }: { items: NavItem[] }) => (
    <div className="space-y-1">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.key;
        return (
          <button
            key={item.key}
            onClick={() => { onChange(item.key); onClose(); }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              isActive ? 'bg-emerald-500/15 text-emerald-300 shadow-inner' : 'text-slate-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Icon className="h-[18px] w-[18px]" />
            {item.label}
            {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400" />}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {open && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={onClose} />}
      <aside
        className={`fixed lg:static top-0 left-0 h-full lg:h-screen w-64 bg-[#0b1437] text-slate-300 z-40 transform transition-transform duration-300 ${
          open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } flex flex-col`}
      >
        <div className="px-6 py-6 flex items-center gap-3 border-b border-white/10">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white shadow-lg">
            <IndianRupee className="h-5 w-5" />
          </div>
          <div>
            <p className="text-white font-semibold leading-tight">KARVEX</p>
            <p className="text-xs text-slate-400">Accounts Suite</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto">
          <p className="px-3 text-[10px] uppercase tracking-wider text-slate-500 mb-2">Main</p>
          <NavSection items={mainNav} />
          <p className="px-3 text-[10px] uppercase tracking-wider text-slate-500 mt-5 mb-2">Manage</p>
          <NavSection items={secondaryNav} />
        </nav>

        <div className="px-3 py-3 border-t border-white/10">
          <button
            onClick={() => { onChange('account'); onClose(); }}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
              active === 'account' ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <span className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 flex items-center justify-center text-white text-xs font-semibold">
              {user.avatarInitials}
            </span>
            <span className="flex-1 text-left min-w-0">
              <span className="block truncate">{user.name}</span>
              <span className="block text-[11px] text-slate-400 truncate">{user.role}</span>
            </span>
            <UserCircle className="h-4 w-4 text-slate-400" />
          </button>
          <button
            onClick={onLogout}
            className="mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-slate-400 hover:bg-rose-500/10 hover:text-rose-300 transition"
          >
            <LogOut className="h-[18px] w-[18px]" /> Log out
          </button>
        </div>
      </aside>
    </>
  );
}
