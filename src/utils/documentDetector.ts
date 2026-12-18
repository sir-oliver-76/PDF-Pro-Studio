export interface CornerPoint {
  x: number; // Normalized 0..1 relative to unrotated source image
  y: number; // Normalized 0..1 relative to unrotated source image
}

export type QuadCorners = [CornerPoint, CornerPoint, CornerPoint, CornerPoint]; // TL, TR, BR, BL

export interface DetectionOptions {
  preferDinA4?: boolean;
}

export interface DetectionResult {
  corners: QuadCorners;
  detected: boolean;
  lowContrast: boolean;
  method: 'opencv' | 'hough-a4' | 'otsu' | 'color-chroma' | 'floodfill' | 'fallback';
}

export const FULL_FRAME_CORNERS: QuadCorners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const DEFAULT_FALLBACK_CORNERS: QuadCorners = [
  { x: 0.12, y: 0.08 },
  { x: 0.88, y: 0.08 },
  { x: 0.88, y: 0.92 },
  { x: 0.12, y: 0.92 },
];

const DETECT_MAX_DIM = 640;
const WARP_MAX_DIM = 2000;
const EDGE_INSET_PX = 2.5;

export function buildDinA4FallbackCorners(w: number, h: number): QuadCorners {
  const imgAspect = w / Math.max(1, h);
  const targetAspect = h >= w ? 1 / Math.SQRT2 : Math.SQRT2;
  let boxW = 0.8;
  let boxH = 0.8;

  if (imgAspect > targetAspect) {
    boxH = 0.84;
    boxW = (boxH * targetAspect) / imgAspect;
  } else {
    boxW = 0.84;
    boxH = (boxW * imgAspect) / targetAspect;
  }

  const left = (1 - boxW) / 2;
  const top = (1 - boxH) / 2;
  return [
    { x: left, y: top },
    { x: left + boxW, y: top },
    { x: left + boxW, y: top + boxH },
    { x: left, y: top + boxH },
  ];
}

export function orderCornersClockwise(pts: CornerPoint[]): QuadCorners {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;

  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );

  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const sum = sorted[i].x + sorted[i].y;
    if (sum < minSum) {
      minSum = sum;
      tlIdx = i;
    }
  }

  return [
    sorted[tlIdx % 4],
    sorted[(tlIdx + 1) % 4],
    sorted[(tlIdx + 2) % 4],
    sorted[(tlIdx + 3) % 4],
  ];
}

interface LabColor {
  L: number;
  a: number;
  b: number;
  S: number;
}

interface BgStats {
  L: number;
  a: number;
  b: number;
  S: number;
}

interface QuadCandidate {
  pts: QuadCorners;
  score: number;
  method: DetectionResult['method'];
}

export function detectDocumentCorners(
  sourceCanvas: HTMLCanvasElement,
  options: DetectionOptions = {}
): DetectionResult {
  const preferDinA4 = options.preferDinA4 ?? true;
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (srcW < 24 || srcH < 24) {
    return {
      corners: cloneQuad(DEFAULT_FALLBACK_CORNERS),
      detected: false,
      lowContrast: true,
      method: 'fallback',
    };
  }

  const scale = Math.min(1, DETECT_MAX_DIM / Math.max(srcW, srcH));
  const w = Math.max(48, Math.round(srcW * scale));
  const h = Math.max(48, Math.round(srcH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      corners: buildDinA4FallbackCorners(srcW, srcH),
      detected: false,
      lowContrast: true,
      method: 'fallback',
    };
  }

  ctx.drawImage(sourceCanvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // 1. Optional OpenCV.js multi-mask pipeline if loaded
  const globalCv = (window as unknown as { cv?: Record<string, any> }).cv;
  if (globalCv && typeof globalCv.Canny === 'function' && typeof globalCv.Mat === 'function') {
    const cvQuad = tryOpenCvMultiMaskDetection(globalCv, workCanvas, w, h, preferDinA4);
    if (cvQuad) {
      return {
        corners: cvQuad,
        detected: true,
        lowContrast: false,
        method: 'opencv',
      };
    }
  }

  // 2. Perceptual Lab + Saturation + Luminance channels
  const total = w * h;
  const L = new Float32Array(total);
  const A = new Float32Array(total);
  const B = new Float32Array(total);
  const S = new Float32Array(total);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lab = rgbToFastLab(data[i], data[i + 1], data[i + 2]);
    L[p] = lab.L;
    A[p] = lab.a;
    B[p] = lab.b;
    S[p] = lab.S;
  }

  const sL = gaussianBlur5x5(L, w, h);
  const sA = gaussianBlur5x5(A, w, h);
  const sB = gaussianBlur5x5(B, w, h);

  // Text-suppressed luminance via grayscale closing (erases black text inside sheet)
  const paperL = morphCloseGrayscale(sL, w, h, 3);
  const borderBg = estimateBorderBackground(paperL, sA, sB, S, w, h);

  const sensitiveGrad = computeSensitiveGradient(paperL, sL, sA, sB, w, h);
  const sensitiveEdges = computeSensitiveCanny(sensitiveGrad, paperL, sA, sB, w, h);

  const candidates: QuadCandidate[] = [];

  // Candidate 1: Hough Line DIN A4 Quad Detector (straight parallel lines, excels on DIN A4 & white-on-white)
  const candHough = findDinA4QuadViaHough(
    sensitiveEdges,
    sensitiveGrad,
    paperL,
    sA,
    sB,
    w,
    h,
    preferDinA4
  );
  if (candHough) candidates.push(candHough);

  // Candidate 2: Otsu Luminance on text-suppressed paperL + Closing + Trimmed Straight-Line Fit
  const otsuMask = computeOtsuBrightMask(paperL, w, h);
  const closedOtsu = morphClose(otsuMask, w, h, 2);
  const candOtsu = findLargestComponentQuad(
    closedOtsu,
    sensitiveGrad,
    paperL,
    borderBg,
    w,
    h,
    'otsu',
    preferDinA4
  );
  if (candOtsu) candidates.push(candOtsu);

  if (borderBg.L > 60) {
    const invOtsu = new Uint8Array(total);
    for (let i = 0; i < total; i++) invOtsu[i] = closedOtsu[i] ? 0 : 1;
    const candInv = findLargestComponentQuad(
      invOtsu,
      sensitiveGrad,
      paperL,
      borderBg,
      w,
      h,
      'otsu',
      preferDinA4
    );
    if (candInv) candidates.push(candInv);
  }

  // Candidate 3: Border-referenced Lab Chroma & Saturation segmentation (yellow/colored sheets on gray)
  const colorMask = computeColorDistanceMask(paperL, sA, sB, S, borderBg, w, h);
  const closedColor = morphClose(colorMask, w, h, 2);
  const candColor = findLargestComponentQuad(
    closedColor,
    sensitiveGrad,
    paperL,
    borderBg,
    w,
    h,
    'color-chroma',
    preferDinA4
  );
  if (candColor) candidates.push(candColor);

  // Candidate 4: Sensitive Border Flood-Fill
  if (candidates.length === 0) {
    const candFlood = findQuadViaBorderFloodFill(
      paperL,
      sA,
      sB,
      borderBg,
      sensitiveGrad,
      w,
      h,
      preferDinA4
    );
    if (candFlood) candidates.push(candFlood);
  }

  if (candidates.length === 0) {
    return {
      corners: buildDinA4FallbackCorners(w, h),
      detected: false,
      lowContrast: true,
      method: 'fallback',
    };
  }

  candidates.sort((x, y) => y.score - x.score);
  const winner = candidates[0];

  // Snap each edge subtly to the strongest gradient ridge & prevent excessive skew
  const locked = refineEdgesToGradientPeak(winner.pts, sensitiveGrad, w, h);
  const regularized = regularizeQuadSkew(locked, sensitiveGrad, w, h, preferDinA4);
  const insetPts = applyInwardInset(regularized, EDGE_INSET_PX, w, h);

  const normalized = orderCornersClockwise(
    insetPts.map((pt) => ({
      x: clamp01(pt.x / w),
      y: clamp01(pt.y / h),
    }))
  );

  return {
    corners: normalized,
    detected: true,
    lowContrast: false,
    method: winner.method,
  };
}

