import { useMemo, useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';
import Field, { inputClass } from '@/components/Field';

export default function ProfitLoss() {
  const { vouchers, expenses, items } = useStore();
  const [from, setFrom] = useState('2026-10-01');
  const [to, setTo] = useState('2026-10-31');

  const data = useMemo(() => {
    const inRange = (d: string) => d >= from && d <= to;
    const sales = vouchers.filter((v) => v.kind === 'Sale' && inRange(v.date));
    const purchases = vouchers.filter((v) => v.kind === 'Purchase' && inRange(v.date));
    const exp = expenses.filter((e) => inRange(e.date));

    const revenue = sales.reduce((s, v) => s + (v.subtotal - v.discount), 0);
    const cogs = purchases.reduce((s, v) => s + (v.subtotal - v.discount), 0);
    const operatingExpenses = exp.reduce((s, e) => s + e.amount, 0);
    const grossProfit = revenue - cogs;
    const netProfit = grossProfit - operatingExpenses;
    const gstOut = sales.reduce((s, v) => s + v.gst, 0);
    const gstIn = purchases.reduce((s, v) => s + v.gst, 0);

    return {
      revenue,
      cogs,
      grossProfit,
      operatingExpenses,
      netProfit,
      gstOut,
      gstIn,
      salesCount: sales.length,
      purchaseCount: purchases.length,
      expenseCount: exp.length,
    };
  }, [vouchers, expenses, items, from, to]);

  const Row = ({ label, value, tone }: { label: string; value: number; tone?: 'pos' | 'neg' | 'muted' }) => (
    <div className="flex items-center justify-between py-3 border-b border-slate-100 last:border-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className={`text-sm font-semibold ${tone === 'pos' ? 'text-emerald-600' : tone === 'neg' ? 'text-rose-600' : 'text-slate-800'}`}>
        {formatINR(value)}
      </span>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Profit & Loss Statement</h3>
            <p className="text-xs text-slate-500">Filter by date range to compute revenue, COGS and net profit</p>
          </div>
          <div className="flex items-end gap-2">
            <Field label="From"><input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To"><input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <p className="text-sm text-slate-500">Revenue (Net of Discount)</p>
          <p className="text-2xl font-semibold text-emerald-600 mt-1">{formatINR(data.revenue)}</p>
          <p className="text-xs text-slate-400 mt-1">{data.salesCount} sales in range</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <p className="text-sm text-slate-500">Cost of Goods Sold</p>
          <p className="text-2xl font-semibold text-rose-600 mt-1">{formatINR(data.cogs)}</p>
          <p className="text-xs text-slate-400 mt-1">{data.purchaseCount} purchases in range</p>
        </div>
        <div className="bg-gradient-to-br from-slate-800 to-slate-900 rounded-2xl p-5 text-white">
          <p className="text-sm opacity-80">Net Profit</p>
          <p className={`text-2xl font-semibold mt-1 ${data.netProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{formatINR(data.netProfit)}</p>
          <p className="text-xs opacity-70 mt-1">After {data.expenseCount} operating expenses</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h3 className="text-base font-semibold text-slate-900 mb-2">Statement Detail</h3>
        <Row label="Revenue (Sales net of discount)" value={data.revenue} tone="pos" />
        <Row label="Less: Cost of Goods Sold (Purchases)" value={-data.cogs} tone="neg" />
        <div className="flex items-center justify-between py-3 bg-emerald-50 -mx-5 px-5 my-1">
          <span className="text-sm font-semibold text-slate-700">Gross Profit</span>
          <span className={`text-sm font-semibold ${data.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.grossProfit)}</span>
        </div>
        <Row label="Less: Operating Expenses" value={-data.operatingExpenses} tone="neg" />
        <div className="flex items-center justify-between py-3 bg-slate-100 -mx-5 px-5 mt-1 rounded-b-2xl">
          <span className="text-sm font-semibold text-slate-800">Net Profit</span>
          <span className={`text-base font-semibold ${data.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.netProfit)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h4 className="text-sm font-semibold text-slate-900 mb-2">GST Summary (range)</h4>
          <Row label="Output GST (collected on sales)" value={data.gstOut} tone="pos" />
          <Row label="Input GST (paid on purchases)" value={data.gstIn} tone="neg" />
          <div className="flex items-center justify-between py-3 bg-amber-50 -mx-5 px-5 mt-1 rounded-b-2xl">
            <span className="text-sm font-semibold text-slate-700">Net GST Payable</span>
            <span className="text-sm font-semibold text-amber-700">{formatINR(data.gstOut - data.gstIn)}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h4 className="text-sm font-semibold text-slate-900 mb-2">Margins</h4>
          <Row label="Gross Margin %" value={data.revenue ? (data.grossProfit / data.revenue) * 100 : 0} tone="muted" />
          <Row label="Net Margin %" value={data.revenue ? (data.netProfit / data.revenue) * 100 : 0} tone="muted" />
          <p className="text-xs text-slate-400 mt-3">Margins are computed against net revenue in the selected period.</p>
        </div>
      </div>
    </div>
  );
}
