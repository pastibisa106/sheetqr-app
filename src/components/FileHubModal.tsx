import React, { useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FolderPlus,
  History,
  Pencil,
  Save,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { QrisScanRecord, WorkbookData } from '../types/spreadsheet';

interface FileHubModalProps {
  isOpen: boolean;
  currentWorkbook: WorkbookData;
  savedWorkbooks: WorkbookData[];
  scanHistory: QrisScanRecord[];
  onClose: () => void;
  onImportFile: (file: File) => Promise<void>;
  onCreateBlank: () => void;
  onLoadSampleQris: () => void;
  onSaveCurrent: () => void;
  onRenameCurrent: () => void;
  onRenameSavedWorkbook: (wb: WorkbookData) => void;
  onSelectSavedWorkbook: (wb: WorkbookData) => void;
  onDeleteSavedWorkbook: (id: string) => void;
  onExportXlsx: () => void;
  onShareXlsx: () => void;
}

export const FileHubModal: React.FC<FileHubModalProps> = ({
  isOpen,
  currentWorkbook,
  savedWorkbooks,
  scanHistory,
  onClose,
  onImportFile,
  onCreateBlank,
  onLoadSampleQris,
  onSaveCurrent,
  onRenameCurrent,
  onRenameSavedWorkbook,
  onSelectSavedWorkbook,
  onDeleteSavedWorkbook,
  onExportXlsx,
  onShareXlsx,
}) => {
  const [activeTab, setActiveTab] = useState<'files' | 'history'>('files');
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsImporting(true);
    try {
      await onImportFile(file);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file XLSX. Pastikan format valid.'
      );
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  const canWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[90vh] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2
                className="text-sm font-bold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Manajer File XLSX Offline
              </h2>
              <p className="text-xs text-slate-500 truncate max-w-[230px]">
                Aktif: {currentWorkbook.fileName}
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

        {/* Tabs */}
        <div className="px-4 pt-3 pb-2 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'files'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              File & Import/Export
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'history'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Riwayat Scan ({scanHistory.length})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'files' ? (
            <>
              {/* Import Dropzone */}
              <div className="rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 p-5 text-center space-y-3">
                <Upload className="w-8 h-8 text-emerald-600 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Import File Excel (.xlsx)
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Rumus formula, warna sel, border, merge cell, dan multi-sheet
                    dipertahankan sepenuhnya secara offline.
                  </p>
                </div>
                {errorMsg && (
                  <p className="text-xs font-medium text-rose-600">{errorMsg}</p>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  {isImporting ? 'Memuat XLSX...' : 'Pilih File .xlsx dari Perangkat'}
                </button>
              </div>

              {/* Save & Rename Active File */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onSaveCurrent}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                >
                  <Save className="w-4 h-4 text-emerald-600" />
                  <span>Simpan (Save)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRenameCurrent();
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors"
                >
                  <Pencil className="w-4 h-4 text-slate-600" />
                  <span>Ubah Nama (Rename)</span>
                </button>
              </div>

              {/* Export & Quick Templates */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onExportXlsx();
                    onClose();
                  }}
                  className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Export .xlsx</span>
                </button>

                {canWebShare ? (
                  <button
                    type="button"
                    onClick={onShareXlsx}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors"
                  >
                    <Share2 className="w-4 h-4 text-emerald-600" />
                    <span>Bagikan XLSX</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onCreateBlank();
                      onClose();
                    }}
                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors"
                  >
                    <FolderPlus className="w-4 h-4 text-emerald-600" />
                    <span>Sheet Baru</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onLoadSampleQris();
                    onClose();
                  }}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors"
                >
                  Muat Template Rekap QRIS
                </button>
                {canWebShare && (
                  <button
                    type="button"
                    onClick={() => {
                      onCreateBlank();
                      onClose();
                    }}
                    className="py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors"
                  >
                    + File Kosong
                  </button>
                )}
              </div>

              {/* Offline Saved Files */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  Tersimpan Offline di Perangkat ({savedWorkbooks.length})
                </h3>
                {savedWorkbooks.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">
                    Belum ada file tersimpan di penyimpanan offline.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {savedWorkbooks.map((wb) => {
                      const isCurrent = wb.id === currentWorkbook.id;
                      return (
                        <div
                          key={wb.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                            isCurrent ? 'bg-emerald-50/60' : 'bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSavedWorkbook(wb);
                              onClose();
                            }}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {wb.fileName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {wb.sheets.length} sheet ·{' '}
                              {new Date(wb.updatedAt).toLocaleString('id-ID', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onRenameSavedWorkbook(wb)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-700 hover:bg-emerald-50"
                              title="Ubah nama file (Rename)"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {!isCurrent && (
                              <button
                                type="button"
                                onClick={() => onDeleteSavedWorkbook(wb.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title="Hapus dari penyimpanan offline"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              {scanHistory.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">
                  Belum ada riwayat scan QRIS di perangkat ini.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {scanHistory.map((item) => (
                    <div key={item.id} className="px-3 py-2.5 bg-white text-xs space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">
                          {item.parsed.merchantName}
                        </span>
                        <span
                          className="font-semibold text-emerald-700"
                          style={{ fontFamily: 'var(--font-mono)' }}
                        >
                          {item.sheetName}!{item.cellRef}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center justify-between">
                        <span>{item.writtenSummary}</span>
                        <span>
                          {new Date(item.timestamp).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
