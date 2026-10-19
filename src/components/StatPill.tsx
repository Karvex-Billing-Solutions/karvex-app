interface StatPillProps {
  label: string;
  value: string;
  tone?: 'neutral' | 'emerald' | 'rose';
}

export default function StatPill({ label, value, tone = 'neutral' }: StatPillProps) {
  const toneClass =
    tone === 'emerald'
      ? 'text-emerald-600'
      : tone === 'rose'
      ? 'text-rose-600'
      : 'text-slate-700';
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3 border border-slate-100">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-sm font-semibold mt-0.5 ${toneClass}`}>{value}</p>
    </div>
  );
}
