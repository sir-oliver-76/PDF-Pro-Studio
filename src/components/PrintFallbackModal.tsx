import React, { useState } from 'react';
import { Printer, Share, X } from 'lucide-react';
import type { PageItem, SourceDocument } from '../types/pdf';
import { exportPagesToPdf, shareOrDownloadPdf } from '../utils/pdfEngine';

interface PrintFallbackModalProps {
  pages: PageItem[];
  sources: SourceDocument[];
  filename: string;
  onRetryBrowserPrint: () => void;
  onClose: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const PrintFallbackModal: React.FC<PrintFallbackModalProps> = ({
  pages,
  sources,
  filename,
  onRetryBrowserPrint,
  onClose,
  onToast,
}) => {
  const [isExporting, setIsExporting] = useState(false);

  const handleShareForAirPrint = async () => {
    if (isExporting) return;
    try {
      setIsExporting(true);
      const pdfBytes = await exportPagesToPdf(pages, sources);
      await shareOrDownloadPdf(pdfBytes, filename);
      onToast('PDF bereit – wählen Sie im Teilen-Menü „Drucken“ (AirPrint).');
      onClose();
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'PDF konnte nicht für den Druck vorbereitet werden.',
        true
      );
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-fallback-title"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 pb-8 sm:pb-6 shadow-2xl dark:bg-[#131822] border-t sm:border border-slate-200 dark:border-slate-800">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="print-fallback-title" className="text-lg font-bold text-slate-900 dark:text-white">
              Über AirPrint / Teilen-Menü drucken
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {pages.length} {pages.length === 1 ? 'Seite' : 'Seiten'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Im iOS-Teilen-Menü <strong>„Drucken“</strong> (AirPrint) wählen, um das PDF direkt auf Ihrem Drucker auszugeben.
        </p>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleShareForAirPrint}
            disabled={isExporting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 active:scale-[0.99] transition-all"
          >
            <Share className="h-4 w-4" />
            <span>
              {isExporting ? 'PDF wird erstellt…' : 'PDF teilen & „Drucken“ (AirPrint) wählen'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onRetryBrowserPrint();
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            <span>System-Druckdialog erneut öffnen</span>
          </button>
        </div>
      </div>
    </div>
  );
};
