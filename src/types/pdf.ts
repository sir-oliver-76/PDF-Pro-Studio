export type PageRotation = 0 | 90 | 180 | 270;

export interface SourceDocument {
  id: string;
  name: string;
  bytes: Uint8Array;
  pageCount: number;
  byteSize: number;
  kind: 'pdf' | 'scan';
}

export interface PageItem {
  id: string;
  sourceId: string;
  sourcePageIndex: number;
  sourceName: string;
  rotation: PageRotation;
  selected: boolean;
  origin: 'pdf' | 'scan';
}

export type ScanFilter = 'original' | 'document' | 'grayscale' | 'brighten';

export interface SavedDraft {
  id: string;
  title: string;
  updatedAt: number;
  pageCount: number;
  totalBytes: number;
  sources: SourceDocument[];
  pages: PageItem[];
}

export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  createdAt: number;
}

export type AppView = 'home' | 'organizer' | 'drafts';
