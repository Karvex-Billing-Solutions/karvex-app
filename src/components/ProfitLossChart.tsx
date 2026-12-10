import { useMemo, useState } from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { useBusiness } from '@/store/session';
import { formatINR, parseISODate, round2, toISODate } from '@/lib/format';
import { inputClass } from '@/components/Field';
import { usePnl, usePnlSeries } from '@/lib/queries';

type Preset = 'month' | '3m' | '6m' | 'fy' | 'custom';

const PRESETS: { key: Preset; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: '3m', label: 'Last 3 months' },
  { key: '6m', label: 'Last 6 months' },
  { key: 'fy', label: 'This financial year' },
  { key: 'custom', label: 'Custom range' },
];

function presetRange(preset: Exclude<Preset, 'custom'>, fiscalYearStart: string) {
  const today = new Date();
  const to = toISODate(today);
  const monthsBack = (n: number) => toISODate(new Date(today.getFullYear(), today.getMonth() - n, 1));
  switch (preset) {
    case 'month': return { from: monthsBack(0), to };
    case '3m': return { from: monthsBack(2), to };
    case '6m': return { from: monthsBack(5), to };
    case 'fy': {
      const [m, d] = fiscalYearStart.split('-').map(Number);
      let start = new Date(today.getFullYear(), (m || 4) - 1, d || 1);
      if (start > today) start = new Date(today.getFullYear() - 1, (m || 4) - 1, d || 1);
      return { from: toISODate(start), to };
    }
  }
}

interface Bucket { key: string; label: string; title: string; from: string; to: string }

/** Daily buckets for ranges up to 31 days, monthly otherwise. Each bucket is clamped to [from, to]. */
function buildBuckets(from: string, to: string): Bucket[] {
  if (!from || !to || from > to) return [];
  const start = parseISODate(from);
  const end = parseISODate(to);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const out: Bucket[] = [];

  if (days <= 31) {
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const iso = toISODate(d);
      out.push({
        key: iso,
        label: String(d.getDate()),
        title: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        from: iso,
        to: iso,
      });
    }
    return out;
  }

  const spansYears = start.getFullYear() !== end.getFullYear();
  for (let m = new Date(start.getFullYear(), start.getMonth(), 1); m <= end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const monthStart = toISODate(m);
    const monthEnd = toISODate(new Date(m.getFullYear(), m.getMonth() + 1, 0));
    const short = m.toLocaleDateString('en-IN', { month: 'short' });
    out.push({
      key: monthStart,
      label: spansYears ? `${short} '${String(m.getFullYear()).slice(2)}` : short,
      title: m.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
      from: monthStart < from ? from : monthStart,
      to: monthEnd > to ? to : monthEnd,
    });
  }
  return out;
}

