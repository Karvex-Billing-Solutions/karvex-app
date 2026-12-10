import { useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { useBusiness } from '@/store/session';
import { useToast } from '@/components/toast-context';
import { exportExcel, exportPdf, type ExportDoc } from '@/lib/exporter';
import { friendlyError } from '@/lib/api';

interface ExportButtonsProps {
  /** Builds the document from what the page is showing (filters included). May fetch every page from the server. */
  build: () => ExportDoc | Promise<ExportDoc>;
}

/** Excel + PDF export buttons, shared by every page. */
export default function ExportButtons({ build }: ExportButtonsProps) {
  const { company } = useBusiness();
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  const run = async (kind: 'Excel' | 'PDF') => {
    if (busy) return;
    setBusy(true);
    try {
      const doc = await build();
      if (kind === 'Excel') {
        exportExcel(doc, company.name);
        notify(`${doc.title} exported to Excel`);
      } else {
        exportPdf(doc, company.name);
        notify(`${doc.title} ready — choose "Save as PDF" in the print window`, 'info');
      }
    } catch (e) {
      notify(`Could not export to ${kind}: ${friendlyError(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-1.5 no-print">
      <button type="button" disabled={busy} onClick={() => run('Excel')} className="btn btn-secondary">
        <FileSpreadsheet className="h-4 w-4" /> Excel
      </button>
      <button type="button" disabled={busy} onClick={() => run('PDF')} className="btn btn-secondary">
        <FileText className="h-4 w-4" /> PDF
      </button>
    </div>
  );
}
