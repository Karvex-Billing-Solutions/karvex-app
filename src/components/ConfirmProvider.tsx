import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import ConfirmDialog from '@/components/ConfirmDialog';
import { ConfirmContext, type AskOptions, type ConfirmOptions } from './confirm-context';

type Pending = { opts: ConfirmOptions | AskOptions; resolve: (v: string | null) => void };

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [text, setText] = useState('');
  const pendingRef = useRef<Pending | null>(null);

  const open = useCallback((opts: ConfirmOptions | AskOptions) => new Promise<string | null>((resolve) => {
    // A second dialog closes the first as cancelled.
    pendingRef.current?.resolve(null);
    const p = { opts, resolve };
    pendingRef.current = p;
    setText('');
    setPending(p);
  }), []);

  const value = useMemo(() => ({
    confirm: async (opts: ConfirmOptions) => (await open(opts)) !== null,
    ask: (opts: AskOptions) => open(opts),
  }), [open]);

  const close = (result: string | null) => {
    pending?.resolve(result);
    pendingRef.current = null;
    setPending(null);
  };

  const ask = pending && 'inputLabel' in pending.opts ? pending.opts : null;

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={!!pending}
        title={pending?.opts.title ?? ''}
        message={pending?.opts.message ?? ''}
        confirmLabel={pending?.opts.confirmLabel}
        tone={pending?.opts.tone}
        input={ask ? { label: ask.inputLabel, placeholder: ask.placeholder, value: text, onChange: setText } : undefined}
        confirmDisabled={!!ask?.required && !text.trim()}
        onConfirm={() => close(ask ? text.trim() : '')}
        onCancel={() => close(null)}
      />
    </ConfirmContext.Provider>
  );
}
