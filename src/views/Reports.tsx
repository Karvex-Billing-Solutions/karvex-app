import { usePage } from '@/lib/hooks';
import { useState } from 'react';
import { formatINR, fmtDay, todayISO, financialYearStart, round2 } from '@/lib/format';
import type { BillRow, Expense, Item, PnL } from '@/lib/types';
import type { GstRow } from '@/lib/api';
import * as api from '@/lib/api';
import { useBills, useExpenses, useGst, useItems, usePnl } from '@/lib/queries';
import { useBusiness } from '@/store/session';
import { FileText, TrendingUp, TrendingDown, Wallet, Receipt, IndianRupee } from 'lucide-react';
import ExportButtons from '@/components/ExportButtons';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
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
const PAGE = 50;

const sumRows = (rows: GstRow[]) => rows.reduce((a, r) => ({
  taxable: round2(a.taxable + r.taxable), cgst: round2(a.cgst + r.cgst), sgst: round2(a.sgst + r.sgst), igst: round2(a.igst + r.igst), tax: round2(a.tax + r.tax),
}), { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 });

type BillTotals = api.BillList['totals'];

const voucherTable = (name: string, list: BillRow[], t: BillTotals): ExportTable => ({
  name,
  columns: [
    { header: 'Number' }, { header: 'Party' }, { header: 'Date' }, { header: 'Taxable', kind: 'money' },
    { header: 'GST', kind: 'money' }, { header: 'Total', kind: 'money' }, { header: 'Balance', kind: 'money' }, { header: 'Status' },
  ],
  rows: list.map((v) => [v.number, v.partyName, fmtDay(v.date), v.taxable, v.gst, v.total, v.recordStatus === 'Active' ? v.balance : 0, v.status]),
  footer: ['Total (excluding cancelled)', '', '', t.taxable, t.gst, t.total, t.due, ''],
});

const expenseTable = (list: Expense[], total: number): ExportTable => ({
  name: 'Expenses',
  columns: [{ header: 'Date' }, { header: 'Category' }, { header: 'Description' }, { header: 'Mode' }, { header: 'Amount', kind: 'money' }],
  rows: list.map((e) => [fmtDay(e.date), e.category, e.description, e.mode, e.amount]),
  footer: ['Total', '', '', '', total],
});

const stockTable = (list: Item[], value: number): ExportTable => ({
  name: 'Stock Valuation',
  columns: [{ header: 'Item' }, { header: 'HSN' }, { header: 'Stock' }, { header: 'Unit Cost', kind: 'money' }, { header: 'Value', kind: 'money' }],
  rows: list.map((i) => [i.name, i.hsn, `${i.stock} ${i.unit}`, i.purchasePrice, round2(i.stock * i.purchasePrice)]),
  footer: ['Total Stock Value', '', '', '', value],
});

const gstTable = (name: string, rows: GstRow[]): ExportTable => {
  const t = sumRows(rows);
  return {
    name,
    columns: [{ header: 'GST Rate' }, { header: 'Taxable', kind: 'money' }, { header: 'CGST', kind: 'money' }, { header: 'SGST', kind: 'money' }, { header: 'IGST', kind: 'money' }, { header: 'Total Tax', kind: 'money' }],
    rows: rows.map((r) => [`${r.rate}%`, r.taxable, r.cgst, r.sgst, r.igst, r.tax]),
    footer: ['Total', t.taxable, t.cgst, t.sgst, t.igst, t.tax],
  };
};

const gstTables = (sales: GstRow[], purchases: GstRow[]): ExportTable[] => {
  const out = sumRows(sales).tax;
  const inp = sumRows(purchases).tax;
  return [
    gstTable('Output GST (Sales)', sales),
    gstTable('Input GST (Purchases)', purchases),
    { name: 'Net GST', columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
      rows: [['Output GST', out], ['Less: Input GST', -inp]], footer: ['Net GST payable', round2(out - inp)] },
  ];
};

const plTable = (p: PnL): ExportTable => ({
  name: 'Profit & Loss',
  columns: [{ header: 'Particulars' }, { header: 'Amount', kind: 'money' }],
  rows: [
    ['Sales (after discount, before GST)', p.revenue],
    ['Less: Cost of goods sold', -p.cogs],
    ['Gross Profit', p.grossProfit],
    ['Less: Expenses', -p.operatingExpenses],
  ],
  footer: ['Net Profit', p.netProfit],
});

const NO_TOTALS: BillTotals = { taxable: 0, gst: 0, total: 0, paid: 0, due: 0, boxes: 0 };