function measureSingleEdgeGradient(
  a: CornerPoint,
  b: CornerPoint,
  grad: Float32Array,
  w: number,
  h: number
): number {
  let sum = 0;
  const steps = 16;
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const cx = Math.round(a.x + (b.x - a.x) * t);
    const cy = Math.round(a.y + (b.y - a.y) * t);
    let localMax = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const sx = cx + dx;
        const sy = cy + dy;
        if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
          const g = grad[sy * w + sx];
          if (g > localMax) localMax = g;
        }
      }
    }
    sum += localMax;
  }
  return sum / (steps - 1);
}

/**
 * Ensures detected document edges do not have a wild diagonal corner outlier
 * by checking opposite-side divergence and snapping any weaker outlier edge parallel
 * enough for real-world DIN A4 photos.
 */
function regularizeQuadSkew(
  quad: QuadCorners,
  grad: Float32Array,
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCorners {
  const [tl, tr, br, bl] = quad;
  const topAngle = Math.atan2(tr.y - tl.y, tr.x - tl.x);
  const botAngle = Math.atan2(br.y - bl.y, br.x - bl.x);
  const leftAngle = Math.atan2(bl.y - tl.y, bl.x - tl.x);
  const rightAngle = Math.atan2(br.y - tr.y, br.x - tr.x);

  const hDiffDeg = (Math.abs(normalizeAngleDiff(topAngle, botAngle)) * 180) / Math.PI;
  const vDiffDeg = (Math.abs(normalizeAngleDiff(leftAngle, rightAngle)) * 180) / Math.PI;

  const maxHDiff = preferDinA4 ? 4.5 : 14;
  const maxVDiff = preferDinA4 ? 7.5 : 14;
  if (hDiffDeg <= maxHDiff && vDiffDeg <= maxVDiff) {
    return quad;
  }

  const gTop = measureSingleEdgeGradient(tl, tr, grad, w, h) + 1;
  const gBot = measureSingleEdgeGradient(bl, br, grad, w, h) + 1;
  const gLeft = measureSingleEdgeGradient(tl, bl, grad, w, h) + 1;
  const gRight = measureSingleEdgeGradient(tr, br, grad, w, h) + 1;

  // Favor the higher-contrast edge when fixing skew, while keeping perspective if within bounds
  const hBlend = hDiffDeg > maxHDiff ? gBot / (gTop + gBot) : 0.5;
  const vBlend = vDiffDeg > maxVDiff ? gRight / (gLeft + gRight) : 0.5;

  const targetH =
    hDiffDeg > maxHDiff
      ? topAngle + normalizeAngleDiff(botAngle, topAngle) * hBlend
      : (topAngle + botAngle) / 2;
  const targetV =
    vDiffDeg > maxVDiff
      ? leftAngle + normalizeAngleDiff(rightAngle, leftAngle) * vBlend
      : (leftAngle + rightAngle) / 2;

  const finalTop = hDiffDeg > maxHDiff ? targetH : topAngle;
  const finalBot = hDiffDeg > maxHDiff ? targetH : botAngle;
  const finalLeft = vDiffDeg > maxVDiff ? targetV : leftAngle;
  const finalRight = vDiffDeg > maxVDiff ? targetV : rightAngle;

  const midTop = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
  const midBot = { x: (bl.x + br.x) / 2, y: (bl.y + br.y) / 2 };
  const midLeft = { x: (tl.x + bl.x) / 2, y: (tl.y + bl.y) / 2 };
  const midRight = { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 };

  const nTL = intersectPointDir(
    midTop,
    { x: Math.cos(finalTop), y: Math.sin(finalTop) },
    midLeft,
    { x: Math.cos(finalLeft), y: Math.sin(finalLeft) }
  );
  const nTR = intersectPointDir(
    midTop,
    { x: Math.cos(finalTop), y: Math.sin(finalTop) },
    midRight,
    { x: Math.cos(finalRight), y: Math.sin(finalRight) }
  );
  const nBR = intersectPointDir(
    midBot,
    { x: Math.cos(finalBot), y: Math.sin(finalBot) },
    midRight,
    { x: Math.cos(finalRight), y: Math.sin(finalRight) }
  );
  const nBL = intersectPointDir(
    midBot,
    { x: Math.cos(finalBot), y: Math.sin(finalBot) },
    midLeft,
    { x: Math.cos(finalLeft), y: Math.sin(finalLeft) }
  );

  if (!nTL || !nTR || !nBR || !nBL) return quad;
  const candidate = [nTL, nTR, nBR, nBL].map((p) => ({
    x: Math.max(0, Math.min(w - 1, p.x)),
    y: Math.max(0, Math.min(h - 1, p.y)),
  }));
  return orderCornersClockwise(candidate);
}

function intersectPointDir(
  p1: CornerPoint,
  d1: CornerPoint,
  p2: CornerPoint,
  d2: CornerPoint
): CornerPoint | null {
  const det = d1.x * -d2.y - d1.y * -d2.x;
  if (Math.abs(det) < 1e-5) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const t = (dx * -d2.y - dy * -d2.x) / det;
  return { x: p1.x + t * d1.x, y: p1.y + t * d1.y };
}

function normalizeAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Slides each of the 4 straight edges slightly (±4px) perpendicular to itself
 * to lock onto the strongest gradient peak along the middle 20%..80% of the edge.
 */
function refineEdgesToGradientPeak(
  quad: QuadCorners,
  grad: Float32Array,
  w: number,
  h: number
): QuadCorners {
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;

  const lines: Array<{ p: CornerPoint; dir: CornerPoint }> = [];

  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const eLen = Math.hypot(ex, ey);
    if (eLen < 10) {
      lines.push({ p: a, dir: { x: 1, y: 0 } });
      continue;
    }

    const ux = ex / eLen;
    const uy = ey / eLen;
    // Outward normal pointing away from quad center
    let nx = -uy;
    let ny = ux;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    if ((midX - cx) * nx + (midY - cy) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }

    let bestOffset = 0;
    let bestScore = -1;

    for (let off = -4; off <= 4; off++) {
      let sum = 0;
      for (let k = 0; k < 16; k++) {
        const t = 0.2 + (0.6 * k) / 15;
        const px = Math.round(a.x + ex * t + nx * off);
        const py = Math.round(a.y + ey * t + ny * off);
        if (px >= 0 && px < w && py >= 0 && py < h) {
          sum += grad[py * w + px];
        }
      }
      // Prefer staying close to original if ties
      const score = sum * (1 - Math.abs(off) * 0.02);
      if (score > bestScore) {
        bestScore = score;
        bestOffset = off;
      }
    }

    lines.push({
      p: { x: a.x + nx * bestOffset, y: a.y + ny * bestOffset },
      dir: { x: ux, y: uy },
    });
  }

  const pts: CornerPoint[] = [];
  for (let i = 0; i < 4; i++) {
    const prev = lines[(i + 3) % 4];
    const curr = lines[i];
    const hit = intersectPointDir(prev.p, prev.dir, curr.p, curr.dir);
    pts.push(
      hit
        ? {
            x: Math.max(0, Math.min(w - 1, hit.x)),
            y: Math.max(0, Math.min(h - 1, hit.y)),
          }
        : quad[i]
    );
  }

  return orderCornersClockwise(pts);
}

