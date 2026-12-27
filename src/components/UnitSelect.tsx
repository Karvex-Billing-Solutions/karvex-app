import { UNIT_OPTIONS, UNITS } from '@/lib/units';
import { inputClass } from '@/components/Field';

/** Unit dropdown. A unit typed in before the dropdown existed stays selectable for that item. */
export default function UnitSelect({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
  const old = value && !UNITS.includes(value) ? value : '';
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {old && <option value={old}>{old}</option>}
      {UNIT_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
    </select>
  );
}
