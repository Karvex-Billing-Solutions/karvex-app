import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

const toneConfig = {
  success: { icon: CheckCircle2, bar: 'border-l-emerald-600', text: 'text-emerald-700' },
  error: { icon: AlertTriangle, bar: 'border-l-red-700', text: 'text-red-700' },
  info: { icon: Info, bar: 'border-l-brand-600', text: 'text-brand-700' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const remove = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  const notify = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(() => remove(id), 3200);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="fixed top-4 right-4 z-[60] flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm">
        {toasts.map((t) => {
          const cfg = toneConfig[t.tone];
          const Icon = cfg.icon;
          return (
            <div key={t.id} role="status" className={`flex items-start gap-3 bg-white shadow-lg rounded-lg border border-slate-200 border-l-4 ${cfg.bar} p-3 pr-2`}>
              <span className={`mt-0.5 ${cfg.text}`}><Icon className="h-5 w-5" /></span>
              <p className="flex-1 text-sm text-slate-700 pt-0.5">{t.message}</p>
              <button onClick={() => remove(t.id)} aria-label="Dismiss" className="icon-btn !h-6 !w-6">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