/**
 * Fits a trimmed straight line through boundary points near a candidate edge,
 * preventing single shadow spikes at corners from tilting the whole edge.
 */
function fitTrimmedLinesToMaskBoundary(
  quad: QuadCorners,
  boundaryPts: CornerPoint[],
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCorners {
  const fittedLines: Array<{ p: CornerPoint; dir: CornerPoint }> = [];

  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const eLen = Math.hypot(ex, ey);
    if (eLen < 20) {
      fittedLines.push({ p: a, dir: { x: 1, y: 0 } });
      continue;
    }

    const ux = ex / eLen;
    const uy = ey / eLen;
    const nearPts: CornerPoint[] = [];

    for (const pt of boundaryPts) {
      const dx = pt.x - a.x;
      const dy = pt.y - a.y;
      const proj = dx * ux + dy * uy;
      if (proj < eLen * 0.12 || proj > eLen * 0.88) continue;
      const perp = Math.abs(-dy * ux + dx * uy);
      if (perp <= 7) {
        nearPts.push(pt);
      }
    }

    if (nearPts.length < 8) {
      fittedLines.push({ p: a, dir: { x: ux, y: uy } });
      continue;
    }

    // Principal axis (total least squares) of nearPts
    let mx = 0, my = 0;
    for (const p of nearPts) {
      mx += p.x;
      my += p.y;
    }
    mx /= nearPts.length;
    my /= nearPts.length;

    let sxx = 0, syy = 0, sxy = 0;
    for (const p of nearPts) {
      const dx = p.x - mx;
      const dy = p.y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }

    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let dirX = Math.cos(angle);
    let dirY = Math.sin(angle);
    if (dirX * ux + dirY * uy < 0) {
      dirX = -dirX;
      dirY = -dirY;
    }

    fittedLines.push({ p: { x: mx, y: my }, dir: { x: dirX, y: dirY } });
  }

  const pts: CornerPoint[] = [];
  for (let i = 0; i < 4; i++) {
    const prev = fittedLines[(i + 3) % 4];
    const curr = fittedLines[i];
    const hit = intersectPointDir(prev.p, prev.dir, curr.p, curr.dir);
    pts.push(
      hit
        ? {
            x: Math.max(0, Math.min(w - 1, hit.x)),
            y: Math.max(0, Math.min(h - 1, hit.y)),
          }
        : quad[i]
    );
  }

  return isPlausibleQuad(pts, w, h, preferDinA4) ? orderCornersClockwise(pts) : quad;
}

function morphCloseGrayscale(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const temp = new Float32Array(w * h);
  const dilated = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let mx = -Infinity;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let kx = x0; kx <= x1; kx++) {
        const v = src[row + kx];
        if (v > mx) mx = v;
      }
      temp[row + x] = mx;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      let mx = -Infinity;
      for (let ky = y0; ky <= y1; ky++) {
        const v = temp[ky * w + x];
        if (v > mx) mx = v;
      }
      dilated[y * w + x] = mx;
    }
  }

  const eroded = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let mn = Infinity;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      for (let kx = x0; kx <= x1; kx++) {
        const v = dilated[row + kx];
        if (v < mn) mn = v;
      }
      temp[row + x] = mn;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      let mn = Infinity;
      for (let ky = y0; ky <= y1; ky++) {
        const v = temp[ky * w + x];
        if (v < mn) mn = v;
      }
      eroded[y * w + x] = mn;
    }
  }

  return eroded;
}

function computeSensitiveGradient(
  paperL: Float32Array,
  rawL: Float32Array,
  A: Float32Array,
  B: Float32Array,
  w: number,
  h: number
): Float32Array {
  const grad = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) {
    const r = y * w;
    for (let x = 2; x < w - 2; x++) {
      const i = r + x;
      const gPaperL = Math.hypot(sobelX(paperL, i, w), sobelY(paperL, i, w)) * 1.35;
      const gRawL = Math.hypot(sobelX(rawL, i, w), sobelY(rawL, i, w)) * 0.4;
      const gA = Math.hypot(sobelX(A, i, w) * 1.3, sobelY(A, i, w) * 1.3);
      const gB = Math.hypot(sobelX(B, i, w) * 1.3, sobelY(B, i, w) * 1.3);
      grad[i] = Math.max(gPaperL, gRawL, gA, gB);
    }
  }
  return grad;
}

