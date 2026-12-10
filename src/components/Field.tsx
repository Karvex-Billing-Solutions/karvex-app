import type { ReactNode } from 'react';

interface FieldProps {
  label: string;
  children: ReactNode;
  className?: string;
  /** Shows a red asterisk: the form cannot be saved while this field is empty. */
  required?: boolean;
}

export default function Field({ label, children, className = '', required = false }: FieldProps) {
  return (
    <label className={`block ${className}`}>
      <span className="field-label">
        {label}
        {required && (
          <>
            <span className="text-red-600" aria-hidden="true"> *</span>
            <span className="sr-only"> (required)</span>
          </>
        )}
      </span>
      {children}
    </label>
  );
}

export const inputClass =
  'input';
