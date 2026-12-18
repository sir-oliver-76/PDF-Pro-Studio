import React, { useState } from 'react';
import { Download, Printer, Share, X } from 'lucide-react';
import type { PageItem, SourceDocument } from '../types/pdf';
import { exportPagesToPdf, shareOrDownloadPdf } from '../utils/pdfEngine';

interface ExportModalProps {
  defaultFilename: string;
  pagesToExport: PageItem[];
  sources: SourceDocument[];
  isSubset: boolean;
  onPrint: () => void;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  defaultFilename,
  pagesToExport,
  sources,
  isSubset,
  onPrint,
  onClose,
  onSuccess,
}) => {
  const [filename, setFilename] = useState(
    defaultFilename.replace(/\.pdf$/i, '') || 'Dokument'
  );
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const supportsWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isExporting) return;

    try {
      setIsExporting(true);
      setError(null);
      const pdfBytes = await exportPagesToPdf(pagesToExport, sources);
      const result = await shareOrDownloadPdf(pdfBytes, filename);
      onSuccess(
        result === 'shared'
          ? 'PDF wurde zum Teilen bereitgestellt.'
          : 'PDF wurde lokal gespeichert.'
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF-Export fehlgeschlagen.');
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <form
        onSubmit={handleExport}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 pb-8 sm:pb-6 shadow-2xl dark:bg-[#131822] border-t sm:border border-slate-200 dark:border-slate-800"
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">
              {isSubset ? 'Auswahl als PDF exportieren' : 'PDF exportieren'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {pagesToExport.length} {pagesToExport.length === 1 ? 'Seite' : 'Seiten'} · 100 % lokal erstellt
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Export schließen"
            className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5">
          <label
            htmlFor="export-filename-input"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Dateiname
          </label>
          <div className="mt-1.5 flex items-center rounded-xl border border-slate-300 bg-slate-50 px-3 focus-within:border-red-600 focus-within:ring-2 focus-within:ring-red-600/20 dark:border-slate-700 dark:bg-slate-900">
            <input
              id="export-filename-input"
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="Dokument"
              autoFocus
              className="min-h-[44px] w-full bg-transparent text-sm font-medium text-slate-900 dark:text-white focus:outline-none"
            />
            <span className="text-xs font-mono text-slate-400 pl-2 shrink-0">.pdf</span>
          </div>
        </div>

        {error && (
          <p className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onPrint();
            }}
            className="inline-flex min-h-[48px] sm:flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" />
            <span>Drucken</span>
          </button>
          <button
            type="submit"
            disabled={isExporting}
            className="inline-flex min-h-[48px] sm:flex-[2] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 active:scale-[0.99] transition-all"
          >
            {supportsWebShare ? <Share className="h-4 w-4" /> : <Download className="h-4 w-4" />}
            <span>
              {isExporting
                ? 'PDF wird erzeugt…'
                : supportsWebShare
                ? 'Erstellen & Teilen'
                : 'PDF herunterladen'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
