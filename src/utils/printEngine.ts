import type { PageItem, SourceDocument } from '../types/pdf';
import { renderPageToCanvas } from './pdfEngine';

export async function renderPagesForPrint(
  pages: PageItem[],
  sources: SourceDocument[],
  onProgress?: (current: number, total: number) => void
): Promise<string[]> {
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const offscreen = document.createElement('canvas');
  const dataUrls: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    onProgress?.(i + 1, pages.length);
    const page = pages[i];
    const source = sourceMap.get(page.sourceId);
    if (!source) {
      throw new Error(`Quelldatei „${page.sourceName}“ fehlt.`);
    }

    await renderPageToCanvas(
      source,
      page.sourcePageIndex,
      page.rotation,
      offscreen,
      1240,
      2480
    );

    dataUrls.push(offscreen.toDataURL('image/jpeg', 0.92));
  }

  return dataUrls;
}

export function isIOSStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIOS && isStandalone;
}
