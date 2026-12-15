import { Wallet, CreditCard, TrendingUp, Receipt, Rocket } from 'lucide-react';
import { IS_SHOP } from '@/lib/config';
import SummaryCard from '@/components/SummaryCard';
import ProfitLossChart from '@/components/ProfitLossChart';
import TransactionsTable from '@/components/TransactionsTable';
import StatPill from '@/components/StatPill';
import ExportButtons from '@/components/ExportButtons';
import { LoadError, Loading } from '@/components/QueryState';
import type { ViewKey } from '@/components/Sidebar';
import { useBusiness } from '@/store/session';
import { useDashboard } from '@/lib/queries';
import { recentActivity } from '@/lib/api';
import { formatINR, fmtDay as fmtDate, todayISO, round2 } from '@/lib/format';
import { type ExportDoc } from '@/lib/exporter';

export default function Dashboard({ onNavigate }: { onNavigate: (v: ViewKey) => void }) {
  const { company, businessId } = useBusiness();
  const q = useDashboard();

  if (q.isPending) return <div className="card"><Loading /></div>;
  if (q.isError) return <LoadError error={q.error} onRetry={() => q.refetch()} />;
  const stats = q.data;

  const exportDoc = async (): Promise<ExportDoc> => {
    const activity = await recentActivity(businessId, 20);
    return {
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
            ['Sales this month (incl. GST)', stats.month.salesTotal],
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
          rows: activity.map((t) => [t.party, t.category, t.detail, fmtDate(t.date), t.direction === 'out' ? -t.amount : t.amount]),
        },
      ],
    };
  };

  if (stats.isEmpty) {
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
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ExportButtons build={exportDoc} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryCard label="To Receive" value={formatINR(stats.receivable)} icon={TrendingUp} tone="emerald"
          caption={`From ${stats.customersOwing} customer${stats.customersOwing === 1 ? '' : 's'}`} />
        {!IS_SHOP && <SummaryCard label="To Pay" value={formatINR(stats.payable)} icon={CreditCard} tone="rose"
          caption={`To ${stats.suppliersOwed} supplier${stats.suppliersOwed === 1 ? '' : 's'}`} />}
        <SummaryCard label="Sales This Month" value={formatINR(stats.month.salesTotal)} icon={Receipt} tone="sky"
          caption={IS_SHOP ? `${stats.month.salesCount} bill${stats.month.salesCount === 1 ? '' : 's'}` : `${stats.month.salesCount} invoice${stats.month.salesCount === 1 ? '' : 's'}, incl. GST`} />
        <SummaryCard label="Expenses This Month" value={formatINR(stats.month.operatingExpenses)} icon={Wallet} tone="amber"
          caption={`${stats.month.expenseCount} entr${stats.month.expenseCount === 1 ? 'y' : 'ies'}`} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <ProfitLossChart />
        </div>
        <div className="card p-4">
          {!IS_SHOP && (<>
          <h3 className="card-title">GST This Month</h3>
          <p className="text-xs text-slate-500 mb-4">Output vs input tax</p>
          <div className="space-y-3">
            <StatPill label="GST Collected (Output)" value={formatINR(stats.month.gstOut)} tone="emerald" />
            <StatPill label="GST Paid (Input)" value={formatINR(stats.month.gstIn)} tone="rose" />
            <StatPill label="Net GST Payable" value={formatINR(round2(stats.month.gstOut - stats.month.gstIn))} tone="neutral" />
          </div>
          </>)}
          {IS_SHOP && <h3 className="card-title">Needs attention</h3>}
          <div className="mt-4 grid grid-cols-2 gap-3">
            {!IS_SHOP && <button onClick={() => onNavigate('sales')} className="text-left p-3 rounded-md bg-slate-50 border border-slate-200 hover:border-slate-400">
              <p className="stat-label">Overdue invoices</p>
              <p className={`text-lg font-semibold ${stats.overdue ? 'text-red-700' : 'text-slate-900'}`}>{stats.overdue}</p>
              <p className="stat-caption">{formatINR(stats.overdueAmount)}</p>
            </button>}
            <button onClick={() => onNavigate('inventory')} className="text-left p-3 rounded-md bg-slate-50 border border-slate-200 hover:border-slate-400">
              <p className="stat-label">Low stock items</p>
              <p className={`text-lg font-semibold ${stats.lowStock ? 'text-amber-700' : 'text-slate-900'}`}>{stats.lowStock}</p>
              <p className="stat-caption">At or below reorder level</p>
            </button>
          </div>
        </div>
      </div>

      <TransactionsTable limit={8} onNavigate={onNavigate} />
    </div>
  );
}
