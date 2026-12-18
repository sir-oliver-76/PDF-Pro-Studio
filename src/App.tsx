import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { BottomNav } from './components/BottomNav';
import { HomeView } from './components/HomeView';
import { OrganizerView } from './components/OrganizerView';
import { DraftsAndSignaturesView } from './components/DraftsAndSignaturesView';
import { ScannerModal } from './components/ScannerModal';
import { FullscreenViewer } from './components/FullscreenViewer';
import { ExportModal } from './components/ExportModal';
import { PrintFallbackModal } from './components/PrintFallbackModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type {
  AppView,
  PageItem,
  PageRotation,
  SavedDraft,
  SavedSignature,
  SourceDocument,
} from './types/pdf';
import {
  createPdfFromJpegBytes,
  loadPdfSource,
  releaseAllPdfProxies,
} from './utils/pdfEngine';
import { isIOSStandalonePWA, renderPagesForPrint } from './utils/printEngine';
import {
  deleteDraft,
  listDrafts,
  loadSignatures,
  loadStoredTheme,
  saveDraft,
  saveSignatures,
  saveStoredTheme,
  type ThemeMode,
} from './utils/storage';

function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const isOnline = useOnlineStatus();

  const [theme, setTheme] = useState<ThemeMode>(() => loadStoredTheme());
  const [activeView, setActiveView] = useState<AppView>('home');

  const [activeDraftId, setActiveDraftId] = useState<string>(() => createLocalId('draft'));
  const [projectTitle, setProjectTitle] = useState<string>('Neues PDF-Projekt');
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);

  const [drafts, setDrafts] = useState<SavedDraft[]>([]);
  const [signatures, setSignatures] = useState<SavedSignature[]>(() => loadSignatures());

  const [scannerQueue, setScannerQueue] = useState<File[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [exportState, setExportState] = useState<{
    open: boolean;
    subsetOnly: boolean;
  }>({ open: false, subsetOnly: false });

  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string>('PDF wird lokal verarbeitet…');
  const [printImages, setPrintImages] = useState<string[]>([]);
  const [printFallback, setPrintFallback] = useState<{
    open: boolean;
    pages: PageItem[];
    filename: string;
  }>({ open: false, pages: [], filename: 'Dokument' });
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);

  const printContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveStoredTheme(theme);
  }, [theme]);

  useEffect(() => {
    listDrafts().then(setDrafts);
  }, []);

  useEffect(() => {
    return () => {
      releaseAllPdfProxies();
    };
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleOpenPdfPicker = (_mergeMode: boolean) => {
    pdfInputRef.current?.click();
  };

  const handleTriggerCameraScan = () => {
    cameraInputRef.current?.click();
  };

  const handleTriggerGalleryImport = () => {
    galleryInputRef.current?.click();
  };

  const handlePdfFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setBusyLabel('PDF wird lokal verarbeitet…');
    setIsBusy(true);
    try {
      const addedSources: SourceDocument[] = [];
      const addedPages: PageItem[] = [];
      const errors: string[] = [];

      for (const file of files) {
        try {
          const { source, pages: loadedPages } = await loadPdfSource(file);
          addedSources.push(source);
          addedPages.push(...loadedPages);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : `Fehler bei ${file.name}`);
        }
      }

      if (addedPages.length > 0) {
        const hadNoPages = pages.length === 0;
        if (hadNoPages && addedSources.length === 1) {
          setProjectTitle(addedSources[0].name.replace(/\.pdf$/i, ''));
        } else if (hadNoPages && addedSources.length > 1) {
          setProjectTitle(`Verbunden (${addedSources.length} PDFs)`);
        }
        setSources((prev) => [...prev, ...addedSources]);
        setPages((prev) => [...prev, ...addedPages]);
        setActiveView('organizer');
        showToast(
          `${addedPages.length} ${addedPages.length === 1 ? 'Seite' : 'Seiten'} lokal geladen.`
        );
      }

      if (errors.length > 0) {
        showToast(errors[0], true);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleImageFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';
    setScannerQueue((prev) => [...prev, ...files]);
  };

  const handleAttachScannedPage = async (jpegBytes: Uint8Array, title: string) => {
    const { source, page } = await createPdfFromJpegBytes(jpegBytes, title);
    if (pages.length === 0 && projectTitle === 'Neues PDF-Projekt') {
      setProjectTitle(title);
    }
    setSources((prev) => [...prev, source]);
    setPages((prev) => [...prev, page]);
    setScannerQueue((prev) => prev.slice(1));
    setActiveView('organizer');
    showToast('Scan-Seite zum Projekt hinzugefügt.');
  };

  const handleRotatePage = (id: string) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, rotation: ((p.rotation + 90) % 360) as PageRotation } : p
      )
    );
  };

  const handleDuplicatePage = (id: string) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return prev;
      const copy: PageItem = {
        ...prev[idx],
        id: createLocalId('pg'),
        selected: false,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    showToast('Seite dupliziert.');
  };

  const handleDeletePage = (id: string) => {
    setPages((prev) => prev.filter((p) => p.id !== id));
  };

  const handleMovePage = (fromIndex: number, toIndex: number) => {
    setPages((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleToggleSelectPage = (id: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const handleSelectAllToggle = () => {
    const allSelected = pages.length > 0 && pages.every((p) => p.selected);
    setPages((prev) => prev.map((p) => ({ ...p, selected: !allSelected })));
  };

  const handleRotateSelected = () => {
    setPages((prev) =>
      prev.map((p) =>
        p.selected
          ? { ...p, rotation: ((p.rotation + 90) % 360) as PageRotation }
          : p
      )
    );
  };

  const handleDeleteSelected = () => {
    setPages((prev) => prev.filter((p) => !p.selected));
  };

  const handleClearWorkspace = () => {
    releaseAllPdfProxies();
    setSources([]);
    setPages([]);
    setActiveDraftId(createLocalId('draft'));
    setProjectTitle('Neues PDF-Projekt');
    showToast('Arbeitsfläche geleert.');
  };

  const handleSaveDraft = async () => {
    if (pages.length === 0) return;
    const usedSourceIds = new Set(pages.map((p) => p.sourceId));
    const usedSources = sources.filter((s) => usedSourceIds.has(s.id));
    const totalBytes = usedSources.reduce((sum, s) => sum + s.byteSize, 0);

    const draft: SavedDraft = {
      id: activeDraftId,
      title: projectTitle.trim() || 'Unbenannter Entwurf',
      updatedAt: Date.now(),
      pageCount: pages.length,
      totalBytes,
      sources: usedSources,
      pages,
    };

    try {
      await saveDraft(draft);
      const updated = await listDrafts();
      setDrafts(updated);
      showToast('Entwurf offline auf dem Gerät gespeichert.');
    } catch {
      showToast('Entwurf konnte lokal nicht gespeichert werden.', true);
    }
  };

  const handleLoadDraft = (draft: SavedDraft) => {
    releaseAllPdfProxies();
    setActiveDraftId(draft.id);
    setProjectTitle(draft.title);
    setSources(draft.sources);
    setPages(draft.pages);
    setActiveView('organizer');
    showToast(`Entwurf „${draft.title}“ geladen.`);
  };

  const handleDeleteDraft = async (id: string) => {
    await deleteDraft(id);
    const updated = await listDrafts();
    setDrafts(updated);
    showToast('Entwurf entfernt.');
  };

  const handleSaveSignature = (label: string, dataUrl: string) => {
    const next: SavedSignature[] = [
      {
        id: createLocalId('sig'),
        label,
        dataUrl,
        createdAt: Date.now(),
      },
      ...signatures,
    ];
    setSignatures(next);
    saveSignatures(next);
    showToast('Unterschrift lokal gespeichert.');
  };

  const handleDeleteSignature = (id: string) => {
    const next = signatures.filter((s) => s.id !== id);
    setSignatures(next);
    saveSignatures(next);
  };

  const invokeBrowserPrint = useCallback(
    (targetPages: PageItem[], filenameHint: string) => {
      let beforePrintFired = false;
      const onBeforePrint = () => {
        beforePrintFired = true;
      };
      const onAfterPrint = () => {
        window.removeEventListener('beforeprint', onBeforePrint);
        window.removeEventListener('afterprint', onAfterPrint);
      };

      window.addEventListener('beforeprint', onBeforePrint);
      window.addEventListener('afterprint', onAfterPrint);

      try {
        window.print();
      } catch {
        window.removeEventListener('beforeprint', onBeforePrint);
        window.removeEventListener('afterprint', onAfterPrint);
        setPrintFallback({ open: true, pages: targetPages, filename: filenameHint });
        return;
      }

      window.setTimeout(() => {
        window.removeEventListener('beforeprint', onBeforePrint);
        if (!beforePrintFired) {
          window.removeEventListener('afterprint', onAfterPrint);
          setPrintFallback({ open: true, pages: targetPages, filename: filenameHint });
        }
      }, 450);
    },
    []
  );

  const handlePrintPages = useCallback(
    async (targetPages: PageItem[], filenameHint?: string) => {
      if (targetPages.length === 0) return;
      const name = filenameHint || projectTitle || 'Dokument';

      if (isIOSStandalonePWA()) {
        setPrintFallback({ open: true, pages: targetPages, filename: name });
        return;
      }

      setBusyLabel(`Druckseiten werden vorbereitet (1/${targetPages.length})…`);
      setIsBusy(true);
      try {
        const urls = await renderPagesForPrint(targetPages, sources, (cur, tot) => {
          setBusyLabel(`Druckseiten werden vorbereitet (${cur}/${tot})…`);
        });
        setPrintImages(urls);

        // Wait for React DOM commit and image decoding before calling window.print()
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const imgs = Array.from(printContainerRef.current?.querySelectorAll('img') || []);
        await Promise.all(
          imgs.map((img) =>
            typeof img.decode === 'function'
              ? img.decode().catch(() => undefined)
              : Promise.resolve()
          )
        );
        setIsBusy(false);
        invokeBrowserPrint(targetPages, name);
      } catch (err) {
        setIsBusy(false);
        showToast(
          err instanceof Error ? err.message : 'Druckvorbereitung fehlgeschlagen.',
          true
        );
      }
    },
    [invokeBrowserPrint, projectTitle, showToast, sources]
  );

  const pagesToExport = exportState.subsetOnly
    ? pages.filter((p) => p.selected)
    : pages;

  return (
    <>
      <div className="print:hidden min-h-dvh flex flex-col bg-[#F8F9FB] text-slate-900 dark:bg-[#0B0E14] dark:text-slate-100">
      {/* Hidden native file inputs for iOS Files/iCloud & Camera */}
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={handlePdfFilesSelected}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleImageFilesSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleImageFilesSelected}
        className="hidden"
      />

      <TopBar
        activeView={activeView}
        onNavigate={setActiveView}
        pageCount={pages.length}
        theme={theme}
        onToggleTheme={toggleTheme}
        isOnline={isOnline}
      />

      <main className="flex-1">
        {activeView === 'home' && (
          <HomeView
            onOpenPdfPicker={handleOpenPdfPicker}
            onTriggerCameraScan={handleTriggerCameraScan}
            onTriggerGalleryImport={handleTriggerGalleryImport}
            onOpenDrafts={() => setActiveView('drafts')}
            onResumeActiveWorkspace={() => setActiveView('organizer')}
            activePageCount={pages.length}
            activeTitle={projectTitle}
            drafts={drafts}
            onLoadDraft={handleLoadDraft}
            onDeleteDraft={handleDeleteDraft}
            signaturesCount={signatures.length}
          />
        )}

        {activeView === 'organizer' && (
          <OrganizerView
            projectTitle={projectTitle}
            onChangeTitle={setProjectTitle}
            pages={pages}
            sources={sources}
            onAddPdf={() => handleOpenPdfPicker(true)}
            onTriggerCameraScan={handleTriggerCameraScan}
            onTriggerGalleryImport={handleTriggerGalleryImport}
            onOpenViewer={(idx) => setViewerIndex(idx)}
            onRotatePage={handleRotatePage}
            onDuplicatePage={handleDuplicatePage}
            onDeletePage={handleDeletePage}
            onMovePage={handleMovePage}
            onToggleSelectPage={handleToggleSelectPage}
            onSelectAllToggle={handleSelectAllToggle}
            onRotateSelected={handleRotateSelected}
            onDeleteSelected={handleDeleteSelected}
            onExportAll={() => setExportState({ open: true, subsetOnly: false })}
            onExportSelected={() => setExportState({ open: true, subsetOnly: true })}
            onPrintPages={(target) => handlePrintPages(target)}
            onSaveDraft={handleSaveDraft}
            onClearWorkspace={handleClearWorkspace}
          />
        )}

        {activeView === 'drafts' && (
          <DraftsAndSignaturesView
            drafts={drafts}
            onLoadDraft={handleLoadDraft}
            onDeleteDraft={handleDeleteDraft}
            signatures={signatures}
            onSaveSignature={handleSaveSignature}
            onDeleteSignature={handleDeleteSignature}
          />
        )}
      </main>

      <BottomNav
        activeView={activeView}
        onNavigate={setActiveView}
        onTriggerCameraScan={handleTriggerCameraScan}
        pageCount={pages.length}
      />

      {/* Camera / Image Scanner Optimization Dialog */}
      {scannerQueue.length > 0 && (
        <ScannerModal
          file={scannerQueue[0]}
          onCancel={() => setScannerQueue((prev) => prev.slice(1))}
          onAttachPage={handleAttachScannedPage}
        />
      )}

      {/* Fullscreen Page Viewer */}
      {viewerIndex !== null && pages[viewerIndex] && (
        <FullscreenViewer
          pages={pages}
          sources={sources}
          currentIndex={viewerIndex}
          onChangeIndex={setViewerIndex}
          onRotatePage={handleRotatePage}
          onDeletePage={handleDeletePage}
          onPrintPage={(page) => handlePrintPages([page], `${projectTitle}-Seite-${viewerIndex + 1}`)}
          onClose={() => setViewerIndex(null)}
        />
      )}

      {/* Export Dialog */}
      {exportState.open && pagesToExport.length > 0 && (
        <ExportModal
          defaultFilename={
            exportState.subsetOnly ? `${projectTitle}-Auswahl` : projectTitle
          }
          pagesToExport={pagesToExport}
          sources={sources}
          isSubset={exportState.subsetOnly}
          onPrint={() =>
            handlePrintPages(
              pagesToExport,
              exportState.subsetOnly ? `${projectTitle}-Auswahl` : projectTitle
            )
          }
          onClose={() => setExportState({ open: false, subsetOnly: false })}
          onSuccess={(msg) => showToast(msg)}
        />
      )}

      {/* iOS Standalone / AirPrint Fallback Modal */}
      {printFallback.open && printFallback.pages.length > 0 && (
        <PrintFallbackModal
          pages={printFallback.pages}
          sources={sources}
          filename={printFallback.filename}
          onRetryBrowserPrint={() => window.print()}
          onClose={() => setPrintFallback({ open: false, pages: [], filename: 'Dokument' })}
          onToast={showToast}
        />
      )}

      {/* Local Processing Overlay */}
      {isBusy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs"
          role="status"
          aria-live="polite"
        >
          <div className="rounded-2xl bg-white px-6 py-4 text-sm font-semibold text-slate-900 shadow-xl dark:bg-[#131822] dark:text-white border border-slate-200 dark:border-slate-800">
            {busyLabel}
          </div>
        </div>
      )}

      {/* Non-blocking Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-4 right-4 sm:left-auto sm:right-6 bottom-20 md:bottom-6 z-50 mx-auto sm:mx-0 max-w-sm rounded-xl px-4 py-3 text-sm font-medium shadow-lg border ${
            toast.isError
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-800 dark:bg-white dark:text-slate-900 dark:border-slate-200'
          }`}
        >
          {toast.message}
        </div>
      )}
      </div>

      {/* Print-Only Portal (@media print) */}
      <div
        id="print-sheet-container"
        ref={printContainerRef}
        className="hidden print:block"
        aria-hidden="true"
      >
        {printImages.map((src, idx) => (
          <div key={idx} className="print-page">
            <img src={src} alt={`Druckseite ${idx + 1}`} />
          </div>
        ))}
      </div>
    </>
  );
}
