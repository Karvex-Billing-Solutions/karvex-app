import { useMemo, useState } from 'react';
import { useStore, type Voucher } from '@/store/StoreContext';
import { formatINR, fmtDay, todayISO, financialYearStart, round2 } from '@/lib/format';
import { computePnL } from '@/lib/pnl';
import { rateWise, type RateRow } from '@/lib/voucher';
import { FileText, TrendingUp, TrendingDown, Wallet, Receipt, IndianRupee } from 'lucide-react';
import ExportButtons from '@/components/ExportButtons';
import { type ExportDoc, type ExportTable } from '@/lib/exporter';

const REPORTS = [
  { key: 'sales', label: 'Sales Report', icon: TrendingUp },
  { key: 'purchases', label: 'Purchase Report', icon: Receipt },
  { key: 'expense', label: 'Expense Report', icon: TrendingDown },
  { key: 'gst', label: 'GST Summary', icon: IndianRupee },
  { key: 'stock', label: 'Stock Valuation', icon: Wallet },
  { key: 'pl', label: 'Profit & Loss', icon: FileText },
] as const;

type ReportKey = (typeof REPORTS)[number]['key'];

const sumRows = (rows: RateRow[]) => rows.reduce((a, r) => ({
  taxable: round2(a.taxable + r.taxable), cgst: round2(a.cgst + r.cgst), sgst: round2(a.sgst + r.sgst), igst: round2(a.igst + r.igst), tax: round2(a.tax + r.tax),
}), { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 });

