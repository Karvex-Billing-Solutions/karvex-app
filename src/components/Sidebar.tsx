import { useState } from 'react';
import { APP_NAME, IS_SHOP } from '@/lib/config';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  BookOpen,
  IndianRupee,
  Users,
  Truck,
  Package,
  ShoppingCart,
  TrendingUp,
  Receipt,
  BarChart3,
  Settings as SettingsIcon,
  UserCircle,
  LogOut,
  BadgeCheck,
} from 'lucide-react';
import { useBusiness } from '@/store/session';

export type ViewKey =
  | 'dashboard'
  | 'sales'
  | 'purchases'
  | 'paymentIn'
  | 'paymentOut'
  | 'inventory'
  | 'expenses'
  | 'ledger'
  | 'reports'
  | 'pnl'
  | 'settings'
  | 'customers'
  | 'suppliers'
  | 'account'
  | 'subscription';

type IconType = React.ComponentType<{ className?: string }>;

interface NavItem {
  key: ViewKey;
  label: string;
  icon: IconType;
  children?: { key: ViewKey; label: string; icon: IconType }[];
}

const mainNav: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  {
    key: 'sales', label: 'Sales', icon: ShoppingCart,
    children: [{ key: 'paymentIn', label: 'Payment In', icon: ArrowDownLeft }],
  },
  {
    key: 'purchases', label: 'Purchases', icon: Receipt,
    children: [{ key: 'paymentOut', label: 'Payment Out', icon: ArrowUpRight }],
  },
  { key: 'inventory', label: 'Inventory', icon: Package },
  { key: 'expenses', label: 'Expenses', icon: TrendingUp },
  { key: 'ledger', label: 'Ledger', icon: BookOpen },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
  { key: 'pnl', label: 'Profit & Loss', icon: IndianRupee },
];

// KARVEX Shop: only what a small shop uses.
const shopNav: NavItem[] = [
  { key: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { key: 'sales', label: 'Billing', icon: ShoppingCart },
  { key: 'inventory', label: 'Items', icon: Package },
  { key: 'expenses', label: 'Expenses', icon: TrendingUp },
  { key: 'pnl', label: 'Reports', icon: BarChart3 },
];

const secondaryNav: NavItem[] = [
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'suppliers', label: 'Suppliers', icon: Truck },
  { key: 'settings', label: 'Settings', icon: SettingsIcon },
  { key: 'subscription', label: 'Subscription', icon: BadgeCheck },
];

interface SidebarProps {
  active: ViewKey;
  onChange: (view: ViewKey) => void;
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}

// Labels show on mobile (drawer) and desktop; they collapse to icons only on tablet widths (md → lg).
const labelCls = 'md:hidden lg:inline truncate';

const rowBase =
  'w-full flex items-center gap-3 px-3 h-9 rounded-md text-sm font-medium transition-colors md:justify-center lg:justify-start';
const rowActive = 'bg-white text-brand-800 shadow-[inset_3px_0_0_0_#1f4e8c]';
const rowIdle = 'text-white hover:bg-white/15';

