import React, { useRef, useState } from 'react';
import { FolderOpen, PenTool, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { SavedDraft, SavedSignature } from '../types/pdf';
import { formatBytes } from '../utils/pdfEngine';

interface DraftsAndSignaturesViewProps {
  drafts: SavedDraft[];
  onLoadDraft: (draft: SavedDraft) => void;
  onDeleteDraft: (id: string) => void;
  signatures: SavedSignature[];
  onSaveSignature: (label: string, dataUrl: string) => void;
  onDeleteSignature: (id: string) => void;
}

export const DraftsAndSignaturesView: React.FC<DraftsAndSignaturesViewProps> = ({
  drafts,
  onLoadDraft,
  onDeleteDraft,
  signatures,
  onSaveSignature,
  onDeleteSignature,
}) => {
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [sigLabel, setSigLabel] = useState('Meine Unterschrift');

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const { x, y } = getCoords(e);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasStroke(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearPad = () => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const savePadSignature = (e: React.FormEvent) => {
    e.preventDefault();
    const canvas = padCanvasRef.current;
    if (!canvas || !hasStroke) return;
    const dataUrl = canvas.toDataURL('image/png');
    onSaveSignature(sigLabel.trim() || 'Unterschrift', dataUrl);
    clearPad();
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-5 pb-28 md:pb-12">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        {/* Saved Drafts Section */}
        <section>
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Gespeicherte Entwürfe
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Lokal auf diesem Gerät abgelegt · Jederzeit offline fortsetzen
            </p>
          </div>

          {drafts.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-[#131822]">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Keine gespeicherten Entwürfe vorhanden
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Nutzen Sie im Organisator „Entwurf sichern“, um mehrseitige Zusammenstellungen lokal abzulegen.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {drafts.map((draft) => (
                <li
                  key={draft.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#131822]"
                >
                  <button
                    type="button"
                    onClick={() => onLoadDraft(draft)}
                    className="flex min-h-[44px] flex-1 items-center gap-3 text-left min-w-0"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <FolderOpen className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {draft.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {draft.pageCount} {draft.pageCount === 1 ? 'Seite' : 'Seiten'} ·{' '}
                        {formatBytes(draft.totalBytes)}
                      </div>
                    </div>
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

        {/* Local Signatures Section */}
        <section>
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Gespeicherte Unterschriften
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Werden lokal als transparente PNGs im Browser gesichert
            </p>
          </div>

          {/* Signature Pad */}
          <form
            onSubmit={savePadSignature}
            className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#131822]"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <label
                htmlFor="signature-label-input"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Neue Unterschrift zeichnen
              </label>
              <button
                type="button"
                onClick={clearPad}
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Leeren</span>
              </button>
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden">
              <canvas
                ref={padCanvasRef}
                width={640}
                height={220}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="w-full h-36 touch-none cursor-crosshair block"
              />
            </div>

            <div className="mt-3 flex flex-col sm:flex-row gap-2">
              <input
                id="signature-label-input"
                type="text"
                value={sigLabel}
                onChange={(e) => setSigLabel(e.target.value)}
                placeholder="Bezeichnung (z. B. Unterschrift)"
                className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-red-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="submit"
                disabled={!hasStroke}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 transition-colors shrink-0"
              >
                <Save className="h-4 w-4" />
                <span>Speichern</span>
              </button>
            </div>
          </form>

          {/* Saved Signatures List */}
          {signatures.length > 0 && (
            <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {signatures.map((sig) => (
                <li
                  key={sig.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#131822]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="rounded-lg bg-white p-2 border border-slate-100 flex items-center justify-center h-14">
                      <img
                        src={sig.dataUrl}
                        alt={sig.label}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                      <PenTool className="h-3 w-3 text-slate-400 shrink-0" />
                      <span className="truncate">{sig.label}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteSignature(sig.id)}
                    aria-label={`Unterschrift ${sig.label} löschen`}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
