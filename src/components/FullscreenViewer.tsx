import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Printer,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PageItem, SourceDocument } from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';

interface FullscreenViewerProps {
  pages: PageItem[];
  sources: SourceDocument[];
  currentIndex: number;
  onChangeIndex: (index: number) => void;
  onRotatePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onPrintPage: (page: PageItem) => void;
  onClose: () => void;
}

export const FullscreenViewer: React.FC<FullscreenViewerProps> = ({
  pages,
  sources,
  currentIndex,
  onChangeIndex,
  onRotatePage,
  onDeletePage,
  onPrintPage,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [isRendering, setIsRendering] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const page = pages[currentIndex];
  const source = page ? sources.find((s) => s.id === page.sourceId) : undefined;

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && currentIndex > 0) onChangeIndex(currentIndex - 1);
      if (e.key === 'ArrowRight' && currentIndex < pages.length - 1) onChangeIndex(currentIndex + 1);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [currentIndex, pages.length, onChangeIndex, onClose]);

  useEffect(() => {
    if (!page || !source || !canvasRef.current) return;
    let cancelled = false;
    setIsRendering(true);
    setError(null);

    const baseWidth = Math.min(typeof window !== 'undefined' ? window.innerWidth - 32 : 800, 920);
    renderPageToCanvas(
      source,
      page.sourcePageIndex,
      page.rotation,
      canvasRef.current,
      baseWidth * zoom,
      2400
    )
      .then(() => {
        if (!cancelled) setIsRendering(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setIsRendering(false);
          setError(err instanceof Error ? err.message : 'Seite konnte nicht gerendert werden.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [page, source, zoom]);

  if (!page) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0B0E14] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Vollbild-PDF-Ansicht"
    >
      {/* Top Bar */}
      <header className="pt-safe bg-[#131822]/95 border-b border-slate-800 shrink-0 overflow-visible">
        <div className="px-3 sm:px-6 flex min-h-[56px] items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
          <X className="h-5 w-5" />
          <span>Schließen</span>
        </button>

        <div className="text-center min-w-0">
          <div className="text-sm font-semibold font-mono tabular-nums">
            Seite {currentIndex + 1} / {pages.length}
          </div>
          <div className="text-[11px] text-slate-400 truncate max-w-[160px] sm:max-w-xs">
            {page.origin === 'scan' ? 'Kamera-Scan' : page.sourceName}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRotatePage(page.id)}
            aria-label="Seite um 90 Grad drehen"
            title="Um 90° drehen"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-200 hover:bg-slate-800"
          >
            <RotateCw className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              const nextIdx = currentIndex >= pages.length - 1 ? Math.max(0, currentIndex - 1) : currentIndex;
              onDeletePage(page.id);
              if (pages.length <= 1) {
                onClose();
              } else {
                onChangeIndex(nextIdx);
              }
            }}
            aria-label="Seite löschen"
            title="Seite löschen"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-red-400 hover:bg-red-950/60"
          >
            <Trash2 className="h-5 w-5" />
          </button>
          </div>
        </div>
      </header>

      {/* Scrollable Page Canvas Area */}
      <div className="flex-1 min-h-0 overflow-auto p-4 sm:p-8 flex items-center justify-center">
        {error ? (
          <p className="text-sm text-red-400 text-center">{error}</p>
        ) : (
          <canvas
            ref={canvasRef}
            style={{
              width: zoom === 1 ? 'auto' : `${zoom * 100}%`,
              maxWidth: zoom === 1 ? '100%' : 'none',
              maxHeight: zoom === 1 ? '100%' : 'none',
            }}
            className={`rounded shadow-2xl bg-white transition-opacity duration-150 ${
              isRendering ? 'opacity-60' : 'opacity-100'
            }`}
          />
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div className="pb-safe bg-[#131822]/95 border-t border-slate-800 px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => onChangeIndex(currentIndex - 1)}
            aria-label="Vorherige Seite"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-white disabled:opacity-30"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={currentIndex >= pages.length - 1}
            onClick={() => onChangeIndex(currentIndex + 1)}
            aria-label="Nächste Seite"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-white disabled:opacity-30"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onPrintPage(page)}
          aria-label="Aktuelle Seite drucken"
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3 text-xs sm:text-sm font-medium text-slate-100 hover:bg-slate-700"
        >
          <Printer className="h-4 w-4" />
          <span className="hidden sm:inline">Drucken</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            aria-label="Verkleinern"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-h-[44px] px-2.5 rounded-xl bg-slate-800 text-xs font-mono tabular-nums text-slate-200 hover:bg-slate-700"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
            aria-label="Vergrößern"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
