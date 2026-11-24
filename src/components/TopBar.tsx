import React from 'react';
import { Download, FolderOpen, QrCode, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  fileName: string;
  formulaCount: number;
  onOpenFileHub: () => void;
  onExportXlsx: () => void;
  onOpenScanner: () => void;
  isExporting: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  fileName,
  formulaCount,
  onOpenFileHub,
  onExportXlsx,
  onOpenScanner,
  isExporting,
}) => {
  const isOnline = useOnlineStatus();

  return (
    <header className="flex items-center justify-between gap-4 px-3 sm:px-5 h-12 bg-white border-b border-slate-200 shrink-0 z-30">
      {/* Zone 1: Brand & File Context */}
      <div className="flex items-center gap-3 min-w-0">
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
          onClick={onOpenFileHub}
          className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 truncate max-w-[260px] py-1 px-2 rounded-md hover:bg-slate-100 transition-colors"
          title="Kelola & import file XLSX"
        >
          <span className="truncate">{fileName}</span>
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
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <PWAInstallButton />

        <button
          type="button"
          onClick={onOpenFileHub}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
          <span>File / Import</span>
        </button>

        <button
          type="button"
          onClick={onExportXlsx}
          disabled={isExporting}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        >
          <Download className="w-3.5 h-3.5 text-emerald-600" />
          <span className="hidden sm:inline">{isExporting ? 'Menyimpan...' : 'Export XLSX'}</span>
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
