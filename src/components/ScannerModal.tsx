import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Crop,
  Maximize,
  RotateCw,
  Scan,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import type { PageRotation, ScanFilter } from '../types/pdf';
import {
  cloneQuad,
  detectDocumentCorners,
  FULL_FRAME_CORNERS,
  orderCornersClockwise,
  warpDocumentPerspective,
  type QuadCorners,
} from '../utils/documentDetector';
import {
  canvasToJpegBytes,
  loadImageForScanner,
  renderScannedPreview,
} from '../utils/imageScanner';

interface ScannerModalProps {
  file: File;
  onCancel: () => void;
  onAttachPage: (jpegBytes: Uint8Array, title: string) => Promise<void>;
}

type ScannerStep = 'crop' | 'enhance';
type AutoEdgeStatus = 'detected' | 'fallback' | 'fullframe';

interface ImageRenderBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

const FILTER_OPTIONS: Array<{ id: ScanFilter; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'document', label: 'Dokument (S/W)' },
  { id: 'grayscale', label: 'Graustufen' },
  { id: 'brighten', label: 'Aufhellen' },
];

export const ScannerModal: React.FC<ScannerModalProps> = ({
  file,
  onCancel,
  onAttachPage,
}) => {
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rectifiedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const enhancePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageOverlayRef = useRef<HTMLDivElement | null>(null);
  const hasManualCornerEditRef = useRef<boolean>(false);

  const [originalImgUrl, setOriginalImgUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [imgBox, setImgBox] = useState<ImageRenderBox>({ left: 0, top: 0, width: 0, height: 0 });

  const [step, setStep] = useState<ScannerStep>('crop');
  const [corners, setCorners] = useState<QuadCorners>(() => cloneQuad(FULL_FRAME_CORNERS));
  const [edgeStatus, setEdgeStatus] = useState<AutoEdgeStatus>('detected');
  const [forceDinA4, setForceDinA4] = useState<boolean>(true);
  const [showLoupe, setShowLoupe] = useState<boolean>(true);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const [filter, setFilter] = useState<ScanFilter>('document');
  const [rotation, setRotation] = useState<PageRotation>(0);

  const [isLoadingImage, setIsLoadingImage] = useState(true);
  const [isWarping, setIsWarping] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Compute exact rendered <img> rectangle accounting for object-contain letterboxing
  const recomputeImageRenderBox = useCallback(() => {
    const container = stageContainerRef.current;
    if (!container || naturalSize.w <= 0 || naturalSize.h <= 0) return;

    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const containerAspect = cw / ch;
    const imgAspect = naturalSize.w / naturalSize.h;

    let renderW = cw;
    let renderH = ch;
    let left = 0;
    let top = 0;

    if (imgAspect > containerAspect) {
      renderW = cw;
      renderH = cw / imgAspect;
      top = (ch - renderH) / 2;
    } else {
      renderH = ch;
      renderW = ch * imgAspect;
      left = (cw - renderW) / 2;
    }

    setImgBox({ left, top, width: renderW, height: renderH });
  }, [naturalSize.h, naturalSize.w]);

  useEffect(() => {
    recomputeImageRenderBox();
    const container = stageContainerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', recomputeImageRenderBox);
      return () => window.removeEventListener('resize', recomputeImageRenderBox);
    }
    const ro = new ResizeObserver(() => recomputeImageRenderBox());
    ro.observe(container);
    return () => ro.disconnect();
  }, [recomputeImageRenderBox, step, isLoadingImage]);

  // Load unrotated photo into canvas & run initial Auto-Rand edge detection
  useEffect(() => {
    let active = true;
    let createdBlobUrl: string | null = null;
    setIsLoadingImage(true);
    setError(null);
    setStep('crop');
    setRotation(0);

    loadImageForScanner(file)
      .then((srcCanvas) => {
        if (!active) return;
        originalCanvasRef.current = srcCanvas;
        setNaturalSize({ w: srcCanvas.width, h: srcCanvas.height });

        const detection = detectDocumentCorners(srcCanvas, { preferDinA4: true });
        hasManualCornerEditRef.current = false;
        setCorners(detection.corners);
        setEdgeStatus(detection.detected ? 'detected' : 'fallback');

        srcCanvas.toBlob(
          (blob) => {
            if (!active) return;
            if (blob) {
              createdBlobUrl = URL.createObjectURL(blob);
              setOriginalImgUrl(createdBlobUrl);
            } else {
              setOriginalImgUrl(srcCanvas.toDataURL('image/jpeg', 0.92));
            }
            setIsLoadingImage(false);
          },
          'image/jpeg',
          0.92
        );
      })
      .catch((err) => {
        if (!active) return;
        setIsLoadingImage(false);
        setError(err instanceof Error ? err.message : 'Foto konnte nicht geladen werden.');
      });

    return () => {
      active = false;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [file]);

  // Draw enhanced preview whenever enhance step, filter, or rotation changes
  useEffect(() => {
    if (step !== 'enhance') return;
    const src = rectifiedCanvasRef.current || originalCanvasRef.current;
    const dst = enhancePreviewCanvasRef.current;
    if (!src || !dst) return;
    renderScannedPreview(src, dst, filter, rotation);
  }, [step, filter, rotation]);

  // Update magnifier loupe while dragging a corner handle
  useEffect(() => {
    if (!showLoupe || draggingIndex === null || step !== 'crop') return;
    const src = originalCanvasRef.current;
    const loupe = loupeCanvasRef.current;
    if (!src || !loupe) return;

    const pt = corners[draggingIndex];
    const ctx = loupe.getContext('2d');
    if (!ctx) return;

    const loupeSize = loupe.width;
    const sampleRadius = Math.max(36, Math.round(Math.min(src.width, src.height) * 0.085));
    const sx = pt.x * src.width;
    const sy = pt.y * src.height;

    ctx.fillStyle = '#0B0E14';
    ctx.fillRect(0, 0, loupeSize, loupeSize);

    ctx.drawImage(
      src,
      sx - sampleRadius,
      sy - sampleRadius,
      sampleRadius * 2,
      sampleRadius * 2,
      0,
      0,
      loupeSize,
      loupeSize
    );

    const mid = loupeSize / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mid - 14, mid);
    ctx.lineTo(mid + 14, mid);
    ctx.moveTo(mid, mid - 14);
    ctx.lineTo(mid, mid + 14);
    ctx.stroke();

    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mid, mid, 6, 0, Math.PI * 2);
    ctx.stroke();
  }, [draggingIndex, corners, step, showLoupe]);

  const dinA4OrientationLabel = useMemo(() => {
    const wRatio = naturalSize.w || 3;
    const hRatio = naturalSize.h || 4;
    const [tl, tr, br, bl] = corners;
    const avgW =
      (Math.hypot((tr.x - tl.x) * wRatio, (tr.y - tl.y) * hRatio) +
        Math.hypot((br.x - bl.x) * wRatio, (br.y - bl.y) * hRatio)) /
      2;
    const avgH =
      (Math.hypot((bl.x - tl.x) * wRatio, (bl.y - tl.y) * hRatio) +
        Math.hypot((br.x - tr.x) * wRatio, (br.y - tr.y) * hRatio)) /
      2;
    return avgH >= avgW ? 'Hochformat' : 'Querformat';
  }, [corners, naturalSize.h, naturalSize.w]);

  const handleAutoDetect = () => {
    const src = originalCanvasRef.current;
    if (!src) return;
    const detection = detectDocumentCorners(src, { preferDinA4: forceDinA4 });
    hasManualCornerEditRef.current = false;
    setCorners(detection.corners);
    setEdgeStatus(detection.detected ? 'detected' : 'fallback');
  };

  const handleFullFrame = () => {
    hasManualCornerEditRef.current = true;
    setCorners(cloneQuad(FULL_FRAME_CORNERS));
    setEdgeStatus('fullframe');
  };

  const updateCornerFromPointer = (index: number, clientX: number, clientY: number) => {
    const overlay = stageOverlayRef.current;
    if (!overlay) return;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    hasManualCornerEditRef.current = true;

    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

    setCorners((prev) => {
      const next = cloneQuad(prev);
      next[index] = { x: nx, y: ny };
      return next;
    });
  };

  const handleApplyCropAndWarp = () => {
    const src = originalCanvasRef.current;
    if (!src || isWarping) return;

    setIsWarping(true);
    setError(null);

    requestAnimationFrame(() => {
      try {
        const ordered = orderCornersClockwise(corners);
        const warped = warpDocumentPerspective(src, ordered, forceDinA4);
        rectifiedCanvasRef.current = warped;
        setRotation(0);
        setStep('enhance');
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Perspektiv-Entzerrung fehlgeschlagen.'
        );
      } finally {
        setIsWarping(false);
      }
    });
  };

  const handleResetToOriginalCrop = () => {
    setStep('crop');
    setRotation(0);
    setError(null);
  };

  const handleRotate = () => {
    setRotation((prev) => ((prev + 90) % 360) as PageRotation);
  };

  const handleConfirmAttach = async () => {
    if (!enhancePreviewCanvasRef.current || isSaving) return;
    try {
      setIsSaving(true);
      setError(null);
      const jpegBytes = await canvasToJpegBytes(enhancePreviewCanvasRef.current, 0.9);
      const baseTitle = file.name.replace(/\.[^.]+$/, '') || 'Kamera-Scan';
      await onAttachPage(jpegBytes, baseTitle);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
      setIsSaving(false);
    }
  };

  const polygonPointsAttr = corners
    .map((c) => `${(c.x * 100).toFixed(3)},${(c.y * 100).toFixed(3)}`)
    .join(' ');

  const maskPathAttr = `M 0 0 H 100 V 100 H 0 Z M ${(corners[0].x * 100).toFixed(3)} ${(
    corners[0].y * 100
  ).toFixed(3)} L ${(corners[1].x * 100).toFixed(3)} ${(corners[1].y * 100).toFixed(
    3
  )} L ${(corners[2].x * 100).toFixed(3)} ${(corners[2].y * 100).toFixed(3)} L ${(
    corners[3].x * 100
  ).toFixed(3)} ${(corners[3].y * 100).toFixed(3)} Z`;

  const draggedCorner = draggingIndex !== null ? corners[draggingIndex] : null;
  const loupeFlipBelow = draggedCorner ? draggedCorner.y < 0.28 : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-modal-title"
    >
      <div className="flex max-h-[95dvh] w-full sm:max-w-xl flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131822] border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <h2 id="scanner-modal-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
              {step === 'crop' ? 'Dokumentkanten anpassen' : 'Scan optimieren'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {step === 'crop'
                ? 'Eckpunkte ziehen für präzisen Zuschnitt'
                : 'Filter & Ausrichtung wählen'}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {step === 'crop' && (
              <button
                type="button"
                onClick={() => setShowLoupe((prev) => !prev)}
                aria-pressed={showLoupe}
                title="Zoom-Lupe beim Ziehen ein-/ausschalten"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                  showLoupe
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Lupe</span>
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              aria-label="Scan abbrechen"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Auto-Rand Status Indicator */}
        {step === 'crop' && !isLoadingImage && !error && (
          <div
            role="status"
            className={`flex items-center gap-2 px-4 py-2 text-xs font-medium border-b shrink-0 ${
              edgeStatus === 'detected'
                ? 'bg-emerald-50/90 text-emerald-900 border-emerald-200/80 dark:bg-emerald-950/35 dark:text-emerald-200 dark:border-emerald-900/60'
                : edgeStatus === 'fallback'
                ? 'bg-amber-50/90 text-amber-900 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-900/60'
                : 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-800'
            }`}
          >
            {edgeStatus === 'detected' ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Auto-Rand: Kanten erkannt</span>
              </>
            ) : edgeStatus === 'fallback' ? (
              <>
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Auto-Rand: Fallback (bitte Ecken ziehen · dunkler Untergrund hilft)</span>
              </>
            ) : (
              <>
                <Maximize className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>Vollbild-Auswahl aktiv</span>
              </>
            )}
          </div>
        )}

        {/* Main Image / Canvas Stage */}
        <div className="relative flex-1 min-h-0 overflow-hidden bg-[#0E131B] p-4 flex items-center justify-center select-none">
          {error ? (
            <p className="text-sm text-red-400 text-center px-4">{error}</p>
          ) : isLoadingImage || !originalImgUrl ? (
            <div className="py-16 text-sm text-slate-400">Bild &amp; Kanten werden analysiert…</div>
          ) : step === 'crop' ? (
            <div
              ref={stageContainerRef}
              className="relative w-full h-[46dvh] flex items-center justify-center touch-none"
            >
              <img
                src={originalImgUrl}
                alt="Dokument-Vorschau"
                onLoad={recomputeImageRenderBox}
                className="w-full h-full object-contain pointer-events-none select-none"
              />

              {/* Overlay mapped identically to the rendered object-contain image rectangle */}
              {imgBox.width > 0 && imgBox.height > 0 && (
                <div
                  ref={stageOverlayRef}
                  style={{
                    left: `${imgBox.left}px`,
                    top: `${imgBox.top}px`,
                    width: `${imgBox.width}px`,
                    height: `${imgBox.height}px`,
                  }}
                  className="absolute touch-none"
                >
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 h-full w-full pointer-events-none overflow-visible"
                  >
                    <path
                      d={maskPathAttr}
                      fillRule="evenodd"
                      fill="rgba(11, 14, 20, 0.55)"
                    />
                    <polygon
                      points={polygonPointsAttr}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth={3.5}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                    <polygon
                      points={polygonPointsAttr}
                      fill="none"
                      stroke="#DC2626"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>

                  {/* 4 Touch-Friendly Draggable Corner Handles (>= 48x48px) */}
                  {corners.map((corner, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Eckpunkt ${idx + 1} verschieben`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDraggingIndex(idx);
                        updateCornerFromPointer(idx, e.clientX, e.clientY);
                      }}
                      onPointerMove={(e) => {
                        if (draggingIndex !== idx) return;
                        e.preventDefault();
                        updateCornerFromPointer(idx, e.clientX, e.clientY);
                      }}
                      onPointerUp={(e) => {
                        if (draggingIndex === idx) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                          setDraggingIndex(null);
                        }
                      }}
                      onPointerCancel={() => setDraggingIndex(null)}
                      style={{
                        left: `${corner.x * 100}%`,
                        top: `${corner.y * 100}%`,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className="absolute z-20 flex h-12 w-12 items-center justify-center touch-none focus:outline-none cursor-grab active:cursor-grabbing"
                    >
                      <span
                        className={`h-6 w-6 rounded-full border-[3px] border-white shadow-lg transition-transform ${
                          draggingIndex === idx
                            ? 'scale-125 bg-red-600'
                            : 'bg-red-600/90 hover:scale-110'
                        }`}
                      />
                    </button>
                  ))}

                  {/* Floating Zoom Loupe above active corner */}
                  {showLoupe && draggingIndex !== null && draggedCorner && (
                    <div
                      style={{
                        left: `clamp(48px, ${(draggedCorner.x * 100).toFixed(2)}%, calc(100% - 48px))`,
                        top: loupeFlipBelow
                          ? `calc(${(draggedCorner.y * 100).toFixed(2)}% + 36px)`
                          : `calc(${(draggedCorner.y * 100).toFixed(2)}% - 116px)`,
                        transform: 'translateX(-50%)',
                      }}
                      className="pointer-events-none absolute z-30 flex flex-col items-center gap-1"
                    >
                      <canvas
                        ref={loupeCanvasRef}
                        width={132}
                        height={132}
                        className="h-22 w-22 rounded-full border-2 border-white shadow-2xl bg-[#0B0E14]"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <canvas
              ref={enhancePreviewCanvasRef}
              className="max-h-[48dvh] max-w-full rounded-md shadow-xl bg-white"
            />
          )}
        </div>

        {/* Bottom Controls */}
        {step === 'crop' ? (
          <div className="p-4 pb-safe bg-white dark:bg-[#131822] border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleAutoDetect}
                disabled={isLoadingImage || isWarping}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Scan className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                <span>Auto-Rand</span>
              </button>

              <button
                type="button"
                onClick={handleFullFrame}
                disabled={isLoadingImage || isWarping}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Maximize className="h-4 w-4 shrink-0" />
                <span>Vollbild</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !forceDinA4;
                  setForceDinA4(next);
                  const src = originalCanvasRef.current;
                  if (src && !hasManualCornerEditRef.current && edgeStatus !== 'fullframe') {
                    const detection = detectDocumentCorners(src, { preferDinA4: next });
                    setCorners(detection.corners);
                    setEdgeStatus(detection.detected ? 'detected' : 'fallback');
                  }
                }}
                aria-pressed={forceDinA4}
                disabled={isLoadingImage || isWarping}
                title={`DIN A4 Seitenverhältnis (${dinA4OrientationLabel})`}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  forceDinA4
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">DIN A4</span>
              </button>
            </div>

            {forceDinA4 && (
              <div className="text-center text-[11px] text-slate-500 dark:text-slate-400">
                Entzerrung auf DIN A4 ({dinA4OrientationLabel})
              </div>
            )}

            <button
              type="button"
              onClick={handleApplyCropAndWarp}
              disabled={isLoadingImage || isWarping || !!error}
              className="w-full inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40 active:scale-[0.99] transition-all"
            >
              <Crop className="h-4 w-4" />
              <span>{isWarping ? 'Wird entzerrt…' : 'Zuschneiden & entzerren'}</span>
            </button>
          </div>
        ) : (
          <div className="p-4 pb-safe bg-white dark:bg-[#131822] border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Scan-Filter">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold transition-colors border ${
                    filter === opt.id
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleResetToOriginalCrop}
                disabled={isSaving}
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <Undo2 className="h-4 w-4" />
                <span>Zurücksetzen</span>
              </button>

              <button
                type="button"
                onClick={handleRotate}
                disabled={isSaving}
                aria-label="Um 90 Grad drehen"
                className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <RotateCw className="h-4 w-4" />
                <span>Drehen</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmAttach}
                disabled={isSaving || !!error}
                className="flex-1 min-w-[160px] inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40 active:scale-[0.99] transition-all"
              >
                <Check className="h-4 w-4" />
                <span>{isSaving ? 'Wird angefügt…' : 'Als PDF-Seite anfügen'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