function computeSensitiveCanny(
  mag: Float32Array,
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  w: number,
  h: number
): Uint8Array {
  const dir = new Uint8Array(w * h);
  let maxMag = 0;

  for (let y = 2; y < h - 2; y++) {
    const r = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = r + x;
      const g = mag[idx];
      if (g > maxMag) maxMag = g;

      const gx = sobelX(L, idx, w) + sobelX(A, idx, w) + sobelX(B, idx, w);
      const gy = sobelY(L, idx, w) + sobelY(A, idx, w) + sobelY(B, idx, w);
      let angle = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (angle < 0) angle += 180;
      if (angle < 22.5 || angle >= 157.5) dir[idx] = 0;
      else if (angle < 67.5) dir[idx] = 1;
      else if (angle < 112.5) dir[idx] = 2;
      else dir[idx] = 3;
    }
  }

  const nms = new Float32Array(w * h);
  const hist = new Uint32Array(256);

  for (let y = 2; y < h - 2; y++) {
    const r = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = r + x;
      const m = mag[idx];
      if (m === 0) continue;

      let m1 = 0;
      let m2 = 0;
      const d = dir[idx];
      if (d === 0) {
        m1 = mag[idx - 1];
        m2 = mag[idx + 1];
      } else if (d === 1) {
        m1 = mag[idx - w + 1];
        m2 = mag[idx + w - 1];
      } else if (d === 2) {
        m1 = mag[idx - w];
        m2 = mag[idx + w];
      } else {
        m1 = mag[idx - w - 1];
        m2 = mag[idx + w + 1];
      }

      if (m >= m1 && m >= m2) {
        nms[idx] = m;
        hist[Math.min(255, Math.floor((m / Math.max(1, maxMag)) * 255))]++;
      }
    }
  }

  let totalNonZero = 0;
  for (let i = 1; i < 256; i++) totalNonZero += hist[i];
  const targetHigh = totalNonZero * 0.7;
  let cum = 0;
  let highBin = 32;
  for (let i = 1; i < 256; i++) {
    cum += hist[i];
    if (cum >= targetHigh) {
      highBin = i;
      break;
    }
  }

  const highThresh = Math.max(8, Math.min(48, (highBin / 255) * maxMag));
  const lowThresh = Math.max(3.5, highThresh * 0.35);

  const edges = new Uint8Array(w * h);
  const stack: number[] = [];

  for (let i = 0; i < w * h; i++) {
    if (nms[i] >= highThresh) {
      edges[i] = 2;
      stack.push(i);
    } else if (nms[i] >= lowThresh) {
      edges[i] = 1;
    }
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const x = idx % w;
    const y = (idx - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx > 1 && nx < w - 2 && ny > 1 && ny < h - 2) {
          const nIdx = ny * w + nx;
          if (edges[nIdx] === 1) {
            edges[nIdx] = 2;
            stack.push(nIdx);
          }
        }
      }
    }
  }

  for (let i = 0; i < edges.length; i++) {
    edges[i] = edges[i] === 2 ? 1 : 0;
  }

  return edges;
}

interface HoughLine {
  theta: number;
  rho: number;
  votes: number;
}

function findDinA4QuadViaHough(
  edges: Uint8Array,
  grad: Float32Array,
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCandidate | null {
  const cx = w / 2;
  const cy = h / 2;
  const maxRho = Math.ceil(Math.hypot(cx, cy));
  const rhoStep = 2;
  const numRho = Math.ceil((maxRho * 2) / rhoStep) + 1;
  const numTheta = 120;

  const cosTable = new Float32Array(numTheta);
  const sinTable = new Float32Array(numTheta);
  for (let t = 0; t < numTheta; t++) {
    const rad = (t * Math.PI) / numTheta;
    cosTable[t] = Math.cos(rad);
    sinTable[t] = Math.sin(rad);
  }

  const acc = new Float32Array(numTheta * numRho);

  for (let y = 3; y < h - 3; y++) {
    const dy = y - cy;
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      if (edges[row + x] === 0) continue;
      const dx = x - cx;
      const weight = Math.min(3, 1 + grad[row + x] / 25);
      for (let t = 0; t < numTheta; t++) {
        const rho = dx * cosTable[t] + dy * sinTable[t];
        const rIdx = Math.round((rho + maxRho) / rhoStep);
        if (rIdx >= 0 && rIdx < numRho) {
          acc[t * numRho + rIdx] += weight;
        }
      }
    }
  }

  const rawLines: HoughLine[] = [];
  const minVotes = Math.min(w, h) * 0.16;

  for (let t = 0; t < numTheta; t++) {
    for (let r = 2; r < numRho - 2; r++) {
      const val = acc[t * numRho + r];
      if (val < minVotes) continue;

      let isPeak = true;
      for (let dt = -2; dt <= 2 && isPeak; dt++) {
        const nt = (t + dt + numTheta) % numTheta;
        for (let dr = -3; dr <= 3; dr++) {
          if (dt === 0 && dr === 0) continue;
          const nr = r + dr;
          if (nr >= 0 && nr < numRho && acc[nt * numRho + nr] > val) {
            isPeak = false;
            break;
          }
        }
      }

      if (isPeak) {
        rawLines.push({
          theta: (t * Math.PI) / numTheta,
          rho: r * rhoStep - maxRho,
          votes: val,
        });
      }
    }
  }

  const hLines: HoughLine[] = [];
  const vLines: HoughLine[] = [];

  for (const line of rawLines) {
    const deg = (line.theta * 180) / Math.PI;
    if (deg >= 62 && deg <= 118) {
      hLines.push(line);
    } else if (deg <= 28 || deg >= 152) {
      vLines.push(line);
    }
  }

  hLines.sort((a, b) => b.votes - a.votes);
  vLines.sort((a, b) => b.votes - a.votes);

  const topH = hLines.slice(0, 8);
  const topV = vLines.slice(0, 8);
  if (topH.length < 2 || topV.length < 2) return null;

  const imgArea = w * h;
  const maxHTiltRad = ((preferDinA4 ? 6 : 14) * Math.PI) / 180;
  const maxVTiltRad = ((preferDinA4 ? 8 : 14) * Math.PI) / 180;
  let best: QuadCandidate | null = null;

  for (let i = 0; i < topH.length; i++) {
    for (let j = i + 1; j < topH.length; j++) {
      const h1 = topH[i];
      const h2 = topH[j];
      if (Math.abs(h1.theta - h2.theta) > maxHTiltRad) continue;

      const y1 = cy + h1.rho / Math.sin(h1.theta);
      const y2 = cy + h2.rho / Math.sin(h2.theta);
      if (Math.abs(y1 - y2) < h * 0.28) continue;

      for (let a = 0; a < topV.length; a++) {
        for (let b = a + 1; b < topV.length; b++) {
          const v1 = topV[a];
          const v2 = topV[b];
          const vDiff = Math.abs(normalizeAngleDiff(v1.theta, v2.theta));
          // Vertical theta wraps around 0/PI
          const vParallelDiff = Math.min(vDiff, Math.abs(Math.PI - vDiff));
          if (vParallelDiff > maxVTiltRad) continue;

          const x1 = cx + v1.rho / Math.cos(v1.theta);
          const x2 = cx + v2.rho / Math.cos(v2.theta);
          if (Math.abs(x1 - x2) < w * 0.28) continue;

          const p11 = intersectLines(h1, v1, cx, cy);
          const p12 = intersectLines(h1, v2, cx, cy);
          const p21 = intersectLines(h2, v1, cx, cy);
          const p22 = intersectLines(h2, v2, cx, cy);
          if (!p11 || !p12 || !p21 || !p22) continue;

          const rawPts = [p11, p12, p21, p22];
          if (
            rawPts.some(
              (p) => p.x < -w * 0.03 || p.x > w * 1.03 || p.y < -h * 0.03 || p.y > h * 1.03
            )
          ) {
            continue;
          }

          const clamped = rawPts.map((p) => ({
            x: Math.max(0, Math.min(w - 1, p.x)),
            y: Math.max(0, Math.min(h - 1, p.y)),
          }));
          const quad = orderCornersClockwise(clamped);

          const area = polygonArea(quad);
          const areaRatio = area / imgArea;
          if (areaRatio < 0.14 || areaRatio > 0.94) continue;
          if (isFullImageFrame(quad, w, h) && areaRatio > 0.9) continue;
          if (!isPlausibleQuad(quad, w, h, preferDinA4)) continue;

          const edgeSupport = computeQuadEdgeSupport(quad, grad, w, h);
          if (edgeSupport < 0.28) continue;

          const stepContrast = computeBoundaryStepScore(quad, L, A, B, w, h);
          const geomScore = scoreQuadGeometry(quad, w, h, preferDinA4);
          const score =
            geomScore * (0.35 + 0.65 * edgeSupport) * (0.55 + 0.45 * stepContrast) * 1.08;

          if (!best || score > best.score) {
            best = { pts: quad, score, method: 'hough-a4' };
          }
        }
      }
    }
  }

  return best;
}

