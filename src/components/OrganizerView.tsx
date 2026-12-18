import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  CheckSquare,
  Download,
  FilePlus2,
  ImagePlus,
  Printer,
  RotateCw,
  Scissors,
  Square,
  Trash2,
} from 'lucide-react';
import type { PageItem, SourceDocument } from '../types/pdf';
import { formatBytes } from '../utils/pdfEngine';
import { PageThumbnailCard } from './PageThumbnailCard';

interface OrganizerViewProps {
  projectTitle: string;
  onChangeTitle: (title: string) => void;
  pages: PageItem[];
  sources: SourceDocument[];
  onAddPdf: () => void;
  onTriggerCameraScan: () => void;
  onTriggerGalleryImport: () => void;
  onOpenViewer: (index: number) => void;
  onRotatePage: (id: string) => void;
  onDuplicatePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onMovePage: (fromIndex: number, toIndex: number) => void;
  onToggleSelectPage: (id: string) => void;
  onSelectAllToggle: () => void;
  onRotateSelected: () => void;
  onDeleteSelected: () => void;
  onExportAll: () => void;
  onExportSelected: () => void;
  onPrintPages: (targetPages: PageItem[]) => void;
  onSaveDraft: () => void;
  onClearWorkspace: () => void;
}

export const OrganizerView: React.FC<OrganizerViewProps> = ({
  projectTitle,
  onChangeTitle,
  pages,
  sources,
  onAddPdf,
  onTriggerCameraScan,
  onTriggerGalleryImport,
  onOpenViewer,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onToggleSelectPage,
  onSelectAllToggle,
  onRotateSelected,
  onDeleteSelected,
  onExportAll,
  onExportSelected,
  onPrintPages,
  onSaveDraft,
  onClearWorkspace,
}) => {
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const selectedCount = useMemo(() => pages.filter((p) => p.selected).length, [pages]);
  const totalBytes = useMemo(
    () => sources.reduce((acc, src) => acc + src.byteSize, 0),
    [sources]
  );

  const handleDragEnd = () => {
    if (
      dragFromIndex !== null &&
      dragOverIndex !== null &&
      dragFromIndex !== dragOverIndex
    ) {
      onMovePage(dragFromIndex, dragOverIndex);
    }
    setDragFromIndex(null);
    setDragOverIndex(null);
  };

  if (pages.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 pt-8 pb-28 md:pb-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-10 text-center dark:border-slate-800 dark:bg-[#131822]">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            Seiten-Organisator ist leer
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Laden Sie eine oder mehrere PDF-Dateien oder starten Sie direkt einen Kamera-Scan, um Seiten zu sortieren, zu drehen oder neu zusammenzustellen.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddPdf}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>PDF-Dateien laden</span>
            </button>
            <button
              type="button"
              onClick={onTriggerCameraScan}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors"
            >
              <Camera className="h-4 w-4" />
              <span>Kamera-Scan starten</span>
            </button>
            <button
              type="button"
              onClick={onTriggerGalleryImport}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ImagePlus className="h-4 w-4" />
              <span>Bild importieren</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allSelected = selectedCount > 0 && selectedCount === pages.length;

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 pt-4 pb-28 md:pb-14">
      {/* Workspace Header & Primary Export Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <label htmlFor="project-title-input" className="sr-only">
            Projektname
          </label>
          <input
            id="project-title-input"
            type="text"
            value={projectTitle}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Projektname eingeben"
            className="w-full max-w-md bg-transparent text-lg sm:text-xl font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-600/40 rounded-lg px-1 -ml-1 py-0.5"
          />
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>
              {pages.length} {pages.length === 1 ? 'Seite' : 'Seiten'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {sources.length} {sources.length === 1 ? 'Quelle' : 'Quellen'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(totalBytes)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSaveDraft}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="h-4 w-4" />
            <span>Entwurf sichern</span>
          </button>

          <button
            type="button"
            onClick={() => onPrintPages(pages)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
            <span>Drucken</span>
          </button>

          <button
            type="button"
            onClick={onExportAll}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>PDF exportieren</span>
          </button>
        </div>
      </div>

      {/* Add More Sources & Selection Toolbar */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddPdf}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-4 w-4 text-red-600 dark:text-red-400" />
            <span>+ PDF</span>
          </button>
          <button
            type="button"
            onClick={onTriggerCameraScan}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Camera className="h-4 w-4" />
            <span>+ Kamera-Scan</span>
          </button>
          <button
            type="button"
            onClick={onTriggerGalleryImport}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-4 w-4" />
            <span>+ Bild</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectAllToggle}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {allSelected ? (
              <CheckSquare className="h-4 w-4 text-red-600 dark:text-red-400" />
            ) : (
              <Square className="h-4 w-4 text-slate-400" />
            )}
            <span>{allSelected ? 'Auswahl aufheben' : 'Alle auswählen'}</span>
          </button>

          <button
            type="button"
            onClick={onClearWorkspace}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 transition-colors whitespace-nowrap shrink-0"
          >
            <span>Leeren</span>
          </button>
        </div>
      </div>

      {/* Contextual Selection Action Strip (Extract / Split, Batch Rotate, Batch Delete) */}
      {selectedCount > 0 && (
        <div
          role="region"
          aria-label="Aktionen für ausgewählte Seiten"
          className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50/70 p-3.5 dark:border-red-900/60 dark:bg-red-950/30"
        >
          <span className="text-sm font-semibold text-slate-900 dark:text-white font-mono tabular-nums">
            {selectedCount} {selectedCount === 1 ? 'Seite' : 'Seiten'} markiert
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportSelected}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="h-4 w-4" />
              <span>Auswahl als PDF extrahieren</span>
            </button>
            <button
              type="button"
              onClick={() => onPrintPages(pages.filter((p) => p.selected))}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" />
              <span>Drucken</span>
            </button>
            <button
              type="button"
              onClick={onRotateSelected}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCw className="h-4 w-4" />
              <span>90° drehen</span>
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-4 w-4" />
              <span>Löschen</span>
            </button>
          </div>
        </div>
      )}

      {/* Thumbnail Grid */}
      <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
        {pages.map((page, index) => (
          <PageThumbnailCard
            key={page.id}
            page={page}
            index={index}
            totalPages={pages.length}
            source={sourceMap.get(page.sourceId)}
            isDragging={dragFromIndex === index}
            isDropTarget={dragOverIndex === index && dragFromIndex !== index}
            onToggleSelect={onToggleSelectPage}
            onOpenViewer={onOpenViewer}
            onRotate={onRotatePage}
            onDuplicate={onDuplicatePage}
            onDelete={onDeletePage}
            onMove={onMovePage}
            onDragStartIndex={(idx) => setDragFromIndex(idx)}
            onDragEnterIndex={(idx) => setDragOverIndex(idx)}
            onDragEnd={handleDragEnd}
          />
        ))}
      </div>

      {/* Bottom Thumb-Zone Export CTA (useful after scrolling through pages on mobile) */}
      <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5">
        {selectedCount > 0 && (
          <button
            type="button"
            onClick={onExportSelected}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#131822] dark:text-white dark:hover:bg-slate-800 transition-colors"
          >
            <Scissors className="h-4 w-4" />
            <span>Markierte extrahieren ({selectedCount})</span>
          </button>
        )}
        <button
          type="button"
          onClick={onExportAll}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-6 py-3 text-sm font-semibold text-white hover:bg-red-700 active:scale-[0.99] transition-all"
        >
          <Download className="h-4 w-4" />
          <span>Gesamtes PDF exportieren ({pages.length} {pages.length === 1 ? 'Seite' : 'Seiten'})</span>
        </button>
      </div>
    </div>
  );
};
