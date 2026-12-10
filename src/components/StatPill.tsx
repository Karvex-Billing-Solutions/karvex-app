interface StatPillProps {
  label: string;
  value: string;
  tone?: 'neutral' | 'emerald' | 'rose';
}

export default function StatPill({ label, value, tone = 'neutral' }: StatPillProps) {
  const toneClass =
    tone === 'emerald'
      ? 'text-emerald-700'
      : tone === 'rose'
      ? 'text-rose-700'
      : 'text-slate-900';
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 border border-slate-200">
      <p className="text-xs text-slate-600">{label}</p>
      <p className={`text-sm font-semibold ${toneClass}`}>{value}</p>
    </div>
  );
}
