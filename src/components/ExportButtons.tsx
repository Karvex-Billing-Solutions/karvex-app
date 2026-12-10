import { FileSpreadsheet, FileText } from 'lucide-react';
import { useStore } from '@/store/StoreContext';
import { useToast } from '@/components/Toast';
import { exportExcel, exportPdf, type ExportDoc } from '@/lib/exporter';

interface ExportButtonsProps {
  /** Builds the document from whatever the page is currently showing (filters included). */
  build: () => ExportDoc;
}

/** Excel + PDF export buttons, shared by every page. */
export default function ExportButtons({ build }: ExportButtonsProps) {
  const { company } = useStore();
  const { notify } = useToast();

  const run = (kind: 'Excel' | 'PDF') => {
    try {
      const doc = build();
      if (kind === 'Excel') {
        exportExcel(doc, company.name);
        notify(`${doc.title} exported to Excel`);
      } else {
        exportPdf(doc, company.name);
        notify(`${doc.title} ready — choose "Save as PDF" in the print window`, 'info');
      }
    } catch {
      notify(`Could not export to ${kind}`, 'error');
    }
  };

  return (
    <div className="flex items-center gap-1.5 no-print">
      <button type="button" onClick={() => run('Excel')} className="btn btn-secondary">
        <FileSpreadsheet className="h-4 w-4" /> Excel
      </button>
      <button type="button" onClick={() => run('PDF')} className="btn btn-secondary">
        <FileText className="h-4 w-4" /> PDF
      </button>
    </div>
  );
}