export default function Reports() {
  const { vouchers, expenses, items, bills, preferences } = useStore();
  const [active, setActive] = useState<ReportKey>('sales');
  const [from, setFrom] = useState(() => financialYearStart(preferences.fiscalYearStart));
  const [to, setTo] = useState(todayISO);

  const data = useMemo(() => {
    const inRange = (d: string) => d >= from && d <= to;
    const byDate = (a: Voucher, b: Voucher) => a.date.localeCompare(b.date);
    const sales = vouchers.filter((v) => v.kind === 'Sale' && inRange(v.date)).sort(byDate);
    const purchases = vouchers.filter((v) => v.kind === 'Purchase' && inRange(v.date)).sort(byDate);
    const exp = expenses.filter((e) => inRange(e.date)).sort((a, b) => a.date.localeCompare(b.date));
    const gstSales = rateWise(sales);
    const gstPurchases = rateWise(purchases);
    return {
      sales, purchases, exp, gstSales, gstPurchases,
      expTotal: round2(exp.reduce((s, e) => s + e.amount, 0)),
      pnl: computePnL(vouchers, expenses, from, to),
      stockValue: round2(items.reduce((s, i) => s + i.stock * i.purchasePrice, 0)),
    };
  }, [vouchers, expenses, items, from, to]);

  const outTax = sumRows(data.gstSales);
  const inTax = sumRows(data.gstPurchases);

  const voucherTable = (name: string, list: Voucher[]): ExportTable => ({
    name,
    columns: [
      { header: 'Number' }, { header: 'Party' }, { header: 'Date' }, { header: 'Taxable', kind: 'money' },
      { header: 'GST', kind: 'money' }, { header: 'Total', kind: 'money' }, { header: 'Balance', kind: 'money' }, { header: 'Status' },
    ],
    rows: list.map((v) => [v.number, v.partyName, fmtDay(v.date), v.taxable, v.gst, v.total, bills[v.id]?.balance ?? 0, bills[v.id]?.status ?? '']),
    footer: ['Total', '', '', round2(list.reduce((a, v) => a + v.taxable, 0)), round2(list.reduce((a, v) => a + v.gst, 0)),
      round2(list.reduce((a, v) => a + v.total, 0)), round2(list.reduce((a, v) => a + Math.max(bills[v.id]?.balance ?? 0, 0), 0)), ''],
  });

  const gstTable = (name: string, rows: RateRow[]): ExportTable => {
    const t = sumRows(rows);
    return {
      name,
      columns: [{ header: 'GST Rate' }, { header: 'Taxable', kind: 'money' }, { header: 'CGST', kind: 'money' }, { header: 'SGST', kind: 'money' }, { header: 'IGST', kind: 'money' }, { header: 'Total Tax', kind: 'money' }],
      rows: rows.map((r) => [`${r.rate}%`, r.taxable, r.cgst, r.sgst, r.igst, r.tax]),
      footer: ['Total', t.taxable, t.cgst, t.sgst, t.igst, t.tax],
    };
  };

  const plRows: [string, number][] = [
    ['Sales (after discount, before GST)', data.pnl.revenue],
    ['Less: Cost of goods sold', -data.pnl.cogs],
    ['Gross Profit', data.pnl.grossProfit],
    ['Less: Expenses', -data.pnl.operatingExpenses],
  ];

  const tables = (): ExportTable[] => {
    switch (active) {
      case 'sales': return [voucherTable('Sales', data.sales)];
      case 'purchases': return [voucherTable('Purchases', data.purchases)];
      case 'expense': return [{
        name: 'Expenses',
        columns: [{ header: 'Date' }, { header: 'Category' }, { header: 'Description' }, { header: 'Mode' }, { header: 'Amount', kind: 'money' }],
        rows: data.exp.map((e) => [fmtDay(e.date), e.category, e.description, e.mode, e.amount]),
        footer: ['Total', '', '', '', data.expTotal],
      }];
      case 'gst': return [
        gstTable('Output GST (Sales)', data.gstSales),
        gstTable('Input GST (Purchases)', data.gstPurchases),
        { name: 'Net GST', columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
          rows: [['Output GST', outTax.tax], ['Less: Input GST', -inTax.tax]], footer: ['Net GST payable', round2(outTax.tax - inTax.tax)] },
      ];
      case 'stock': return [{
        name: 'Stock Valuation',
        columns: [{ header: 'Item' }, { header: 'HSN' }, { header: 'Stock' }, { header: 'Unit Cost', kind: 'money' }, { header: 'Value', kind: 'money' }],
        rows: items.map((i) => [i.name, i.hsn, `${i.stock} ${i.unit}`, i.purchasePrice, round2(i.stock * i.purchasePrice)]),
        footer: ['Total Stock Value', '', '', '', data.stockValue],
      }];
      case 'pl': return [{
        name: 'Profit & Loss',
        columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
        rows: plRows,
        footer: ['Net Profit', data.pnl.netProfit],
      }];
    }
  };

  const label = REPORTS.find((r) => r.key === active)?.label ?? 'Report';
  const exportDoc = (): ExportDoc => ({
    title: label,
    subtitle: active === 'stock' ? `As on ${fmtDay(todayISO())}` : `${fmtDay(from)} – ${fmtDay(to)}`,
    filename: `${active}-report-${from}-to-${to}`,
    tables: tables(),
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {REPORTS.map((r) => {
          const Icon = r.icon;
          return (
            <button
              key={r.key}
              onClick={() => setActive(r.key)}
              className={`flex flex-col items-center gap-1.5 p-3 rounded-md border transition ${active === r.key ? 'border-brand-600 bg-brand-50 text-brand-700 ring-1 ring-brand-600' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-xs font-medium text-center">{r.label}</span>
            </button>
          );
        })}
      </div>

      <div className="card p-4 flex flex-col sm:flex-row sm:items-end gap-3 justify-between">
        <div>
          <h3 className="card-title">{label}</h3>
          <p className="text-xs text-slate-500">{active === 'stock' ? 'Current stock at purchase price' : 'Filter by date range'}</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {active !== 'stock' && (
            <>
              <label className="block"><span className="field-label">From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="input !w-auto" /></label>
              <label className="block"><span className="field-label">To</span><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="input !w-auto" /></label>
            </>
          )}
          <ExportButtons build={exportDoc} />
        </div>
      </div>

      <div className="space-y-4">
        {tables().map((t) => <ReportTable key={t.name} table={t} showTitle={active === 'gst'} />)}
        {active === 'pl' && (
          <p className="text-xs text-slate-500">
            Cost of goods sold uses the purchase price saved on each sale. Purchases in this period: {formatINR(data.pnl.purchases)}.
          </p>
        )}
      </div>
    </div>
  );
}

function ReportTable({ table, showTitle }: { table: ExportTable; showTitle: boolean }) {
  const right = (i: number) => table.columns[i]?.kind === 'money' || table.columns[i]?.kind === 'num';
  const cell = (v: string | number | undefined, i: number) =>
    typeof v === 'number' && table.columns[i]?.kind === 'money' ? formatINR(v) : String(v ?? '');
  return (
    <div className="card overflow-hidden">
      {showTitle && <div className="card-header"><h3 className="card-title">{table.name}</h3></div>}
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>{table.columns.map((c, i) => <th key={i} className={right(i) ? 'text-right' : ''}>{c.header}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.length === 0 && <tr><td colSpan={table.columns.length} className="empty-state">No records in the selected range.</td></tr>}
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => <td key={ci} className={right(ci) ? 'text-right font-medium text-slate-800 whitespace-nowrap' : 'text-slate-600'}>{cell(c, ci)}</td>)}
              </tr>
            ))}
          </tbody>
          {table.footer && (
            <tfoot>
              <tr>{table.footer.map((c, ci) => <td key={ci} className={right(ci) ? 'text-right whitespace-nowrap' : ''}>{cell(c, ci)}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
