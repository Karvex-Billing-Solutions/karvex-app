import { friendlyError } from '@/lib/api';

/** Inline loading / error row in the existing card style, with a retry button. */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-md">
      <span>{friendlyError(error).message}</span>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>Try again</button>
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="px-4 py-8 text-center text-sm text-slate-500">{label}</div>;
}