export default function Reports() {
  const { preferences, businessId } = useBusiness();
  const [active, setActive] = useState<ReportKey>('sales');
  const [from, setFrom] = useState(() => financialYearStart(preferences.fiscalYearStart));
  const [to, setTo] = useState(todayISO);
  const [page, setPage] = usePage(`${active}|${from}|${to}`);
  const valid = !!from && !!to && from <= to;

  const billKind = active === 'purchases' ? 'Purchase' : 'Sale';
  const bills = useBills({ kind: billKind, from, to, limit: PAGE, offset: page * PAGE }, valid && (active === 'sales' || active === 'purchases'));
  const expenses = useExpenses({ category: 'All', from, to, page, size: PAGE }, valid && active === 'expense');
  const items = useItems('', page, PAGE, active === 'stock');
  const gstSales = useGst('Sale', from, to, valid && active === 'gst');
  const gstPurchases = useGst('Purchase', from, to, valid && active === 'gst');
  const pnl = usePnl(from, to, valid && active === 'pl');

  const current = { sales: bills, purchases: bills, expense: expenses, stock: items, gst: gstSales.isError ? gstSales : gstPurchases, pl: pnl }[active];

  const tables = (): ExportTable[] => {
    switch (active) {
      case 'sales': return [voucherTable('Sales', bills.data?.rows ?? [], bills.data?.totals ?? NO_TOTALS)];
      case 'purchases': return [voucherTable('Purchases', bills.data?.rows ?? [], bills.data?.totals ?? NO_TOTALS)];
      case 'expense': return [expenseTable(expenses.data?.rows ?? [], expenses.data?.total ?? 0)];
      case 'gst': return gstTables(gstSales.data ?? [], gstPurchases.data ?? []);
      case 'stock': return [stockTable(items.data?.rows ?? [], items.data?.allValue ?? 0)];
      case 'pl': return pnl.data ? [plTable(pnl.data)] : [];
    }
  };

  const count = active === 'sales' || active === 'purchases' ? bills.data?.count ?? 0
    : active === 'expense' ? expenses.data?.count ?? 0
      : active === 'stock' ? items.data?.count ?? 0 : 0;

  const label = REPORTS.find((r) => r.key === active)?.label ?? 'Report';

  /** The export always covers the whole range, fetched page by page; the screen shows one page at a time. */
  const exportDoc = async (): Promise<ExportDoc> => {
    let t: ExportTable[];
    switch (active) {
      case 'sales':
      case 'purchases': {
        const [all, first] = await Promise.all([
          api.listAllBills(businessId, { kind: billKind, from, to }),
          api.listBills(businessId, { kind: billKind, from, to, limit: 1 }),
        ]);
        t = [voucherTable(active === 'sales' ? 'Sales' : 'Purchases', all, first.totals)];
        break;
      }
      case 'expense': {
        const [all, first] = await Promise.all([api.listAllExpenses(businessId, { from, to }), api.listExpenses(businessId, { from, to, limit: 1 })]);
        t = [expenseTable(all, first.total)];
        break;
      }
      case 'stock': {
        const all: Item[] = [];
        let value = 0;
        for (let offset = 0; ; offset += 500) {
          const p = await api.listItems(businessId, '', 500, offset);
          all.push(...p.rows);
          value = p.allValue;
          if (p.rows.length < 500 || all.length >= 20000) break;
        }
        t = [stockTable(all, value)];
        break;
      }
      case 'gst':
        t = gstTables(...await Promise.all([api.gstSummary(businessId, 'Sale', from, to), api.gstSummary(businessId, 'Purchase', from, to)]));
        break;
      case 'pl':
        t = [plTable(await api.pnl(businessId, from, to))];
        break;
    }
    return {
      title: label,
      subtitle: active === 'stock' ? `As on ${fmtDay(todayISO())}` : `${fmtDay(from)} – ${fmtDay(to)}`,
      filename: `${active}-report-${from}-to-${to}`,
      tables: t,
    };
  };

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

      {current.isError && <LoadError error={current.error} onRetry={() => current.refetch()} />}
      <div className={`space-y-4 ${current.isFetching ? 'opacity-70' : ''}`}>
        {current.isPending && current.fetchStatus !== 'idle' && <div className="card empty-state">Loading…</div>}
        {tables().map((t) => <ReportTable key={t.name} table={t} showTitle={active === 'gst'} />)}
        {count > PAGE && <div className="card overflow-hidden"><Pager page={page} size={PAGE} count={count} onPage={setPage} loading={current.isFetching} /></div>}
        {active === 'pl' && pnl.data && (
          <p className="text-xs text-slate-500">
            Cost of goods sold uses the purchase price saved on each sale. Purchases in this period: {formatINR(pnl.data.purchases)}.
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
