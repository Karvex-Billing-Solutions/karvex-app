import { createContext, useContext } from 'react';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'danger' | 'neutral';
}

export interface AskOptions extends ConfirmOptions {
  /** Label for a short text answer, e.g. a cancellation reason. */
  inputLabel: string;
  placeholder?: string;
  required?: boolean;
}

export interface ConfirmValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  /** Like confirm, with a text box. Resolves to the text, or null when cancelled. */
  ask: (opts: AskOptions) => Promise<string | null>;
}

export const ConfirmContext = createContext<ConfirmValue | null>(null);

export function useConfirm(): ConfirmValue {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx;
}
