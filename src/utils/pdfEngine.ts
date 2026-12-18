import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, degrees } from 'pdf-lib';
import type { PageItem, SourceDocument } from '../types/pdf';

pdfjsLib.GlobalWorkerOptions.workerSrc =
  typeof window !== 'undefined'
    ? new URL(pdfWorkerUrl, window.location.href).href
    : pdfWorkerUrl;

const pdfProxyCache = new Map<
  string,
  { loadingTask: pdfjsLib.PDFDocumentLoadingTask; promise: Promise<pdfjsLib.PDFDocumentProxy> }
>();
const activeRenderTasks = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function getPdfProxy(source: SourceDocument): Promise<pdfjsLib.PDFDocumentProxy> {
  const cached = pdfProxyCache.get(source.id);
  if (cached) {
    return cached.promise;
  }
  // Always pass a copy so pdf.js worker transfer never detaches source.bytes needed by pdf-lib
  const loadingTask = pdfjsLib.getDocument({
    data: source.bytes.slice(),
    useSystemFonts: true,
  });
  const promise = loadingTask.promise.catch((err) => {
    pdfProxyCache.delete(source.id);
    throw err;
  });
  pdfProxyCache.set(source.id, { loadingTask, promise });
  return promise;
}

export function releasePdfProxy(sourceId: string): void {
  const cached = pdfProxyCache.get(sourceId);
  if (cached) {
    pdfProxyCache.delete(sourceId);
    cached.loadingTask.destroy().catch(() => {
      // Ignore cleanup errors
    });
  }
}

export function releaseAllPdfProxies(): void {
  for (const id of Array.from(pdfProxyCache.keys())) {
    releasePdfProxy(id);
  }
}

export async function loadPdfSource(
  file: File
): Promise<{ source: SourceDocument; pages: PageItem[] }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let pageCount = 0;
  try {
    const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    pageCount = pdfDoc.getPageCount();
  } catch (err) {
    // Fallback check via pdf.js in case pdf-lib struggles with a specific xref quirk
    try {
      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
      const proxy = await loadingTask.promise;
      pageCount = proxy.numPages;
      await loadingTask.destroy();
    } catch {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('encrypt')) {
        throw new Error(`„${file.name}“ ist passwortgeschützt und kann nicht lokal entsperrt werden.`);
      }
      throw new Error(`„${file.name}“ konnte nicht als gültiges PDF geladen werden.`);
    }
  }

  if (pageCount === 0) {
    throw new Error(`„${file.name}“ enthält keine Seiten.`);
  }

  const sourceId = createId('src');
  const source: SourceDocument = {
    id: sourceId,
    name: file.name,
    bytes,
    pageCount,
    byteSize: bytes.byteLength,
    kind: 'pdf',
  };

  const pages: PageItem[] = Array.from({ length: pageCount }, (_, index) => ({
    id: createId('pg'),
    sourceId,
    sourcePageIndex: index,
    sourceName: file.name,
    rotation: 0,
    selected: false,
    origin: 'pdf',
  }));

  return { source, pages };
}

