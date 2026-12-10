import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PagerProps {
  page: number;
  size: number;
  count: number;
  onPage: (page: number) => void;
  loading?: boolean;
}

/** Previous / next controls under a server-paged table. Hidden when everything fits on one page. */
export default function Pager({ page, size, count, onPage, loading }: PagerProps) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (count <= size && page === 0) return null;
  const first = count === 0 ? 0 : page * size + 1;
  const last = Math.min(count, (page + 1) * size);
  return (
    <div className="no-print flex items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-100 text-xs text-slate-600">
      <span>{first}–{last} of {count}{loading ? ' · loading…' : ''}</span>
      <div className="flex items-center gap-1.5">
        <button type="button" className="btn btn-secondary !px-2 !py-1" disabled={page <= 0 || loading} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span>Page {page + 1} of {pages}</span>
        <button type="button" className="btn btn-secondary !px-2 !py-1" disabled={page >= pages - 1 || loading} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