function intersectLines(
  l1: HoughLine,
  l2: HoughLine,
  cx: number,
  cy: number
): CornerPoint | null {
  const c1 = Math.cos(l1.theta);
  const s1 = Math.sin(l1.theta);
  const c2 = Math.cos(l2.theta);
  const s2 = Math.sin(l2.theta);
  const det = c1 * s2 - s1 * c2;
  if (Math.abs(det) < 0.25) return null;

  const dx = (s2 * l1.rho - s1 * l2.rho) / det;
  const dy = (-c2 * l1.rho + c1 * l2.rho) / det;
  return { x: cx + dx, y: cy + dy };
}

function computeBoundaryStepScore(
  quad: QuadCorners,
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  w: number,
  h: number
): number {
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
  let totalDiff = 0;
  let minEdgeDiff = 1;
  let count = 0;

  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const nx = cx - mx;
    const ny = cy - my;
    const nLen = Math.hypot(nx, ny);
    if (nLen < 1) continue;
    const ux = (nx / nLen) * 5;
    const uy = (ny / nLen) * 5;

    let edgeDiff = 0;
    let edgeSamples = 0;
    for (const t of [0.15, 0.32, 0.5, 0.68, 0.85]) {
      const px = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t;
      const ix = Math.round(Math.max(0, Math.min(w - 1, px + ux)));
      const iy = Math.round(Math.max(0, Math.min(h - 1, py + uy)));
      const ox = Math.round(Math.max(0, Math.min(w - 1, px - ux)));
      const oy = Math.round(Math.max(0, Math.min(h - 1, py - uy)));

      const iIdx = iy * w + ix;
      const oIdx = oy * w + ox;
      const d = Math.hypot(
        L[iIdx] - L[oIdx],
        (A[iIdx] - A[oIdx]) * 1.4,
        (B[iIdx] - B[oIdx]) * 1.4
      );
      const norm = Math.min(1, d / 24);
      edgeDiff += norm;
      edgeSamples++;
      totalDiff += norm;
      count++;
    }
    if (edgeSamples > 0) {
      minEdgeDiff = Math.min(minEdgeDiff, edgeDiff / edgeSamples);
    }
  }

  const avg = count > 0 ? totalDiff / count : 0;
  return avg * 0.65 + minEdgeDiff * 0.35;
}

function findLargestComponentQuad(
  mask: Uint8Array,
  grad: Float32Array,
  L: Float32Array,
  bg: BgStats,
  w: number,
  h: number,
  method: DetectionResult['method'],
  preferDinA4: boolean
): QuadCandidate | null {
  const visited = new Uint8Array(w * h);
  const imgArea = w * h;
  const queue = new Int32Array(imgArea);
  let best: QuadCandidate | null = null;

  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      const start = y * w + x;
      if (mask[start] === 0 || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      const boundaryPts: CornerPoint[] = [];
      let touchesLeft = false;
      let touchesRight = false;
      let touchesTop = false;
      let touchesBottom = false;
      let borderTouchCount = 0;
      let lumSum = 0;

      while (head < tail) {
        const idx = queue[head++];
        const px = idx % w;
        const py = (idx - px) / w;
        lumSum += L[idx];

        if (px <= 1) touchesLeft = true;
        if (px >= w - 2) touchesRight = true;
        if (py <= 1) touchesTop = true;
        if (py >= h - 2) touchesBottom = true;

        const atFrame = px <= 1 || px >= w - 2 || py <= 1 || py >= h - 2;
        if (atFrame) borderTouchCount++;

        const isBoundary =
          atFrame ||
          mask[idx - 1] === 0 ||
          mask[idx + 1] === 0 ||
          mask[idx - w] === 0 ||
          mask[idx + w] === 0;

        if (isBoundary) {
          boundaryPts.push({ x: px, y: py });
        }

        const neighbors = [idx - 1, idx + 1, idx - w, idx + w];
        for (let n = 0; n < 4; n++) {
          const nIdx = neighbors[n];
          if (nIdx >= 0 && nIdx < imgArea && mask[nIdx] === 1 && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }

      const compRatio = tail / imgArea;
      if (compRatio < 0.1 || compRatio > 0.95) continue;
      if (boundaryPts.length < 20) continue;

      const sidesTouched =
        (touchesLeft ? 1 : 0) +
        (touchesRight ? 1 : 0) +
        (touchesTop ? 1 : 0) +
        (touchesBottom ? 1 : 0);
      if (sidesTouched >= 3 && borderTouchCount > boundaryPts.length * 0.35) continue;

      const hull = convexHull(boundaryPts);
      if (hull.length < 4) continue;

      const rawQuad = extractBestQuadFromHull(hull, w, h, preferDinA4);
      if (!rawQuad) continue;

      // Fit trimmed straight lines along the actual middle 12%..88% of each boundary edge
      // so single corner shadows or paper waves never skew the entire edge!
      const quad = fitTrimmedLinesToMaskBoundary(rawQuad, boundaryPts, w, h, preferDinA4);

      const quadArea = polygonArea(quad);
      const quadRatio = quadArea / imgArea;
      if (quadRatio < 0.1 || quadRatio > 0.95) continue;
      if (isFullImageFrame(quad, w, h) && quadRatio > 0.93) continue;

      const meanLum = lumSum / tail;
      const lumDiffBonus = 1 + Math.min(0.35, Math.abs(meanLum - bg.L) / 100);
      const edgeSupport = computeQuadEdgeSupport(quad, grad, w, h);
      const geomScore = scoreQuadGeometry(quad, w, h, preferDinA4);
      const score = geomScore * lumDiffBonus * (0.55 + 0.45 * edgeSupport);

      if (!best || score > best.score) {
        best = { pts: quad, score, method };
      }
    }
  }

  return best;
}

function extractBestQuadFromHull(
  hull: CornerPoint[],
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCorners | null {
  if (hull.length < 4) return null;

  const minRect = computeMinAreaRect(hull);
  const dx = minRect[1].x - minRect[0].x;
  const dy = minRect[1].y - minRect[0].y;
  const angle = Math.atan2(dy, dx);
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);

  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const rotPts = hull.map((p) => {
    const u = p.x * cos - p.y * sin;
    const v = p.x * sin + p.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    return { p, u, v };
  });

  const rectTargets = [
    { u: minU, v: minV },
    { u: maxU, v: minV },
    { u: maxU, v: maxV },
    { u: minU, v: maxV },
  ];

  const extremePts = rectTargets.map((target) => {
    let bestPt = rotPts[0].p;
    let bestDist = Infinity;
    for (const item of rotPts) {
      const d = Math.hypot(item.u - target.u, item.v - target.v);
      if (d < bestDist) {
        bestDist = d;
        bestPt = item.p;
      }
    }
    return bestPt;
  });

  const uniqueKeys = new Set(extremePts.map((p) => `${Math.round(p.x)}_${Math.round(p.y)}`));
  if (uniqueKeys.size === 4 && isPlausibleQuad(extremePts, w, h, preferDinA4)) {
    return orderCornersClockwise(extremePts);
  }

  const clampedRect = minRect.map((p) => ({
    x: Math.max(0, Math.min(w - 1, p.x)),
    y: Math.max(0, Math.min(h - 1, p.y)),
  }));
  if (isPlausibleQuad(clampedRect, w, h, preferDinA4)) {
    return orderCornersClockwise(clampedRect);
  }

  return null;
}

function computeMinAreaRect(hull: CornerPoint[]): QuadCorners {
  let minArea = Infinity;
  let bestCorners: QuadCorners = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];

  for (let i = 0; i < hull.length; i++) {
    const p1 = hull[i];
    const p2 = hull[(i + 1) % hull.length];
    const edgeAngle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const cos = Math.cos(-edgeAngle);
    const sin = Math.sin(-edgeAngle);

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of hull) {
      const rx = p.x * cos - p.y * sin;
      const ry = p.x * sin + p.y * cos;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
    }

    const area = (maxX - minX) * (maxY - minY);
    if (area < minArea) {
      minArea = area;
      const invCos = Math.cos(edgeAngle);
      const invSin = Math.sin(edgeAngle);
      const toWorld = (rx: number, ry: number): CornerPoint => ({
        x: rx * invCos - ry * invSin,
        y: rx * invSin + ry * invCos,
      });
      bestCorners = orderCornersClockwise([
        toWorld(minX, minY),
        toWorld(maxX, minY),
        toWorld(maxX, maxY),
        toWorld(minX, maxY),
      ]);
    }
  }

  return bestCorners;
}

