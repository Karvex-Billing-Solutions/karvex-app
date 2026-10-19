import { Wallet, CreditCard, TrendingUp, Receipt } from 'lucide-react';
import SummaryCard from '@/components/SummaryCard';
import FlowChart from '@/components/FlowChart';
import TransactionsTable from '@/components/TransactionsTable';
import StatPill from '@/components/StatPill';
import { summary, formatINR } from '@/data/mockData';

export default function Dashboard() {
  const growth = Math.round(
    ((summary.thisMonthRevenue - summary.lastMonthRevenue) / summary.lastMonthRevenue) * 100,
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryCard
          label="Total Receivable"
          value={formatINR(summary.totalReceivable)}
          icon={TrendingUp}
          tone="emerald"
          delta={6.2}
          caption="From 14 customers"
        />
        <SummaryCard
          label="Total Payable"
          value={formatINR(summary.totalPayable)}
          icon={CreditCard}
          tone="rose"
          delta={-3.4}
          caption="To 6 suppliers"
        />
        <SummaryCard
          label="Cash in Hand"
          value={formatINR(summary.cashInHand)}
          icon={Wallet}
          tone="amber"
          caption="Across 2 petty accounts"
        />
        <SummaryCard
          label="Bank Balance"
          value={formatINR(summary.bankBalance)}
          icon={Receipt}
          tone="sky"
          delta={8.1}
          caption="HDFC · ICICI"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <FlowChart />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="text-base font-semibold text-slate-900">GST Summary</h3>
          <p className="text-xs text-slate-500 mb-4">Output vs Input tax</p>
          <div className="space-y-3">
            <StatPill label="GST Collected (Output)" value={formatINR(summary.gstCollected)} tone="emerald" />
            <StatPill label="GST Paid (Input)" value={formatINR(summary.gstPaid)} tone="rose" />
            <StatPill label="Net GST Payable" value={formatINR(summary.netGst)} tone="neutral" />
          </div>
          <div className="mt-5 p-4 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
            <p className="text-xs opacity-80">Month Revenue</p>
            <p className="text-2xl font-semibold mt-1">{formatINR(summary.thisMonthRevenue)}</p>
            <p className="text-xs opacity-90 mt-1">Up {growth}% vs last month</p>
          </div>
        </div>
      </div>

      <TransactionsTable limit={6} />
    </div>
  );
}