const fmtDate = (s: string) =>
  parseISODate(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export default function ProfitLossChart() {
  const { preferences } = useBusiness();
  const [preset, setPreset] = useState<Preset>('6m');
  const [custom, setCustom] = useState(() => presetRange('6m', preferences.fiscalYearStart));

  const range = preset === 'custom' ? custom : presetRange(preset, preferences.fiscalYearStart);
  const invalidRange = !range.from || !range.to || range.from > range.to;

  const onPresetChange = (p: Preset) => {
    // Seed the custom inputs with whatever range was showing.
    if (p === 'custom') setCustom(range);
    setPreset(p);
  };

  const buckets = useMemo(() => buildBuckets(range.from, range.to), [range.from, range.to]);
  // buildBuckets uses days for ranges up to 31 days, months otherwise; ask the server for the same.
  const bucketKind = invalidRange || (parseISODate(range.to).getTime() - parseISODate(range.from).getTime()) / 86_400_000 + 1 <= 31 ? 'day' : 'month';
  const series = usePnlSeries(range.from, range.to, bucketKind, !invalidRange);
  const totalQ = usePnl(range.from, range.to, !invalidRange);
  const total = invalidRange ? null : totalQ.data ?? null;

  const bars = useMemo(() => {
    const byKey = new Map((series.data ?? []).map((r) => [r.bucket.slice(0, 10), r]));
    return buckets.map((b) => {
      const r = byKey.get(b.key);
      const income = r?.revenue ?? 0;
      const costs = round2((r?.cogs ?? 0) + (r?.expenses ?? 0));
      return { ...b, income, costs, net: round2(income - costs) };
    });
  }, [buckets, series.data]);
  const failed = series.isError || totalQ.isError;

  const maxPos = Math.max(0, ...bars.map((b) => b.net));
  const maxNeg = Math.max(0, ...bars.map((b) => -b.net));
  const span = maxPos + maxNeg;
  // Where the zero line sits, measured from the top of the plot area.
  const zeroPct = span === 0 ? 50 : (maxPos / span) * 100;
  const hasActivity = bars.some((b) => b.income !== 0 || b.costs !== 0);
  const labelStep = Math.max(1, Math.ceil(bars.length / 10));

  const net = total?.netProfit ?? 0;
  const income = total?.revenue ?? 0;
  const costs = (total?.cogs ?? 0) + (total?.operatingExpenses ?? 0);
  const isProfit = net >= 0;

  return (
    <div className="card p-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="card-title">Net Profit &amp; Loss</h3>
          <p className="card-sub">
            {invalidRange ? 'Select a valid date range' : `${fmtDate(range.from)} – ${fmtDate(range.to)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Date period"
            className={`${inputClass} !w-auto`}
            value={preset}
            onChange={(e) => onPresetChange(e.target.value as Preset)}
          >
            {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          {preset === 'custom' && (
            <>
              <input aria-label="From date" type="date" className={`${inputClass} !w-auto`} value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <input aria-label="To date" type="date" className={`${inputClass} !w-auto`} value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div className="flex items-center gap-3">
          <span className={`h-8 w-8 rounded-md flex items-center justify-center ${isProfit ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
            {isProfit ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
          </span>
          <div>
            <p className="text-xs text-slate-600">{isProfit ? 'Net profit' : 'Net loss'} for period</p>
            <p className={`text-2xl font-semibold ${isProfit ? 'text-emerald-700' : 'text-red-700'}`}>
              {isProfit ? '' : '−'}{formatINR(Math.abs(net))}
            </p>
          </div>
        </div>
        <div className="flex gap-5 text-xs">
          <div><p className="text-slate-600">Income</p><p className="font-semibold text-slate-800 text-sm">{formatINR(income)}</p></div>
          <div><p className="text-slate-600">Costs &amp; expenses</p><p className="font-semibold text-slate-800 text-sm">{formatINR(costs)}</p></div>
          <div className="flex items-end gap-3 text-slate-600">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> Profit</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-red-600" /> Loss</span>
          </div>
        </div>
      </div>

      <div className="relative h-52 border-b border-slate-300">
        {/* light gridlines */}
        {[0, 25, 50, 75].map((g) => (
          <div key={g} className="absolute inset-x-0 border-t border-slate-100" style={{ top: `${g}%` }} />
        ))}
        {/* zero baseline */}
        <div className="absolute inset-x-0 border-t border-slate-400" style={{ top: `${zeroPct}%` }} />

        {failed && (
          <div className="absolute inset-0 flex items-center justify-center z-10">
            <p className="text-sm text-red-700 bg-white px-3">Could not load figures. <button className="underline" onClick={() => { series.refetch(); totalQ.refetch(); }}>Try again</button></p>
          </div>
        )}
        {!failed && !series.isPending && !hasActivity && (
          <div className="absolute inset-0 flex items-center justify-center">
            <p className="text-sm text-slate-600 bg-white px-3 text-slate-600">No sales, purchases or expenses in this period</p>
          </div>
        )}

        <div className="absolute inset-0 flex gap-1 sm:gap-2">
          {bars.map((b, i) => {
            const pct = span === 0 ? 0 : (Math.abs(b.net) / span) * 100;
            const positive = b.net >= 0;
            const align = i === 0 ? 'left-0' : i === bars.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2';
            return (
              <div key={b.key} className="relative flex-1 flex justify-center group">
                {b.net !== 0 && (
                  <div
                    className={`absolute w-full max-w-[2.5rem] transition-colors ${positive ? 'bg-emerald-600 group-hover:bg-emerald-700 rounded-t' : 'bg-red-600 group-hover:bg-red-700 rounded-b'}`}
                    style={positive
                      ? { bottom: `${100 - zeroPct}%`, height: `max(${pct}%, 2px)` }
                      : { top: `${zeroPct}%`, height: `max(${pct}%, 2px)` }}
                  />
                )}
                <div className={`pointer-events-none absolute -top-2 z-10 ${align} w-max opacity-0 group-hover:opacity-100 transition rounded-lg bg-slate-900 text-white text-[11px] px-2.5 py-2 shadow-lg`}>
                  <p className="font-medium mb-1">{b.title}</p>
                  <p className="text-slate-300">Income: {formatINR(b.income)}</p>
                  <p className="text-slate-300">Costs: {formatINR(b.costs)}</p>
                  <p className={b.net >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                    Net: {b.net < 0 ? '−' : ''}{formatINR(Math.abs(b.net))}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex gap-1 sm:gap-2 mt-2">
        {bars.map((b, i) => (
          <span key={b.key} className="flex-1 text-center text-xs text-slate-600 truncate">
            {i % labelStep === 0 ? b.label : ''}
          </span>
        ))}
      </div>
    </div>
  );
}