function applyInwardInset(quad: QuadCorners, insetPx: number, w: number, h: number): QuadCorners {
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;

  return quad.map((p) => {
    const dx = cx - p.x;
    const dy = cy - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 10) return { ...p };
    const nx = p.x + (dx / len) * insetPx;
    const ny = p.y + (dy / len) * insetPx;
    return {
      x: Math.max(0, Math.min(w - 1, nx)),
      y: Math.max(0, Math.min(h - 1, ny)),
    };
  }) as QuadCorners;
}

function isFullImageFrame(pts: CornerPoint[], w: number, h: number): boolean {
  let edgeCorners = 0;
  for (const p of pts) {
    if (p.x <= w * 0.015 || p.x >= w * 0.985 || p.y <= h * 0.015 || p.y >= h * 0.985) {
      edgeCorners++;
    }
  }
  return edgeCorners >= 4;
}

function isPlausibleQuad(
  pts: CornerPoint[],
  w: number,
  h: number,
  preferDinA4: boolean
): boolean {
  if (pts.length !== 4) return false;
  const ordered = orderCornersClockwise(pts);
  const imgArea = w * h;
  const area = polygonArea(ordered);
  if (area < imgArea * 0.1 || area > imgArea * 0.95) return false;

  const minAngle = preferDinA4 ? 64 : 45;
  const maxAngle = preferDinA4 ? 116 : 135;

  for (let i = 0; i < 4; i++) {
    const p0 = ordered[(i + 3) % 4];
    const p1 = ordered[i];
    const p2 = ordered[(i + 1) % 4];
    const v1x = p0.x - p1.x;
    const v1y = p0.y - p1.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < Math.min(w, h) * 0.12 || len2 < Math.min(w, h) * 0.12) return false;

    const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2)));
    const angle = (Math.acos(cos) * 180) / Math.PI;
    if (angle < minAngle || angle > maxAngle) return false;
  }

  return true;
}

