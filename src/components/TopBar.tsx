import React from 'react';
import {
  Check,
  Download,
  FolderOpen,
  Pencil,
  QrCode,
  Save,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  fileName: string;
  formulaCount: number;
  hasUnsavedChanges: boolean;
  justSaved: boolean;
  onSaveWorkbook: () => void;
  onOpenRename: () => void;
  onOpenFileHub: () => void;
  onExportXlsx: () => void;
  onOpenScanner: () => void;
  isExporting: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  fileName,
  formulaCount,
  hasUnsavedChanges,
  justSaved,
  onSaveWorkbook,
  onOpenRename,
  onOpenFileHub,
  onExportXlsx,
  onOpenScanner,
  isExporting,
}) => {
  const isOnline = useOnlineStatus();

  return (
    <header className="flex items-center justify-between gap-2 sm:gap-4 px-2.5 sm:px-5 h-12 bg-white border-b border-slate-200 shrink-0 z-30">
      {/* Zone 1: Brand & File Context */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <span
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          SheetQR
        </span>
        <span className="hidden sm:inline text-slate-300" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          onClick={onOpenRename}
          className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 truncate max-w-[240px] py-1 px-2 rounded-md hover:bg-slate-100 transition-colors"
          title="Ketuk untuk ubah nama file (Rename)"
        >
          <span className="truncate">{fileName}</span>
          <Pencil className="w-3 h-3 text-slate-400 shrink-0" />
        </button>
        <span className="hidden lg:inline text-slate-300" aria-hidden="true">
          ·
        </span>
        <span className="hidden lg:inline text-xs text-slate-500 whitespace-nowrap tabular-nums">
          {formulaCount} rumus aktif
        </span>
        {!isOnline && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap shrink-0">
            <WifiOff className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Offline</span>
          </span>
        )}
      </div>

      {/* Zone 2: Quick File Action */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        <PWAInstallButton />

        <button
          type="button"
          onClick={onSaveWorkbook}
          title="Simpan perubahan offline (Ctrl+S)"
          className={`relative inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
            justSaved
              ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {justSaved ? (
            <Check className="w-3.5 h-3.5 text-emerald-600" />
          ) : (
            <Save className="w-3.5 h-3.5 text-emerald-600" />
          )}
          <span>{justSaved ? 'Saved' : 'Save'}</span>
          {hasUnsavedChanges && !justSaved && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
              aria-label="Perubahan belum disimpan"
            />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenRename}
          title="Ubah nama file & sheet (Rename)"
          className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <Pencil className="w-3.5 h-3.5 text-slate-500" />
          <span>Rename</span>
        </button>

        <button
          type="button"
          onClick={onOpenFileHub}
          title="Kelola & import file XLSX"
          className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
          <span className="hidden sm:inline">File / Import</span>
        </button>

        <button
          type="button"
          onClick={onExportXlsx}
          disabled={isExporting}
          title="Export ke file .xlsx"
          className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <Download className="w-3.5 h-3.5 text-emerald-600" />
          <span className="hidden sm:inline">
            {isExporting ? 'Menyimpan...' : 'Export XLSX'}
          </span>
          <span className="sm:hidden">Export</span>
        </button>

        <button
          type="button"
          onClick={onOpenScanner}
          className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <QrCode className="w-3.5 h-3.5" />
          <span>Scan QRIS</span>
        </button>
      </div>
    </header>
  );
};
