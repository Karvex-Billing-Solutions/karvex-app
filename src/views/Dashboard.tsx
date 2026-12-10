import { useMemo } from 'react';
import { Wallet, CreditCard, TrendingUp, Receipt, Rocket } from 'lucide-react';
import SummaryCard from '@/components/SummaryCard';
import ProfitLossChart from '@/components/ProfitLossChart';
import TransactionsTable, { useActivity } from '@/components/TransactionsTable';
import StatPill from '@/components/StatPill';
import ExportButtons from '@/components/ExportButtons';
import type { ViewKey } from '@/components/Sidebar';
import { useStore } from '@/store/StoreContext';
import { formatINR, fmtDay as fmtDate, monthStart, todayISO, round2 } from '@/lib/format';
import { computePnL } from '@/lib/pnl';
import { type ExportDoc } from '@/lib/exporter';

export default function Dashboard({ onNavigate }: { onNavigate: (v: ViewKey) => void }) {
  const { vouchers, expenses, partyBalances, bills, lowStock, isEmpty, company, loadSampleData, mode } = useStore();
  const activity = useActivity();

  const stats = useMemo(() => {
    const customers = partyBalances.filter((p) => p.type === 'Customer' && p.balance > 0);
    const suppliers = partyBalances.filter((p) => p.type === 'Supplier' && p.balance > 0);
    const month = computePnL(vouchers, expenses, monthStart(), todayISO());
    const monthSales = round2(vouchers.filter((v) => v.kind === 'Sale' && v.date >= monthStart()).reduce((s, v) => s + v.total, 0));
    const overdue = vouchers.filter((v) => v.kind === 'Sale' && bills[v.id]?.status === 'Overdue');
    return {
      receivable: round2(customers.reduce((s, p) => s + p.balance, 0)), customerCount: customers.length,
      payable: round2(suppliers.reduce((s, p) => s + p.balance, 0)), supplierCount: suppliers.length,
      month, monthSales,
      overdue: overdue.length, overdueAmount: round2(overdue.reduce((s, v) => s + (bills[v.id]?.balance ?? 0), 0)),
    };
  }, [vouchers, expenses, partyBalances, bills]);

  const exportDoc = (): ExportDoc => ({
    title: 'Dashboard',
    subtitle: `As on ${fmtDate(todayISO())}`,
    filename: 'dashboard',
    tables: [
      {
        name: 'Summary',
        columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
        rows: [
          ['To receive from customers', stats.receivable],
          ['To pay suppliers', stats.payable],
          ['Sales this month (incl. GST)', stats.monthSales],
          ['Expenses this month', stats.month.operatingExpenses],
          ['Net profit this month', stats.month.netProfit],
        ],
      },
      {
        name: 'GST This Month',
        columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
        rows: [['GST collected (output)', stats.month.gstOut], ['GST paid (input)', stats.month.gstIn]],
        footer: ['Net GST payable', round2(stats.month.gstOut - stats.month.gstIn)],
      },
      {
        name: 'Recent Activity',
        columns: [{ header: 'Party / Description' }, { header: 'Type' }, { header: 'Details' }, { header: 'Date' }, { header: 'Amount', kind: 'money' }],
        rows: activity.slice(0, 20).map((t) => [t.party, t.category, t.detail, fmtDate(t.date), t.direction === 'out' ? -t.amount : t.amount]),
      },
    ],
  });

  if (isEmpty) {
    return (
      <div className="card p-6 sm:p-8 max-w-2xl mx-auto text-center space-y-4">
        <Rocket className="h-8 w-8 text-brand-700 mx-auto" />
        <h2 className="text-xl font-semibold text-slate-900">Welcome{company.name ? `, ${company.name}` : ''}</h2>
        <p className="text-sm text-slate-600">Set up your books in three steps:</p>
        <ol className="text-sm text-slate-700 text-left max-w-sm mx-auto list-decimal pl-5 space-y-1">
          <li>Add your company name, GSTIN and state in Settings</li>
          <li>Add the items you buy and sell in Inventory</li>
          <li>Record your first purchase or sale</li>
        </ol>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <button className="btn btn-primary" onClick={() => onNavigate('settings')}>Open Settings</button>
          <button className="btn btn-secondary" onClick={() => onNavigate('inventory')}>Add Items</button>
          {mode === 'local' && <button className="btn btn-ghost" onClick={loadSampleData}>Try with sample data</button>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ExportButtons build={exportDoc} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryCard label="To Receive" value={formatINR(stats.receivable)} icon={TrendingUp} tone="emerald"
          caption={`From ${stats.customerCount} customer${stats.customerCount === 1 ? '' : 's'}`} />
        <SummaryCard label="To Pay" value={formatINR(stats.payable)} icon={CreditCard} tone="rose"
          caption={`To ${stats.supplierCount} supplier${stats.supplierCount === 1 ? '' : 's'}`} />
        <SummaryCard label="Sales This Month" value={formatINR(stats.monthSales)} icon={Receipt} tone="sky"
          caption={`${stats.month.salesCount} invoice${stats.month.salesCount === 1 ? '' : 's'}, incl. GST`} />
        <SummaryCard label="Expenses This Month" value={formatINR(stats.month.operatingExpenses)} icon={Wallet} tone="amber"
          caption={`${stats.month.expenseCount} entr${stats.month.expenseCount === 1 ? 'y' : 'ies'}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ProfitLossChart />
        </div>
        <div className="card p-4">
          <h3 className="card-title">GST This Month</h3>
          <p className="text-xs text-slate-500 mb-4">Output vs input tax</p>
          <div className="space-y-3">
            <StatPill label="GST Collected (Output)" value={formatINR(stats.month.gstOut)} tone="emerald" />
            <StatPill label="GST Paid (Input)" value={formatINR(stats.month.gstIn)} tone="rose" />
            <StatPill label="Net GST Payable" value={formatINR(stats.month.gstOut - stats.month.gstIn)} tone="neutral" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button onClick={() => onNavigate('sales')} className="text-left p-3 rounded-md bg-slate-50 border border-slate-200 hover:border-slate-400">
              <p className="stat-label">Overdue invoices</p>
              <p className={`text-lg font-semibold ${stats.overdue ? 'text-red-700' : 'text-slate-900'}`}>{stats.overdue}</p>
              <p className="stat-caption">{formatINR(stats.overdueAmount)}</p>
            </button>
            <button onClick={() => onNavigate('inventory')} className="text-left p-3 rounded-md bg-slate-50 border border-slate-200 hover:border-slate-400">
              <p className="stat-label">Low stock items</p>
              <p className={`text-lg font-semibold ${lowStock.length ? 'text-amber-700' : 'text-slate-900'}`}>{lowStock.length}</p>
              <p className="stat-caption">At or below reorder level</p>
            </button>
          </div>
        </div>
      </div>

      <TransactionsTable limit={8} onNavigate={onNavigate} />
    </div>
  );
}
