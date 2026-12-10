import type { LucideIcon } from 'lucide-react';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';

interface SummaryCardProps {
  label: string;
  value: string;
  delta?: number;
  icon: LucideIcon;
  tone: 'emerald' | 'rose' | 'sky' | 'amber';
  caption?: string;
}

// Icons stay neutral; colour is reserved for meaning (the delta pill below).
const toneMap = {
  emerald: 'text-slate-500',
  rose: 'text-slate-500',
  sky: 'text-slate-500',
  amber: 'text-slate-500',
};

export default function SummaryCard({ label, value, delta, icon: Icon, tone, caption }: SummaryCardProps) {
  return (
    <div className="stat">
      <div className="flex items-start justify-between gap-2">
        <p className="stat-label">{label}</p>
        <Icon className={`h-4 w-4 ${toneMap[tone]}`} />
      </div>
      <p className="stat-value">{value}</p>
      <div className="mt-1.5 flex items-center gap-2 min-h-[20px]">
        {typeof delta === 'number' && (
          <span
            className={`pill gap-0.5 ${delta >= 0 ? 'pill-success' : 'pill-danger'}`}
          >
            {delta >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(delta)}%
          </span>
        )}
        {caption && <p className="stat-caption !mt-0">{caption}</p>}
      </div>
    </div>
  );
}
