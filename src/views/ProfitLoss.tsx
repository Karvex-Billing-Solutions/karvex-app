import { useMemo, useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR, monthStart, todayISO } from '@/lib/format';
import Field, { inputClass } from '@/components/Field';
import { computePnL } from '@/lib/pnl';
import ExportButtons from '@/components/ExportButtons';
import { fmtDate, type ExportDoc } from '@/lib/exporter';

export default function ProfitLoss() {
  const { vouchers, expenses } = useStore();
  const [from, setFrom] = useState(() => monthStart());
  const [to, setTo] = useState(todayISO);

  const data = useMemo(() => computePnL(vouchers, expenses, from, to), [vouchers, expenses, from, to]);

  const exportDoc = (): ExportDoc => {
    const pct = (n: number) => `${(data.revenue ? (n / data.revenue) * 100 : 0).toFixed(1)}%`;
    return {
      title: 'Profit & Loss Statement',
      subtitle: `${fmtDate(from)} – ${fmtDate(to)}`,
      filename: `profit-and-loss-${from}-to-${to}`,
      tables: [
        {
          name: 'Statement',
          columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
          rows: [
            ['Revenue (Sales net of discount)', data.revenue],
            ['Less: Cost of goods sold (purchase price of items sold)', -data.cogs],
            ['Gross Profit', data.grossProfit],
            ['Less: Operating Expenses', -data.operatingExpenses],
          ],
          footer: ['Net Profit', data.netProfit],
        },
        {
          name: 'GST Summary',
          columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
          rows: [['Output GST (collected on sales)', data.gstOut], ['Input GST (paid on purchases)', data.gstIn]],
          footer: ['Net GST Payable', data.gstOut - data.gstIn],
        },
        {
          name: 'Margins',
          columns: [{ header: 'Particulars' }, { header: 'Percentage', kind: 'num' }],
          rows: [['Gross Margin %', pct(data.grossProfit)], ['Net Margin %', pct(data.netProfit)]],
        },
      ],
    };
  };

  const Row = ({ label, value, tone, percent }: { label: string; value: number; tone?: 'pos' | 'neg' | 'muted'; percent?: boolean }) => (
    <div className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className={`text-sm font-semibold ${tone === 'pos' ? 'text-emerald-700' : tone === 'neg' ? 'text-rose-700' : 'text-slate-800'}`}>
        {percent ? `${value.toFixed(1)}%` : formatINR(value)}
      </span>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
          <div>
            <h3 className="card-title">Profit & Loss Statement</h3>
            <p className="text-xs text-slate-500">Filter by date range to compute revenue, COGS and net profit</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="From"><input type="date" className={inputClass} value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To"><input type="date" className={inputClass} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
            <ExportButtons build={exportDoc} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card p-4">
          <p className="stat-label">Revenue (Net of Discount)</p>
          <p className="stat-value text-emerald-700">{formatINR(data.revenue)}</p>
          <p className="text-xs text-slate-500 mt-1">{data.salesCount} sales in range</p>
        </div>
        <div className="card p-4">
          <p className="stat-label">Cost of Goods Sold</p>
          <p className="stat-value text-rose-700">{formatINR(data.cogs)}</p>
          <p className="text-xs text-slate-500 mt-1">Purchases in range: {formatINR(data.purchases)}</p>
        </div>
        <div className="stat border-slate-400">
          <p className="stat-label">Net Profit</p>
          <p className={`text-3xl font-bold mt-1 leading-tight ${data.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.netProfit)}</p>
          <p className="stat-caption">After {data.expenseCount} operating expenses</p>
        </div>
      </div>

      <div className="card p-4 pb-0">
        <h3 className="card-title mb-2">Statement Detail</h3>
        <Row label="Revenue (Sales net of discount)" value={data.revenue} tone="pos" />
        <Row label="Less: Cost of goods sold (purchase price of items sold)" value={-data.cogs} tone="neg" />
        <div className="flex items-center justify-between py-2 bg-slate-50 -mx-4 px-4 my-1 border-y border-slate-200">
          <span className="text-sm font-semibold text-slate-700">Gross Profit</span>
          <span className={`text-sm font-semibold ${data.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.grossProfit)}</span>
        </div>
        <Row label="Less: Operating Expenses" value={-data.operatingExpenses} tone="neg" />
        <div className="flex items-center justify-between py-2.5 bg-slate-100 -mx-4 px-4 mt-1 border-t-2 border-slate-300 rounded-b-lg">
          <span className="text-sm font-semibold text-slate-800">Net Profit</span>
          <span className={`text-base font-semibold ${data.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.netProfit)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="card p-4 pb-0">
          <h4 className="text-sm font-semibold text-slate-900 mb-2">GST Summary (range)</h4>
          <Row label="Output GST (collected on sales)" value={data.gstOut} tone="pos" />
          <Row label="Input GST (paid on purchases)" value={data.gstIn} tone="neg" />
          <div className="flex items-center justify-between py-2.5 bg-slate-100 -mx-4 px-4 mt-1 border-t-2 border-slate-300 rounded-b-lg">
            <span className="text-sm font-semibold text-slate-700">Net GST Payable</span>
            <span className="text-sm font-semibold text-amber-700">{formatINR(data.gstOut - data.gstIn)}</span>
          </div>
        </div>
        <div className="card p-4">
          <h4 className="text-sm font-semibold text-slate-900 mb-2">Margins</h4>
          <Row label="Gross Margin" value={data.revenue ? (data.grossProfit / data.revenue) * 100 : 0} tone="muted" percent />
          <Row label="Net Margin" value={data.revenue ? (data.netProfit / data.revenue) * 100 : 0} tone="muted" percent />
          <p className="text-xs text-slate-500 mt-3">Margins are computed against net revenue in the selected period.</p>
        </div>
      </div>
    </div>
  );
}
