import React from 'react';
import {
  Camera,
  ChevronRight,
  FilePlus2,
  Files,
  FolderOpen,
  ImagePlus,
  PenTool,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { SavedDraft } from '../types/pdf';
import { formatBytes } from '../utils/pdfEngine';

interface HomeViewProps {
  onOpenPdfPicker: (mergeMode: boolean) => void;
  onTriggerCameraScan: () => void;
  onTriggerGalleryImport: () => void;
  onOpenDrafts: () => void;
  onResumeActiveWorkspace: () => void;
  activePageCount: number;
  activeTitle: string;
  drafts: SavedDraft[];
  onLoadDraft: (draft: SavedDraft) => void;
  onDeleteDraft: (id: string) => void;
  signaturesCount: number;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onOpenPdfPicker,
  onTriggerCameraScan,
  onTriggerGalleryImport,
  onOpenDrafts,
  onResumeActiveWorkspace,
  activePageCount,
  activeTitle,
  drafts,
  onLoadDraft,
  onDeleteDraft,
  signaturesCount,
}) => {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-5 pb-28 md:pb-12">
      {/* Editorial Hero */}
      <section className="max-w-3xl">
        <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          PDFs lokal lesen, organisieren &amp; scannen.
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Alle Dokumente bleiben zu 100 % auf Ihrem Gerät. Keine Server, keine Uploads, voll einsatzbereit ohne Internet.
        </p>
      </section>

      {/* Active Session Resume Strip if workspace already has pages */}
      {activePageCount > 0 && (
        <div className="mt-6">
          <button
            type="button"
            onClick={onResumeActiveWorkspace}
            className="w-full flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-[#131822] dark:hover:border-slate-700"
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-red-600 dark:text-red-400">
                Aktives Projekt fortsetzen
              </div>
              <div className="mt-0.5 text-base font-semibold text-slate-900 dark:text-white truncate">
                {activeTitle}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {activePageCount} {activePageCount === 1 ? 'Seite' : 'Seiten'} geladen
              </div>
            </div>
            <div className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 shrink-0 px-4 text-sm font-semibold">
              Öffnen
            </div>
          </button>
        </div>
      )}

      {/* 4 Primary Quick Action Tiles */}
      <section aria-label="Schnellaktionen" className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Tile 1: PDF öffnen */}
        <button
          type="button"
          onClick={() => onOpenPdfPicker(false)}
          className="group flex min-h-[124px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-red-500/50 active:scale-[0.99] dark:border-slate-800 dark:bg-[#131822] dark:hover:border-red-500/50"
        >
          <div className="flex items-center justify-between w-full">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-600 text-white">
              <FolderOpen className="h-5 w-5" />
            </span>
            <ChevronRight className="h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">PDF öffnen</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Dateien oder iCloud Drive lokal laden
            </p>
          </div>
        </button>

        {/* Tile 2: Kamera-Scan */}
        <button
          type="button"
          onClick={onTriggerCameraScan}
          className="group flex min-h-[124px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-slate-400 active:scale-[0.99] dark:border-slate-800 dark:bg-[#131822] dark:hover:border-slate-600"
        >
          <div className="flex items-center justify-between w-full">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
              <Camera className="h-5 w-5" />
            </span>
            <ChevronRight className="h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Kamera-Scan</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Dokument fotografieren &amp; optimieren
            </p>
          </div>
        </button>

        {/* Tile 3: PDFs verbinden */}
        <button
          type="button"
          onClick={() => onOpenPdfPicker(true)}
          className="group flex min-h-[124px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-slate-400 active:scale-[0.99] dark:border-slate-800 dark:bg-[#131822] dark:hover:border-slate-600"
        >
          <div className="flex items-center justify-between w-full">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white">
              <Files className="h-5 w-5" />
            </span>
            <ChevronRight className="h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">PDFs verbinden</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Mehrere PDFs direkt zusammenführen
            </p>
          </div>
        </button>

        {/* Tile 4: Letzte Entwürfe / Unterschriften */}
        <button
          type="button"
          onClick={onOpenDrafts}
          className="group flex min-h-[124px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-slate-400 active:scale-[0.99] dark:border-slate-800 dark:bg-[#131822] dark:hover:border-slate-600"
        >
          <div className="flex items-center justify-between w-full">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white">
              <PenTool className="h-5 w-5" />
            </span>
            <ChevronRight className="h-5 w-5 text-slate-400 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Entwürfe &amp; Unterschriften
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {drafts.length} {drafts.length === 1 ? 'Entwurf' : 'Entwürfe'} · {signaturesCount}{' '}
              {signaturesCount === 1 ? 'Signatur' : 'Signaturen'}
            </p>
          </div>
        </button>
      </section>

      {/* Secondary Action Row: Image Import from Gallery */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onTriggerGalleryImport}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-[#131822] dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ImagePlus className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          <span>Foto aus Mediathek als PDF-Seite importieren</span>
        </button>
      </div>

      {/* Recent Local Drafts */}
      <section className="mt-10">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Letzte lokale Entwürfe
          </h2>
          {drafts.length > 0 && (
            <button
              type="button"
              onClick={onOpenDrafts}
              className="min-h-[44px] px-2 text-xs font-semibold text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            >
              Alle anzeigen
            </button>
          )}
        </div>

        {drafts.length === 0 ? (
          <div className="py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/70 dark:border-slate-800/70">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Noch keine Entwürfe gespeichert
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Öffnen Sie ein PDF oder erstellen Sie einen Kamera-Scan, um im Organisator zu arbeiten.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenPdfPicker(false)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 shrink-0"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>Erstes PDF laden</span>
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {drafts.slice(0, 4).map((draft) => (
              <li
                key={draft.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <button
                  type="button"
                  onClick={() => onLoadDraft(draft)}
                  className="flex min-h-[44px] flex-1 flex-col justify-center text-left min-w-0 pr-2"
                >
                  <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {draft.title}
                  </span>
                  <span className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {draft.pageCount} {draft.pageCount === 1 ? 'Seite' : 'Seiten'} ·{' '}
                    {formatBytes(draft.totalBytes)} ·{' '}
                    {new Date(draft.updatedAt).toLocaleDateString('de-DE', {
                      day: '2-digit',
                      month: '2-digit',
                      year: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteDraft(draft.id)}
                  aria-label={`Entwurf ${draft.title} löschen`}
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Privacy Notice */}
      <footer className="mt-8 flex items-start gap-3 text-xs text-slate-500 dark:text-slate-400">
        <ShieldCheck className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500 mt-0.5" />
        <p className="leading-relaxed">
          Datenschutz durch lokale Verarbeitung: Sämtliche PDF-Operationen, Bildfilter und Speicherungen finden ausschließlich im Arbeitsspeicher und lokalen Speicher Ihres Browsers statt.
        </p>
      </footer>
    </div>
  );
};