function tryOpenCvMultiMaskDetection(
  cv: Record<string, any>,
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCorners | null {
  const matsToDelete: any[] = [];
  const track = <T,>(m: T): T => {
    matsToDelete.push(m);
    return m;
  };

  try {
    const src = track(cv.imread(canvas));
    const maskCandidates: any[] = [];

    const rgb = track(new cv.Mat());
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    const hsvMat = track(new cv.Mat());
    cv.cvtColor(rgb, hsvMat, cv.COLOR_RGB2HSV);
    const hsvPlanes = track(new cv.MatVector());
    cv.split(hsvMat, hsvPlanes);
    const sat = track(hsvPlanes.get(1));
    const satBlur = track(new cv.Mat());
    cv.GaussianBlur(sat, satBlur, new cv.Size(5, 5), 0);
    const satThresh = track(new cv.Mat());
    cv.threshold(satBlur, satThresh, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    const kernel = track(cv.Mat.ones(7, 7, cv.CV_8U));
    const satClosed = track(new cv.Mat());
    cv.morphologyEx(satThresh, satClosed, cv.MORPH_CLOSE, kernel);
    maskCandidates.push(satClosed);

    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
    const blurred = track(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    const otsu = track(new cv.Mat());
    cv.threshold(blurred, otsu, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    const otsuClosed = track(new cv.Mat());
    cv.morphologyEx(otsu, otsuClosed, cv.MORPH_CLOSE, kernel);
    maskCandidates.push(otsuClosed);

    const edges = track(new cv.Mat());
    cv.Canny(blurred, edges, 35, 110);
    const dilated = track(new cv.Mat());
    cv.dilate(edges, dilated, kernel);
    maskCandidates.push(dilated);

    const imgArea = w * h;
    const minArea = imgArea * 0.1;
    const maxArea = imgArea * 0.95;
    let bestScore = 0;
    let bestPts: QuadCorners | null = null;

    for (const mask of maskCandidates) {
      const contours = track(new cv.MatVector());
      const hierarchy = track(new cv.Mat());
      cv.findContours(mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        try {
          const area = cv.contourArea(cnt);
          if (area < minArea || area > maxArea) continue;

          const peri = cv.arcLength(cnt, true);
          const approx = new cv.Mat();
          let pts: CornerPoint[] | null = null;
          try {
            cv.approxPolyDP(cnt, approx, 0.025 * peri, true);
            if (approx.rows === 4) {
              pts = [];
              for (let r = 0; r < 4; r++) {
                pts.push({
                  x: approx.intPtr(r, 0)[0],
                  y: approx.intPtr(r, 0)[1],
                });
              }
            } else {
              const rect = cv.minAreaRect(cnt);
              const verts = cv.RotatedRect.points(rect);
              if (Array.isArray(verts) && verts.length === 4) {
                pts = verts.map((v: { x: number; y: number }) => ({ x: v.x, y: v.y }));
              }
            }
          } finally {
            approx.delete();
          }

          if (pts && isPlausibleQuad(pts, w, h, preferDinA4) && !isFullImageFrame(pts, w, h)) {
            const ordered = orderCornersClockwise(pts);
            const score = scoreQuadGeometry(ordered, w, h, preferDinA4);
            if (score > bestScore) {
              bestScore = score;
              bestPts = ordered;
            }
          }
        } finally {
          cnt.delete();
        }
      }
    }

    if (!bestPts) return null;
    const zeroGrad = new Float32Array(w * h);
    const regularized = regularizeQuadSkew(bestPts, zeroGrad, w, h, preferDinA4);
    const insetPts = applyInwardInset(regularized, EDGE_INSET_PX, w, h);
    return orderCornersClockwise(
      insetPts.map((p) => ({ x: clamp01(p.x / w), y: clamp01(p.y / h) }))
    );
  } catch {
    return null;
  } finally {
    for (const m of matsToDelete) {
      try {
        m?.delete?.();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

function rgbToFastLab(r: number, g: number, b: number): LabColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const maxC = Math.max(rn, gn, bn);
  const minC = Math.min(rn, gn, bn);
  const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

  const rl = rn > 0.04045 ? Math.pow((rn + 0.055) / 1.055, 2.2) : rn / 12.92;
  const gl = gn > 0.04045 ? Math.pow((gn + 0.055) / 1.055, 2.2) : gn / 12.92;
  const bl = bn > 0.04045 ? Math.pow((bn + 0.055) / 1.055, 2.2) : bn / 12.92;

  const x = (0.4124 * rl + 0.3576 * gl + 0.1805 * bl) / 0.95047;
  const y = 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  const z = (0.0193 * rl + 0.1192 * gl + 0.9505 * bl) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
    S: sat,
  };
}

function estimateBorderBackground(
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  S: Float32Array,
  w: number,
  h: number
): BgStats {
  const marginX = Math.max(3, Math.round(w * 0.035));
  const marginY = Math.max(3, Math.round(h * 0.035));

  const ls: number[] = [];
  const as: number[] = [];
  const bs: number[] = [];
  const ss: number[] = [];

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (x < marginX || x >= w - marginX || y < marginY || y >= h - marginY) {
        const idx = y * w + x;
        ls.push(L[idx]);
        as.push(A[idx]);
        bs.push(B[idx]);
        ss.push(S[idx]);
      }
    }
  }

  return {
    L: median(ls),
    a: median(as),
    b: median(bs),
    S: median(ss),
  };
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((x, y) => x - y);
  return sorted[Math.floor(sorted.length / 2)];
}

function computeColorDistanceMask(
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  S: Float32Array,
  bg: BgStats,
  w: number,
  h: number
): Uint8Array {
  const total = w * h;
  const dist = new Float32Array(total);
  let maxDist = 1;

  for (let i = 0; i < total; i++) {
    const dL = L[i] - bg.L;
    const da = A[i] - bg.a;
    const db = B[i] - bg.b;
    const dS = (S[i] - bg.S) * 65;
    const d = Math.hypot(dL * 0.8, da * 1.45, db * 1.45, dS);
    dist[i] = d;
    if (d > maxDist) maxDist = d;
  }

  const hist = new Uint32Array(256);
  for (let i = 0; i < total; i++) {
    hist[Math.min(255, Math.floor((dist[i] / maxDist) * 255))]++;
  }

  const binThresh = otsuBinFromHistogram(hist, total);
  const absThresh = Math.max(8, (binThresh / 255) * maxDist);

  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    mask[i] = dist[i] >= absThresh ? 1 : 0;
  }
  return mask;
}

function computeOtsuBrightMask(L: Float32Array, w: number, h: number): Uint8Array {
  const total = w * h;
  const hist = new Uint32Array(256);
  for (let i = 0; i < total; i++) {
    hist[Math.min(255, Math.max(0, Math.round((L[i] / 100) * 255)))]++;
  }

  const bin = otsuBinFromHistogram(hist, total);
  const threshL = (bin / 255) * 100;

  const mask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    mask[i] = L[i] >= threshL ? 1 : 0;
  }
  return mask;
}

function otsuBinFromHistogram(hist: Uint32Array, total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

function morphClose(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  let cur = src;
  for (let r = 0; r < radius; r++) cur = dilateBinary(cur, w, h);
  for (let r = 0; r < radius; r++) cur = erodeBinary(cur, w, h);
  return cur;
}

function erodeBinary(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = r + x;
      if (
        src[idx] &&
        src[idx - 1] &&
        src[idx + 1] &&
        src[idx - w] &&
        src[idx + w] &&
        src[idx - w - 1] &&
        src[idx - w + 1] &&
        src[idx + w - 1] &&
        src[idx + w + 1]
      ) {
        dst[idx] = 1;
      }
    }
  }
  return dst;
}

function sobelX(arr: Float32Array, i: number, w: number): number {
  return (
    -arr[i - w - 1] +
    arr[i - w + 1] -
    2 * arr[i - 1] +
    2 * arr[i + 1] -
    arr[i + w - 1] +
    arr[i + w + 1]
  );
}

function sobelY(arr: Float32Array, i: number, w: number): number {
  return (
    -arr[i - w - 1] -
    2 * arr[i - w] -
    arr[i - w + 1] +
    arr[i + w - 1] +
    2 * arr[i + w] +
    arr[i + w + 1]
  );
}

function findQuadViaBorderFloodFill(
  L: Float32Array,
  A: Float32Array,
  B: Float32Array,
  bg: BgStats,
  grad: Float32Array,
  w: number,
  h: number,
  preferDinA4: boolean
): QuadCandidate | null {
  const total = w * h;
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (isBg[idx]) return;
    const d = Math.hypot((L[idx] - bg.L) * 0.85, (A[idx] - bg.a) * 1.3, (B[idx] - bg.b) * 1.3);
    if (d < 12) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const px = idx % w;
    const py = (idx - px) / w;

    const neighbors = [
      px > 0 ? idx - 1 : -1,
      px < w - 1 ? idx + 1 : -1,
      py > 0 ? idx - w : -1,
      py < h - 1 ? idx + w : -1,
    ];

    for (let n = 0; n < 4; n++) {
      const nIdx = neighbors[n];
      if (nIdx === -1 || isBg[nIdx]) continue;
      const d = Math.hypot(
        (L[nIdx] - bg.L) * 0.85,
        (A[nIdx] - bg.a) * 1.3,
        (B[nIdx] - bg.b) * 1.3
      );
      if (d < 13) {
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  const fgMask = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    fgMask[i] = isBg[i] ? 0 : 1;
  }

  const closedFg = morphClose(fgMask, w, h, 2);
  return findLargestComponentQuad(closedFg, grad, L, bg, w, h, 'floodfill', preferDinA4);
}

function scoreQuadGeometry(
  pts: QuadCorners,
  w: number,
  h: number,
  preferDinA4: boolean
): number {
  const area = polygonArea(pts);
  const imgArea = w * h;

  const wTop = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const wBot = Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y);
  const hLeft = Math.hypot(pts[3].x - pts[0].x, pts[3].y - pts[0].y);
  const hRight = Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y);

  const avgW = (wTop + wBot) / 2;
  const avgH = (hLeft + hRight) / 2;
  const aspect = Math.max(avgW, avgH) / Math.max(1, Math.min(avgW, avgH));

  // Rectangularity: penalize skewed trapezoids where top vs bottom or left vs right differ heavily
  const hSym = 1 - Math.abs(wTop - wBot) / Math.max(1, Math.max(wTop, wBot));
  const vSym = 1 - Math.abs(hLeft - hRight) / Math.max(1, Math.max(hLeft, hRight));
  const symScore = Math.max(0.4, hSym * vSym);

  const a4Delta = Math.abs(aspect - Math.SQRT2);
  const aspectBonus = preferDinA4
    ? 1 + Math.max(-0.25, 0.55 - a4Delta * 0.6)
    : 1 + Math.max(0, 0.25 - a4Delta * 0.25);

  return (area / imgArea) * symScore * aspectBonus;
}

