import { useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { inputClass } from '@/components/Field';

/** A password box with an eye button to show or hide what was typed. */
export default function PasswordInput({ withLock = false, className = '', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { withLock?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      {withLock && <Lock className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />}
      <input {...props} type={shown ? 'text' : 'password'} className={`${inputClass} ${withLock ? 'pl-9' : ''} pr-10 ${className}`} />
      <button type="button" onClick={() => setShown((v) => !v)} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
