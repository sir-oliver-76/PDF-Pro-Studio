import type { PageRotation, ScanFilter } from '../types/pdf';

const MAX_SCAN_DIMENSION = 2000;

export async function loadImageForScanner(file: File): Promise<HTMLCanvasElement> {
  const bitmap =
    typeof createImageBitmap === 'function'
      ? await createImageBitmap(file)
      : await loadHtmlImageAsDrawable(file);

  const srcW = bitmap.width;
  const srcH = bitmap.height;
  const scale = Math.min(1, MAX_SCAN_DIMENSION / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Bild-Canvas konnte nicht initialisiert werden.');
  }

  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  if ('close' in bitmap && typeof bitmap.close === 'function') {
    bitmap.close();
  }
  return canvas;
}

function loadHtmlImageAsDrawable(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Bild konnte nicht gelesen werden.'));
    };
    img.src = url;
  });
}

export function renderScannedPreview(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  filter: ScanFilter,
  rotation: PageRotation
): void {
  const rotated90 = rotation === 90 || rotation === 270;
  const outW = rotated90 ? sourceCanvas.height : sourceCanvas.width;
  const outH = rotated90 ? sourceCanvas.width : sourceCanvas.height;

  targetCanvas.width = outW;
  targetCanvas.height = outH;

  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
  ctx.restore();

  if (filter === 'original') {
    return;
  }

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  if (filter === 'grayscale') {
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // Subtle contrast stretch for clean readability
      const adjusted = clampByte((lum - 128) * 1.15 + 132);
      data[i] = adjusted;
      data[i + 1] = adjusted;
      data[i + 2] = adjusted;
    }
  } else if (filter === 'brighten') {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = clampByte(Math.pow(data[i] / 255, 0.82) * 255 + 16);
      data[i + 1] = clampByte(Math.pow(data[i + 1] / 255, 0.82) * 255 + 16);
      data[i + 2] = clampByte(Math.pow(data[i + 2] / 255, 0.82) * 255 + 16);
    }
  } else if (filter === 'document') {
    // Compute mean luminance first so document B/W adapts to lighting
    let sum = 0;
    const pixelCount = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const mean = sum / Math.max(1, pixelCount);
    const whitePoint = Math.min(235, Math.max(145, mean + 22));
    const blackPoint = Math.max(30, mean - 68);
    const span = Math.max(20, whitePoint - blackPoint);

    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const normalized = (lum - blackPoint) / span;
      // S-curve punch to crisp black ink on pure white paper
      const curved = normalized <= 0 ? 0 : normalized >= 1 ? 1 : normalized * normalized * (3 - 2 * normalized);
      const val = clampByte(curved * 255);
      data[i] = val;
      data[i + 1] = val;
      data[i + 2] = val;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function clampByte(val: number): number {
  return val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
}

export function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.9): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error('Scan-Bild konnte nicht exportiert werden.'));
          return;
        }
        const buffer = await blob.arrayBuffer();
        resolve(new Uint8Array(buffer));
      },
      'image/jpeg',
      quality
    );
  });
}