function computeQuadEdgeSupport(
  pts: QuadCorners,
  grad: Float32Array,
  w: number,
  h: number
): number {
  let strongSamples = 0;
  let totalSamples = 0;

  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const steps = 28;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const cx = Math.round(a.x + (b.x - a.x) * t);
      const cy = Math.round(a.y + (b.y - a.y) * t);

      let localMax = 0;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const sx = cx + dx;
          const sy = cy + dy;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const g = grad[sy * w + sx];
            if (g > localMax) localMax = g;
          }
        }
      }
      totalSamples++;
      if (localMax > 7) strongSamples++;
    }
  }

  return totalSamples > 0 ? strongSamples / totalSamples : 0;
}

function gaussianBlur5x5(src: Float32Array, w: number, h: number): Float32Array {
  const kernel = [1, 4, 6, 4, 1];
  const temp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        const cx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        sum += src[rowOffset + cx] * kernel[k + 2];
      }
      temp[rowOffset + x] = sum / 16;
    }
  }

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) {
        const cy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        sum += temp[cy * w + x] * kernel[k + 2];
      }
      dst[rowOffset + x] = sum / 16;
    }
  }

  return dst;
}

function dilateBinary(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const r = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = r + x;
      if (
        src[idx] ||
        src[idx - 1] ||
        src[idx + 1] ||
        src[idx - w] ||
        src[idx + w] ||
        src[idx - w - 1] ||
        src[idx - w + 1] ||
        src[idx + w - 1] ||
        src[idx + w + 1]
      ) {
        dst[idx] = 1;
      }
    }
  }
  return dst;
}

function convexHull(points: CornerPoint[]): CornerPoint[] {
  const pts = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  if (pts.length <= 3) return pts;

  const cross = (o: CornerPoint, a: CornerPoint, b: CornerPoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: CornerPoint[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: CornerPoint[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function polygonArea(pts: CornerPoint[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

export function warpDocumentPerspective(
  sourceCanvas: HTMLCanvasElement,
  corners: QuadCorners,
  forceDinA4: boolean
): HTMLCanvasElement {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  const srcPts = corners.map((c) => ({ x: c.x * srcW, y: c.y * srcH }));
  const [tl, tr, br, bl] = srcPts;

  const wTop = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const wBot = Math.hypot(br.x - bl.x, br.y - bl.y);
  const hLeft = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const hRight = Math.hypot(br.x - tr.x, br.y - tr.y);

  let outW = Math.max(100, Math.round((wTop + wBot) / 2));
  let outH = Math.max(100, Math.round((hLeft + hRight) / 2));

  if (forceDinA4) {
    const a4Ratio = Math.SQRT2;
    if (outH >= outW) {
      outW = Math.round(outH / a4Ratio);
    } else {
      outH = Math.round(outW / a4Ratio);
    }
  }

  const scale = Math.min(1, WARP_MAX_DIM / Math.max(outW, outH));
  outW = Math.max(64, Math.round(outW * scale));
  outH = Math.max(64, Math.round(outH * scale));

  const dstPts = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const hMat = computeHomography(dstPts, srcPts);

  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });

  if (!srcCtx || !outCtx || !hMat) {
    if (outCtx) outCtx.drawImage(sourceCanvas, 0, 0, outW, outH);
    return outCanvas;
  }

  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
  const outImg = outCtx.createImageData(outW, outH);
  const dstData = outImg.data;

  const h0 = hMat[0], h1 = hMat[1], h2 = hMat[2];
  const h3 = hMat[3], h4 = hMat[4], h5 = hMat[5];
  const h6 = hMat[6], h7 = hMat[7];

  const maxSx = srcW - 1;
  const maxSy = srcH - 1;

  for (let dy = 0; dy < outH; dy++) {
    const rowBase = dy * outW * 4;
    const h1y2 = h1 * dy + h2;
    const h4y5 = h4 * dy + h5;
    const h7y1 = h7 * dy + 1;

    for (let dx = 0; dx < outW; dx++) {
      const denom = h6 * dx + h7y1;
      const sx = (h0 * dx + h1y2) / denom;
      const sy = (h3 * dx + h4y5) / denom;

      const csx = sx < 0 ? 0 : sx > maxSx ? maxSx : sx;
      const csy = sy < 0 ? 0 : sy > maxSy ? maxSy : sy;

      const x0 = csx | 0;
      const y0 = csy | 0;
      const x1 = x0 < maxSx ? x0 + 1 : maxSx;
      const y1 = y0 < maxSy ? y0 + 1 : maxSy;

      const fx = csx - x0;
      const fy = csy - y0;
      const invFx = 1 - fx;
      const invFy = 1 - fy;

      const w00 = invFx * invFy;
      const w10 = fx * invFy;
      const w01 = invFx * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const outIdx = rowBase + dx * 4;
      dstData[outIdx] =
        srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      dstData[outIdx + 1] =
        srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
      dstData[outIdx + 2] =
        srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
      dstData[outIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

function computeHomography(
  from: Array<{ x: number; y: number }>,
  to: Array<{ x: number; y: number }>
): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = from[i].x;
    const v = from[i].y;
    const x = to[i].x;
    const y = to[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }
    if (maxVal < 1e-10) return null;

    if (maxRow !== col) {
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];
    }

    const pivot = A[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < n; k++) {
        A[row][k] -= factor * A[col][k];
      }
      b[row] -= factor * b[col];
    }
  }

  const h = new Array<number>(8);
  for (let row = n - 1; row >= 0; row--) {
    let sum = b[row];
    for (let k = row + 1; k < n; k++) {
      sum -= A[row][k] * h[k];
    }
    h[row] = sum / A[row][row];
  }

  return h;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function cloneQuad(q: QuadCorners): QuadCorners {
  return [
    { ...q[0] },
    { ...q[1] },
    { ...q[2] },
    { ...q[3] },
  ];
}
