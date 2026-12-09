import React, { useEffect, useRef, useState } from 'react';
import { Check, FileEdit, X } from 'lucide-react';

interface RenameModalProps {
  isOpen: boolean;
  initialFileName: string;
  initialSheetName?: string;
  showSheetField?: boolean;
  title?: string;
  onClose: () => void;
  onConfirm: (newFileName: string, newSheetName?: string) => void;
}

export const RenameModal: React.FC<RenameModalProps> = ({
  isOpen,
  initialFileName,
  initialSheetName = '',
  showSheetField = true,
  title = 'Ubah Nama File & Sheet',
  onClose,
  onConfirm,
}) => {
  const [fileNameDraft, setFileNameDraft] = useState('');
  const [sheetNameDraft, setSheetNameDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setFileNameDraft(initialFileName.replace(/\.xlsx$/i, ''));
      setSheetNameDraft(initialSheetName);
      setError(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 40);
    }
  }, [isOpen, initialFileName, initialSheetName]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedBase = fileNameDraft
      .trim()
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\.xlsx$/i, '');

    if (!cleanedBase) {
      setError('Nama file tidak boleh kosong.');
      return;
    }

    let cleanedSheet = sheetNameDraft.trim().replace(/[\\/*?:[\]]/g, '_');
    if (showSheetField && !cleanedSheet) {
      setError('Nama sheet tidak boleh kosong.');
      return;
    }
    if (cleanedSheet.length > 31) {
      cleanedSheet = cleanedSheet.slice(0, 31);
    }

    onConfirm(`${cleanedBase}.xlsx`, showSheetField ? cleanedSheet : undefined);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <FileEdit className="w-4 h-4" />
            </div>
            <h2
              className="text-sm font-bold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="rename-file-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Nama File Excel
            </label>
            <div className="flex items-center rounded-xl border border-slate-300 focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/15 bg-white overflow-hidden">
              <input
                id="rename-file-input"
                ref={inputRef}
                type="text"
                value={fileNameDraft}
                onChange={(e) => {
                  setFileNameDraft(e.target.value);
                  setError(null);
                }}
                placeholder="Nama file..."
                className="flex-1 px-3 py-2.5 text-sm text-slate-900 bg-transparent outline-none min-w-0"
              />
              <span
                className="px-3 py-2.5 bg-slate-100 border-l border-slate-200 text-xs font-semibold text-slate-500 shrink-0"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                .xlsx
              </span>
            </div>
          </div>

          {showSheetField && (
            <div className="space-y-1.5">
              <label
                htmlFor="rename-sheet-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Nama Sheet Aktif (maks. 31 karakter)
              </label>
              <input
                id="rename-sheet-input"
                type="text"
                maxLength={31}
                value={sheetNameDraft}
                onChange={(e) => {
                  setSheetNameDraft(e.target.value);
                  setError(null);
                }}
                placeholder="Nama sheet..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 text-sm text-slate-900 bg-white outline-none"
              />
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-rose-600">{error}</p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              <Check className="w-4 h-4" />
              <span>Simpan Nama</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
