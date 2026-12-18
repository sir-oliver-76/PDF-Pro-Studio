import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CopyPlus,
  GripVertical,
  Maximize2,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { PageItem, SourceDocument } from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';

interface PageThumbnailCardProps {
  page: PageItem;
  index: number;
  totalPages: number;
  source: SourceDocument | undefined;
  isDragging: boolean;
  isDropTarget: boolean;
  onToggleSelect: (id: string) => void;
  onOpenViewer: (index: number) => void;
  onRotate: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onDragStartIndex: (index: number) => void;
  onDragEnterIndex: (index: number) => void;
  onDragEnd: () => void;
}

export const PageThumbnailCard: React.FC<PageThumbnailCardProps> = ({
  page,
  index,
  totalPages,
  source,
  isDragging,
  isDropTarget,
  onToggleSelect,
  onOpenViewer,
  onRotate,
  onDuplicate,
  onDelete,
  onMove,
  onDragStartIndex,
  onDragEnterIndex,
  onDragEnd,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(true);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible || !source || !canvasRef.current) return;
    let cancelled = false;
    setIsRendering(true);
    setRenderError(null);

    renderPageToCanvas(source, page.sourcePageIndex, page.rotation, canvasRef.current, 320, 720)
      .then(() => {
        if (!cancelled) setIsRendering(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setIsRendering(false);
          setRenderError(err instanceof Error ? err.message : 'Vorschau fehlgeschlagen');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isVisible, source, page.sourcePageIndex, page.rotation]);

  return (
    <div
      ref={cardRef}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        onDragStartIndex(index);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        onDragEnterIndex(index);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDragEnd();
      }}
      onDragEnd={onDragEnd}
      className={`group flex flex-col rounded-2xl border transition-all bg-white dark:bg-[#131822] overflow-hidden ${
        page.selected
          ? 'border-red-600 ring-2 ring-red-600/20 dark:border-red-500 dark:ring-red-500/20'
          : isDropTarget
          ? 'border-slate-900 dark:border-white'
          : 'border-slate-200 dark:border-slate-800'
      } ${isDragging ? 'opacity-50 scale-[0.98]' : 'opacity-100'}`}
    >
      {/* Top Bar: Checkbox (44x44) + Page Index + Delete (44x44) */}
      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 px-0.5">
        <button
          type="button"
          onClick={() => onToggleSelect(page.id)}
          aria-pressed={page.selected}
          aria-label={`Seite ${index + 1} auswählen`}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center"
        >
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
              page.selected
                ? 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500'
                : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
            }`}
          >
            {page.selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
        </button>

        <div className="flex items-center gap-1 min-w-0">
          <GripVertical
            className="hidden sm:block h-3.5 w-3.5 text-slate-400 cursor-grab shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold font-mono tabular-nums text-slate-700 dark:text-slate-200 truncate">
            S. {index + 1}
          </span>
          {page.rotation !== 0 && (
            <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
              · {page.rotation}°
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onDelete(page.id)}
          aria-label={`Seite ${index + 1} löschen`}
          title="Seite löschen"
          className="flex min-h-[44px] min-w-[44px] items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Thumbnail Canvas Tap Area -> Opens Fullscreen Viewer */}
      <button
        type="button"
        onClick={() => onOpenViewer(index)}
        aria-label={`Seite ${index + 1} im Vollbild öffnen`}
        className="relative flex aspect-[3/4] w-full items-center justify-center bg-slate-100/80 dark:bg-[#0E131B] p-2.5 overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-600"
      >
        {renderError ? (
          <div className="px-2 text-center text-xs text-red-600 dark:text-red-400">
            {renderError}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className={`max-h-full max-w-full rounded-sm shadow-sm transition-opacity duration-150 ${
              isRendering ? 'opacity-40' : 'opacity-100'
            }`}
          />
        )}
        <span className="pointer-events-none absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900/70 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-3.5 w-3.5" />
        </span>
      </button>

      {/* Source label */}
      <div className="px-2.5 py-1 text-[11px] text-slate-500 dark:text-slate-400 truncate border-t border-slate-100 dark:border-slate-800/70">
        {page.origin === 'scan' ? 'Kamera-Scan' : page.sourceName}
      </div>

      {/* Bottom Touch Action Bar: 4 buttons >= 44px height */}
      <div className="grid grid-cols-4 border-t border-slate-100 dark:border-slate-800/80 divide-x divide-slate-100 dark:divide-slate-800/80">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(index, index - 1)}
          aria-label={`Seite ${index + 1} nach vorne verschieben`}
          title="Nach vorne"
          className="flex min-h-[44px] items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800/70 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={index === totalPages - 1}
          onClick={() => onMove(index, index + 1)}
          aria-label={`Seite ${index + 1} nach hinten verschieben`}
          title="Nach hinten"
          className="flex min-h-[44px] items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none dark:text-slate-300 dark:hover:bg-slate-800/70 transition-colors"
        >
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onRotate(page.id)}
          aria-label={`Seite ${index + 1} um 90 Grad drehen`}
          title="Um 90° drehen"
          className="flex min-h-[44px] items-center justify-center text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70 transition-colors"
        >
          <RotateCw className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onDuplicate(page.id)}
          aria-label={`Seite ${index + 1} duplizieren`}
          title="Duplizieren"
          className="flex min-h-[44px] items-center justify-center text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/70 transition-colors"
        >
          <CopyPlus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