export async function createPdfFromJpegBytes(
  jpegBytes: Uint8Array,
  title: string
): Promise<{ source: SourceDocument; page: PageItem }> {
  const pdfDoc = await PDFDocument.create();
  const embedded = await pdfDoc.embedJpg(jpegBytes);
  const { width: imgW, height: imgH } = embedded.scale(1);

  // Standard A4 in PDF points (72 dpi): 595.28 x 841.89
  const isLandscape = imgW > imgH;
  const pageWidth = isLandscape ? 841.89 : 595.28;
  const pageHeight = isLandscape ? 595.28 : 841.89;
  const imgAspect = Math.max(imgW, imgH) / Math.max(1, Math.min(imgW, imgH));
  const isAlreadyDinA4 = Math.abs(imgAspect - Math.SQRT2) < 0.04;
  const margin = isAlreadyDinA4 ? 0 : 16;

  const availW = pageWidth - margin * 2;
  const availH = pageHeight - margin * 2;
  const scale = isAlreadyDinA4
    ? Math.max(availW / imgW, availH / imgH)
    : Math.min(availW / imgW, availH / imgH);

  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const x = (pageWidth - drawW) / 2;
  const y = (pageHeight - drawH) / 2;

  const pdfPage = pdfDoc.addPage([pageWidth, pageHeight]);
  pdfPage.drawImage(embedded, { x, y, width: drawW, height: drawH });

  const pdfBytes = await pdfDoc.save();
  const sourceId = createId('scan');
  const cleanName = title.endsWith('.pdf') ? title : `${title}.pdf`;

  const source: SourceDocument = {
    id: sourceId,
    name: cleanName,
    bytes: pdfBytes,
    pageCount: 1,
    byteSize: pdfBytes.byteLength,
    kind: 'scan',
  };

  const page: PageItem = {
    id: createId('pg'),
    sourceId,
    sourcePageIndex: 0,
    sourceName: cleanName,
    rotation: 0,
    selected: false,
    origin: 'scan',
  };

  return { source, page };
}

export async function renderPageToCanvas(
  source: SourceDocument,
  pageIndex: number,
  additionalRotation: number,
  canvas: HTMLCanvasElement,
  targetCssWidth: number,
  maxPixelSize = 1800
): Promise<{ width: number; height: number }> {
  const previousTask = activeRenderTasks.get(canvas);
  if (previousTask) {
    try {
      previousTask.cancel();
    } catch {
      // Ignore cancellation race
    }
  }

  const proxy = await getPdfProxy(source);
  const page = await proxy.getPage(pageIndex + 1);

  const totalRotation = (page.rotate + additionalRotation) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });

  const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
  const desiredPixelWidth = Math.min(targetCssWidth * dpr, maxPixelSize);
  const scale = desiredPixelWidth / baseViewport.width;
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Canvas-Kontext nicht verfügbar.');
  }

  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  });

  activeRenderTasks.set(canvas, renderTask);

  try {
    await renderTask.promise;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name !== 'RenderingCancelledException') {
      throw err;
    }
  } finally {
    if (activeRenderTasks.get(canvas) === renderTask) {
      activeRenderTasks.delete(canvas);
    }
  }

  return { width: baseViewport.width, height: baseViewport.height };
}

export async function exportPagesToPdf(
  pages: PageItem[],
  sources: SourceDocument[]
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('Keine Seiten zum Exportieren vorhanden.');
  }

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const loadedDocs = new Map<string, PDFDocument>();
  const outDoc = await PDFDocument.create();
  outDoc.setProducer('PDF Pro Studio');
  outDoc.setCreator('PDF Pro Studio');

  for (const item of pages) {
    const src = sourceMap.get(item.sourceId);
    if (!src) {
      throw new Error(`Quelldatei „${item.sourceName}“ fehlt.`);
    }

    let srcDoc = loadedDocs.get(src.id);
    if (!srcDoc) {
      srcDoc = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
      loadedDocs.set(src.id, srcDoc);
    }

    const [copiedPage] = await outDoc.copyPages(srcDoc, [item.sourcePageIndex]);
    const existingAngle = copiedPage.getRotation().angle || 0;
    const nextAngle = (existingAngle + item.rotation) % 360;
    copiedPage.setRotation(degrees(nextAngle));
    outDoc.addPage(copiedPage);
  }

  return outDoc.save();
}

export async function shareOrDownloadPdf(
  pdfBytes: Uint8Array,
  rawFilename: string
): Promise<'shared' | 'downloaded'> {
  const trimmed = rawFilename.trim() || 'Dokument';
  const filename = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        // User dismissed the iOS Share Sheet intentionally
        return 'shared';
      }
      // Fall through to standard anchor download if Web Share rejects file sharing
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
