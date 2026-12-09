import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Trash2, X } from 'lucide-react';
import { CellImage } from '../types/spreadsheet';

interface InsertImageModalProps {
  isOpen: boolean;
  activeCellRef: string;
  existingImage?: CellImage;
  onClose: () => void;
  onInsertImage: (image: CellImage, autoFitRow: boolean) => void;
  onRemoveImage: () => void;
}

async function processImageFile(file: File): Promise<CellImage> {
  const isPng = file.type === 'image/png';
  const extension: 'png' | 'jpeg' = isPng ? 'png' : 'jpeg';
  const mime = isPng ? 'image/png' : 'image/jpeg';
  const maxDim = 960;

  const canvas = document.createElement('canvas');

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      }
      bitmap.close();
      const dataUrl = canvas.toDataURL(mime, isPng ? undefined : 0.85);
      return {
        dataUrl,
        extension,
        width: canvas.width,
        height: canvas.height,
        name: file.name,
      };
    } catch {
      // Fallback to Image element
    }
  }

  return await new Promise<CellImage>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL(mime, isPng ? undefined : 0.85);
      resolve({
        dataUrl,
        extension,
        width: canvas.width,
        height: canvas.height,
        name: file.name,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal memuat gambar'));
    };
    img.src = url;
  });
}

export const InsertImageModal: React.FC<InsertImageModalProps> = ({
  isOpen,
  activeCellRef,
  existingImage,
  onClose,
  onInsertImage,
  onRemoveImage,
}) => {
  const [draftImage, setDraftImage] = useState<CellImage | null>(null);
  const [autoFitRow, setAutoFitRow] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraftImage(existingImage ?? null);
      setErrorMsg(null);
    }
  }, [isOpen, existingImage]);

  if (!isOpen) return null;

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const processed = await processImageFile(file);
      setDraftImage(processed);
    } catch {
      setErrorMsg('Gagal memproses gambar. Pastikan format JPG/PNG valid.');
    } finally {
      setIsProcessing(false);
      e.target.value = '';
    }
  };

  const handleConfirm = () => {
    if (!draftImage) return;
    onInsertImage(draftImage, autoFitRow);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90vh] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ImagePlus className="w-4 h-4" />
            </div>
            <div>
              <h2
                className="text-sm font-bold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Sisipkan Gambar (Insert Image)
              </h2>
              <p className="text-xs text-slate-500">
                Sel aktif:{' '}
                <span
                  className="font-semibold text-emerald-700"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {activeCellRef}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelected}
            className="hidden"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileSelected}
            className="hidden"
          />

          {/* Preview Box */}
          {draftImage ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <div className="rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center max-h-60 overflow-hidden">
                <img
                  src={draftImage.dataUrl}
                  alt={draftImage.name || 'Gambar sel'}
                  className="max-h-56 w-auto object-contain rounded-lg"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span className="truncate max-w-[200px]">
                  {draftImage.name || 'Gambar siap disisipkan'}
                </span>
                <span className="tabular-nums" style={{ fontFamily: 'var(--font-mono)' }}>
                  {draftImage.width}×{draftImage.height}px
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-2">
              <ImagePlus className="w-9 h-9 text-emerald-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Pilih atau Foto Gambar untuk Sel {activeCellRef}
              </p>
              <p className="text-xs text-slate-500">
                Gambar tersimpan di dalam sel dan ikut diekspor saat menyimpan ke .xlsx.
              </p>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          {/* Source Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
            >
              <ImagePlus className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{isProcessing ? 'Memuat...' : 'Pilih dari Galeri'}</span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
            >
              <Camera className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Ambil Foto Kamera</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2.5 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFitRow}
              onChange={(e) => setAutoFitRow(e.target.checked)}
              className="rounded accent-emerald-600 w-4 h-4"
            />
            <span>Sesuaikan tinggi baris otomatis agar gambar terlihat jelas</span>
          </label>

          {/* Primary Confirm & Remove */}
          <div className="flex items-center gap-2 pt-1">
            {existingImage && (
              <button
                type="button"
                onClick={() => {
                  onRemoveImage();
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100 min-h-[44px]"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus</span>
              </button>
            )}

            <button
              type="button"
              disabled={!draftImage || isProcessing}
              onClick={handleConfirm}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-40 transition-colors min-h-[44px]"
            >
              <Check className="w-4 h-4" />
              <span>
                {existingImage
                  ? `Simpan Perubahan di ${activeCellRef}`
                  : `Sisipkan ke Sel ${activeCellRef}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
