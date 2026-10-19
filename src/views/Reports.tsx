import { useMemo, useState } from 'react';
import { useStore } from '@/store/StoreContext';
import { formatINR, monthlyFlow, summary } from '@/data/mockData';
import { FileText, TrendingUp, TrendingDown, Wallet, Receipt, Download, IndianRupee } from 'lucide-react';
import { useToast } from '@/components/Toast';

const REPORTS = [
  { key: 'sales', label: 'Sales Report', icon: TrendingUp },
  { key: 'purchases', label: 'Purchase Report', icon: Receipt },
  { key: 'expense', label: 'Expense Report', icon: TrendingDown },
  { key: 'gst', label: 'GST Summary', icon: IndianRupee },
  { key: 'stock', label: 'Stock Valuation', icon: Wallet },
  { key: 'pl', label: 'Profit & Loss', icon: FileText },
] as const;

type ReportKey = (typeof REPORTS)[number]['key'];

export default function Reports() {
  const { vouchers, expenses, items } = useStore();
  const { notify } = useToast();
  const [active, setActive] = useState<ReportKey>('sales');
  const [from, setFrom] = useState('2026-04-01');
  const [to, setTo] = useState('2026-10-31');

  const inRange = (d: string) => d >= from && d <= to;

  const data = useMemo(() => {
    const sales = vouchers.filter((v) => v.kind === 'Sale' && inRange(v.date));
    const purchases = vouchers.filter((v) => v.kind === 'Purchase' && inRange(v.date));
    const exp = expenses.filter((e) => inRange(e.date));
    const revenue = sales.reduce((s, v) => s + (v.subtotal - v.discount), 0);
    const cogs = purchases.reduce((s, v) => s + (v.subtotal - v.discount), 0);
    const expTotal = exp.reduce((s, e) => s + e.amount, 0);
    return {
      sales, purchases, exp, revenue, cogs, expTotal,
      gross: revenue - cogs,
      net: revenue - cogs - expTotal,
      gstOut: sales.reduce((s, v) => s + v.gst, 0),
      gstIn: purchases.reduce((s, v) => s + v.gst, 0),
      stockValue: items.reduce((s, i) => s + i.stock * i.purchasePrice, 0),
    };
  }, [vouchers, expenses, items, from, to]);

  const exportCsv = () => {
    let rows: string[][] = [];
    let filename = `${active}-report.csv`;
    if (active === 'sales') rows = [['Number', 'Party', 'Date', 'Subtotal', 'GST', 'Total', 'Status'], ...data.sales.map((v) => [v.number, v.partyName, v.date, String(v.subtotal - v.discount), String(v.gst), String(v.total), v.status])];
    else if (active === 'purchases') rows = [['Number', 'Party', 'Date', 'Subtotal', 'GST', 'Total', 'Status'], ...data.purchases.map((v) => [v.number, v.partyName, v.date, String(v.subtotal - v.discount), String(v.gst), String(v.total), v.status])];
    else if (active === 'expense') rows = [['Date', 'Category', 'Description', 'Mode', 'Amount'], ...data.exp.map((e) => [e.date, e.category, e.description, e.mode, String(e.amount)])];
    else if (active === 'gst') rows = [['Output GST', 'Input GST', 'Net Payable'], [String(data.gstOut), String(data.gstIn), String(data.gstOut - data.gstIn)]];
    else if (active === 'stock') rows = [['Item', 'SKU', 'Stock', 'Unit Cost', 'Value'], ...items.map((i) => [i.name, i.sku, String(i.stock), String(i.purchasePrice), String(i.stock * i.purchasePrice)])];
    else if (active === 'pl') rows = [['Section', 'Amount'], ['Revenue', String(data.revenue)], ['COGS', String(-data.cogs)], ['Gross Profit', String(data.gross)], ['Operating Expenses', String(-data.expTotal)], ['Net Profit', String(data.net)]];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    notify('Report exported as CSV');
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {REPORTS.map((r) => {
          const Icon = r.icon;
          return (
            <button
              key={r.key}
              onClick={() => setActive(r.key)}
              className={`flex flex-col items-center gap-2 p-4 rounded-xl border transition ${active === r.key ? 'border-emerald-500 bg-emerald-50/50 text-emerald-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-xs font-medium text-center">{r.label}</span>
            </button>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{REPORTS.find((r) => r.key === active)?.label}</h3>
          <p className="text-xs text-slate-500">Filter by date range</p>
        </div>
        <div className="flex items-end gap-2">
          <label className="block"><span className="block text-xs font-medium text-slate-600 mb-1">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none" /></label>
          <label className="block"><span className="block text-xs font-medium text-slate-600 mb-1">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 focus:border-emerald-500 focus:outline-none" /></label>
          <button onClick={exportCsv} className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white text-sm font-medium px-3 py-2 rounded-lg transition whitespace-nowrap h-[38px]">
            <Download className="h-4 w-4" /> Export
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {active === 'sales' && (
          <ReportTable title="Sales" headers={['Number', 'Party', 'Date', 'Subtotal', 'GST', 'Total', 'Status']} rows={data.sales.map((v) => [v.number, v.partyName, fmt(v.date), formatINR(v.subtotal - v.discount), formatINR(v.gst), formatINR(v.total), v.status])} />
        )}
        {active === 'purchases' && (
          <ReportTable title="Purchases" headers={['Number', 'Party', 'Date', 'Subtotal', 'GST', 'Total', 'Status']} rows={data.purchases.map((v) => [v.number, v.partyName, fmt(v.date), formatINR(v.subtotal - v.discount), formatINR(v.gst), formatINR(v.total), v.status])} />
        )}
        {active === 'expense' && (
          <ReportTable title="Expenses" headers={['Date', 'Category', 'Description', 'Mode', 'Amount']} rows={data.exp.map((e) => [fmt(e.date), e.category, e.description, e.mode, formatINR(e.amount)])} />
        )}
        {active === 'gst' && (
          <div className="p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Stat label="Output GST (Sales)" value={formatINR(data.gstOut)} tone="emerald" />
            <Stat label="Input GST (Purchases)" value={formatINR(data.gstIn)} tone="rose" />
            <Stat label="Net GST Payable" value={formatINR(data.gstOut - data.gstIn)} tone="amber" />
            <div className="sm:col-span-3 rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
              Includes seeded demo GST totals: output {formatINR(summary.gstCollected)}, input {formatINR(summary.gstPaid)}.
            </div>
          </div>
        )}
        {active === 'stock' && (
          <ReportTable title="Stock Valuation" headers={['Item', 'SKU', 'Stock', 'Unit Cost', 'Value']} rows={items.map((i) => [i.name, i.sku, `${i.stock} ${i.unit}`, formatINR(i.purchasePrice), formatINR(i.stock * i.purchasePrice)])} footer={['Total Stock Value', '', '', '', formatINR(data.stockValue)]} />
        )}
        {active === 'pl' && (
          <div className="p-6 space-y-3">
            <PLRow label="Revenue (Sales)" value={data.revenue} tone="pos" />
            <PLRow label="Less: Cost of Goods Sold" value={-data.cogs} tone="neg" />
            <div className="flex items-center justify-between py-3 bg-emerald-50 -mx-6 px-6 border-y border-emerald-100">
              <span className="text-sm font-semibold text-slate-700">Gross Profit</span>
              <span className={`text-sm font-semibold ${data.gross >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.gross)}</span>
            </div>
            <PLRow label="Less: Operating Expenses" value={-data.expTotal} tone="neg" />
            <div className="flex items-center justify-between py-3 bg-slate-100 -mx-6 px-6 rounded-b-2xl">
              <span className="text-sm font-semibold text-slate-800">Net Profit</span>
              <span className={`text-base font-semibold ${data.net >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{formatINR(data.net)}</span>
            </div>
            <p className="text-xs text-slate-400 pt-2">Demo trend (6 months): {monthlyFlow.map((m) => `${m.month} ${formatINR(m.credit - m.debit)}`).join(' · ')}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function fmt(d: string) { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }

function ReportTable({ title, headers, rows, footer }: { title: string; headers: string[]; rows: string[][]; footer?: string[] }) {
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400 bg-slate-50">
              {headers.map((h, i) => <th key={i} className={`px-5 py-3 font-medium ${i >= headers.length - 2 ? 'text-right' : ''}`}>{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && <tr><td colSpan={headers.length} className="px-5 py-8 text-center text-slate-400">No records in the selected range.</td></tr>}
            {rows.map((r, ri) => (
              <tr key={ri} className="hover:bg-slate-50 transition">
                {r.map((c, ci) => <td key={ci} className={`px-5 py-3 ${ci >= headers.length - 2 ? 'text-right font-medium text-slate-800' : 'text-slate-600'}`}>{c}</td>)}
              </tr>
            ))}
          </tbody>
          {footer && (
            <tfoot>
              <tr className="bg-slate-50 font-semibold text-slate-800">
                {footer.map((c, ci) => <td key={ci} className={`px-5 py-3 ${ci >= headers.length - 2 ? 'text-right' : ''}`}>{c}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="sr-only">{title}</p>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: 'emerald' | 'rose' | 'amber' }) {
  const map = { emerald: 'text-emerald-600', rose: 'text-rose-600', amber: 'text-amber-600' };
  return (
    <div className="rounded-xl bg-slate-50 p-5 border border-slate-100">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`text-2xl font-semibold mt-1 ${map[tone]}`}>{value}</p>
    </div>
  );
}

function PLRow({ label, value, tone }: { label: string; value: number; tone: 'pos' | 'neg' }) {
  return (
    <div className="flex items-center justify-between py-3 border-b border-slate-100 last:border-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className={`text-sm font-semibold ${tone === 'pos' ? 'text-emerald-600' : 'text-rose-600'}`}>{formatINR(value)}</span>
    </div>
  );
}