export default function Sidebar({ active, onChange, open, onClose, onLogout }: SidebarProps) {
  const { displayName, initials, role } = useBusiness();
  const roleLabel = role[0].toUpperCase() + role.slice(1);
  // Which dropdown groups the user has toggled; the group holding the active page is always open.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const go = (key: ViewKey) => { onChange(key); onClose(); };

  const navSection = (items: NavItem[]) => (
    <div className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        if (item.children) {
          const groupActive = active === item.key || item.children.some((c) => c.key === active);
          const expanded = toggled[item.key] ?? groupActive;
          return (
            <div key={item.key}>
              <div className="flex items-center">
                <button
                  onClick={() => { onChange(item.key); setToggled((t) => ({ ...t, [item.key]: true })); onClose(); }}
                  title={item.label}
                  aria-current={active === item.key ? 'page' : undefined}
                  className={`${rowBase} ${active === item.key ? rowActive : groupActive ? 'text-white font-semibold hover:bg-white/15' : rowIdle}`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className={labelCls}>{item.label}</span>
                </button>
                <button
                  onClick={() => setToggled((t) => ({ ...t, [item.key]: !expanded }))}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? 'Collapse' : 'Expand'} ${item.label}`}
                  className="md:hidden lg:flex icon-btn !text-white hover:!bg-white/15 -ml-9 mr-0.5 shrink-0 relative"
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {expanded && (
                <div className="mt-0.5 space-y-0.5 lg:ml-[19px] lg:pl-3 lg:border-l lg:border-white/20">
                  {item.children.map((c) => {
                    const CIcon = c.icon;
                    return (
                      <button
                        key={c.key}
                        onClick={() => go(c.key)}
                        title={c.label}
                        aria-current={active === c.key ? 'page' : undefined}
                        className={`${rowBase} !pl-3 ${active === c.key ? rowActive : rowIdle} font-normal`}
                      >
                        <CIcon className="h-[18px] w-[18px] shrink-0 hidden md:block lg:hidden" />
                        <span className={labelCls}>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }
        const isActive = active === item.key;
        return (
          <button
            key={item.key}
            onClick={() => go(item.key)}
            title={item.label}
            aria-current={isActive ? 'page' : undefined}
            className={`${rowBase} ${isActive ? rowActive : rowIdle}`}
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            <span className={labelCls}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );

  const sectionLabel = 'px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5 md:hidden lg:block';
  const sectionRule = 'hidden md:block lg:hidden border-t border-white/15 my-2';

  return (
    <>
      {open && <div className="fixed inset-0 bg-slate-900/40 z-30 md:hidden" onClick={onClose} />}
      <aside
        aria-label="Primary"
        className={`fixed md:sticky top-0 left-0 h-full md:h-screen w-60 md:w-16 lg:w-60 shrink-0 bg-[#465465] border-r border-black/20 text-white z-40 transform transition-transform duration-200 ${
          open ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } flex flex-col`}
      >
        <div className="px-4 md:px-0 lg:px-4 h-14 flex items-center gap-2.5 md:justify-center lg:justify-start border-b border-white/15">
          <img src="/logo-light.png" alt={APP_NAME} className="h-10 w-10 shrink-0 object-contain" />
          <div className="md:hidden lg:block">
            <p className="text-white font-semibold text-sm leading-tight">{APP_NAME}</p>
          </div>
        </div>

        <nav className="flex-1 px-2 py-3 overflow-y-auto">
          <p className={sectionLabel}>Main</p>
          {navSection(IS_SHOP ? shopNav : mainNav)}
          <p className={`${sectionLabel} mt-5`}>Manage</p>
          <div className={sectionRule} />
          {navSection(IS_SHOP ? secondaryNav.filter((n) => n.key === 'settings' || n.key === 'subscription') : secondaryNav)}
        </nav>

        <div className="px-2 py-2 border-t border-white/15">
          <button
            onClick={() => go('account')}
            title={displayName}
            aria-label={displayName}
            aria-current={active === 'account' ? 'page' : undefined}
            className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-sm transition-colors md:justify-center lg:justify-start ${
              active === 'account' ? rowActive : 'text-white hover:bg-white/15'
            }`}
          >
            <span className="h-8 w-8 shrink-0 rounded-full bg-brand-700 flex items-center justify-center text-white text-xs font-semibold">
              {initials}
            </span>
            <span className="flex-1 text-left min-w-0 md:hidden lg:block">
              <span className={`block truncate font-medium ${active === 'account' ? 'text-brand-800' : 'text-white'}`}>{displayName}</span>
              <span className={`block text-xs truncate ${active === 'account' ? 'text-slate-500' : 'text-slate-200'}`}>{roleLabel}</span>
            </span>
            <UserCircle className={`h-4 w-4 md:hidden lg:block ${active === 'account' ? 'text-brand-800' : 'text-slate-200'}`} />
          </button>
          <button
            onClick={onLogout}
            title="Log out"
            className="mt-0.5 w-full flex items-center gap-3 px-3 h-9 rounded-md text-sm text-white hover:bg-red-50 hover:text-red-700 transition-colors md:justify-center lg:justify-start"
          >
            <LogOut className="h-[18px] w-[18px] shrink-0" />
            <span className={labelCls}>Log out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
