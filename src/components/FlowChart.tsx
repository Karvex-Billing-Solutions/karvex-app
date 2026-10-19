import { monthlyFlow, formatINR } from '@/data/mockData';

export default function FlowChart() {
  const max = Math.max(...monthlyFlow.map((m) => Math.max(m.credit, m.debit)));
  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-200">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Credit vs Debit</h3>
          <p className="text-xs text-slate-500">Last 6 months</p>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Credit
          </span>
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Debit
          </span>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-3 sm:gap-5 items-end h-48">
        {monthlyFlow.map((m) => {
          const cH = (m.credit / max) * 100;
          const dH = (m.debit / max) * 100;
          return (
            <div key={m.month} className="flex flex-col items-center gap-2 h-full">
              <div className="flex-1 w-full flex items-end gap-1.5 justify-center">
                <div
                  className="w-3 sm:w-5 rounded-t-md bg-emerald-500 hover:bg-emerald-600 transition-all group relative"
                  style={{ height: `${cH}%` }}
                >
                  <span className="opacity-0 group-hover:opacity-100 transition absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] bg-slate-900 text-white px-1.5 py-0.5 rounded">
                    {formatINR(m.credit)}
                  </span>
                </div>
                <div
                  className="w-3 sm:w-5 rounded-t-md bg-rose-400 hover:bg-rose-500 transition-all group relative"
                  style={{ height: `${dH}%` }}
                >
                  <span className="opacity-0 group-hover:opacity-100 transition absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] bg-slate-900 text-white px-1.5 py-0.5 rounded">
                    {formatINR(m.debit)}
                  </span>
                </div>
              </div>
              <span className="text-xs text-slate-500">{m.month}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
