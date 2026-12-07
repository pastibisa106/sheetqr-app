import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  FolderOpen,
  PaintBucket,
  Plus,
  QrCode,
  Undo2,
  X,
} from 'lucide-react';
import { FileHubModal } from './components/FileHubModal';
import { FormatToolbar } from './components/FormatToolbar';
import { FormulaBar } from './components/FormulaBar';
import { OcrInsertPayload, QrisScannerModal } from './components/QrisScannerModal';
import { SpreadsheetGrid } from './components/SpreadsheetGrid';
import { TopBar } from './components/TopBar';
import {
  CellCoord,
  CellData,
  CellPrimitive,
  CellStyle,
  QrisInputMode,
  QrisParsedData,
  QrisScanRecord,
  WorkbookData,
} from './types/spreadsheet';
import {
  cellKey,
  coordToCellRef,
  evaluateWorkbook,
} from './utils/formulaEngine';
import {
  deleteSavedWorkbook,
  listSavedWorkbooks,
  listScanRecords,
  loadActiveWorkbook,
  saveActiveWorkbook,
  saveScanRecord,
} from './utils/offlineStorage';
import {
  createBlankWorkbook,
  createSampleQrisWorkbook,
  exportXlsxFile,
  importXlsxFile,
} from './utils/xlsxEngine';

const MOBILE_FILL_SWATCHES = [
  { label: 'Bersih', hex: '' },
  { label: 'Kuning', hex: '#FEF9C3' },
  { label: 'Hijau', hex: '#D1FAE5' },
  { label: 'Biru', hex: '#DBEAFE' },
  { label: 'Oranye', hex: '#FFEDD5' },
  { label: 'Merah', hex: '#FFE4E6' },
  { label: 'Emerald', hex: '#059669' },
  { label: 'Gelap', hex: '#0F172A' },
];

export default function App() {
  const [workbook, setWorkbook] = useState<WorkbookData>(() =>
    createSampleQrisWorkbook()
  );
  const [activeCell, setActiveCell] = useState<CellCoord>({ r: 7, c: 4 }); // E8 ready-to-scan cell
  const [showFormulas, setShowFormulas] = useState(false);

  const [undoStack, setUndoStack] = useState<WorkbookData[]>([]);
  const [redoStack, setRedoStack] = useState<WorkbookData[]>([]);

  const [savedWorkbooks, setSavedWorkbooks] = useState<WorkbookData[]>([]);
  const [scanHistory, setScanHistory] = useState<QrisScanRecord[]>([]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isFileHubOpen, setIsFileHubOpen] = useState(false);
  const [isMobileColorSheetOpen, setIsMobileColorSheetOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [editTrigger, setEditTrigger] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const isHydratedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800);
  }, []);

  // Load offline state from IndexedDB on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [storedActive, allSaved, scans] = await Promise.all([
        loadActiveWorkbook(),
        listSavedWorkbooks(),
        listScanRecords(),
      ]);
      if (!mounted) return;
      if (storedActive && storedActive.sheets.length > 0) {
        setWorkbook(storedActive);
        setActiveCell({ r: 0, c: 0 });
      }
      setSavedWorkbooks(allSaved);
      setScanHistory(scans);
      isHydratedRef.current = true;
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Persist active workbook offline automatically
  useEffect(() => {
    if (!isHydratedRef.current) return;
    const timer = window.setTimeout(async () => {
      await saveActiveWorkbook(workbook);
      const updatedList = await listSavedWorkbooks();
      setSavedWorkbooks(updatedList);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [workbook]);

  const activeSheet =
    workbook.sheets[workbook.activeSheetIndex] || workbook.sheets[0];

  // Evaluate all formulas across all sheets with HyperFormula
  const evaluatedSheets = useMemo(
    () => evaluateWorkbook(workbook),
    [workbook]
  );

  const activeEvaluatedMap = useMemo(
    () =>
      evaluatedSheets.get(activeSheet.id) ??
      new Map<string, CellPrimitive>(),
    [evaluatedSheets, activeSheet.id]
  );

  const formulaCount = useMemo(() => {
    let count = 0;
    for (const sheet of workbook.sheets) {
      for (const cell of Object.values(sheet.cells)) {
        if (cell.formula) count++;
      }
    }
    return count;
  }, [workbook]);

  const activeCellKey = cellKey(activeCell.r, activeCell.c);
  const activeCellData = activeSheet.cells[activeCellKey];
  const activeCellRef = coordToCellRef(activeCell.r, activeCell.c);

  const activeRawInputValue = useMemo(() => {
    if (!activeCellData) return '';
    if (activeCellData.formula) return activeCellData.formula;
    if (activeCellData.raw !== null && activeCellData.raw !== undefined) {
      return String(activeCellData.raw);
    }
    return '';
  }, [activeCellData]);

  const mutateWorkbook = useCallback(
    (updater: (prev: WorkbookData) => WorkbookData, recordHistory = true) => {
      setWorkbook((prev) => {
        if (recordHistory) {
          setUndoStack((u) => [...u.slice(-29), prev]);
          setRedoStack([]);
        }
        const next = updater(prev);
        return { ...next, updatedAt: Date.now() };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r, workbook]);
      setWorkbook(previous);
      return u.slice(0, -1);
    });
  }, [workbook]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, workbook]);
      setWorkbook(next);
      return r.slice(0, -1);
    });
  }, [workbook]);

  const parseInputToCell = (
    input: string,
    existingStyle?: CellStyle
  ): CellData => {
    const trimmed = input.trim();
    if (trimmed === '') {
      return {
        raw: null,
        ...(existingStyle ? { style: existingStyle } : {}),
      };
    }

    if (trimmed.startsWith('=')) {
      return {
        raw: null,
        formula: trimmed,
        ...(existingStyle ? { style: existingStyle } : {}),
      };
    }

    if (/^(true|false)$/i.test(trimmed)) {
      return {
        raw: trimmed.toLowerCase() === 'true',
        ...(existingStyle ? { style: existingStyle } : {}),
      };
    }

    const numericCandidate = Number(trimmed.replace(/,/g, ''));
    if (!isNaN(numericCandidate) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      return {
        raw: numericCandidate,
        ...(existingStyle ? { style: existingStyle } : {}),
      };
    }

    return {
      raw: input,
      ...(existingStyle ? { style: existingStyle } : {}),
    };
  };

  const handleCommitCell = useCallback(
    (coord: CellCoord, rawInput: string) => {
      const k = cellKey(coord.r, coord.c);
      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const prevCell = s.cells[k];
          const updatedCell = parseInputToCell(rawInput, prevCell?.style);
          const nextCells = { ...s.cells };
          if (
            updatedCell.raw === null &&
            !updatedCell.formula &&
            !updatedCell.style
          ) {
            delete nextCells[k];
          } else {
            nextCells[k] = updatedCell;
          }
          return {
            ...s,
            rowCount: Math.max(s.rowCount, coord.r + 3),
            colCount: Math.max(s.colCount, coord.c + 2),
            cells: nextCells,
          };
        });
        return { ...prev, sheets };
      });
    },
    [mutateWorkbook]
  );

  const handleUpdateStyle = useCallback(
    (patch: Partial<CellStyle>) => {
      const k = cellKey(activeCell.r, activeCell.c);
      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const prevCell = s.cells[k] || { raw: null };
          const mergedStyle: CellStyle = {
            ...(prevCell.style || {}),
            ...patch,
          };
          if (patch.bgColor === undefined && 'bgColor' in patch) {
            delete mergedStyle.bgColor;
          }
          return {
            ...s,
            cells: {
              ...s.cells,
              [k]: {
                ...prevCell,
                style: mergedStyle,
              },
            },
          };
        });
        return { ...prev, sheets };
      });
    },
    [activeCell, mutateWorkbook]
  );

  const handleClearCell = useCallback(() => {
    handleCommitCell(activeCell, '');
  }, [activeCell, handleCommitCell]);

  const handleAddRow = useCallback(() => {
    mutateWorkbook((prev) => {
      const sheets = prev.sheets.map((s, idx) =>
        idx === prev.activeSheetIndex ? { ...s, rowCount: s.rowCount + 5 } : s
      );
      return { ...prev, sheets };
    });
    showToast('5 baris baru ditambahkan');
  }, [mutateWorkbook, showToast]);

  const handleAddCol = useCallback(() => {
    mutateWorkbook((prev) => {
      const sheets = prev.sheets.map((s, idx) =>
        idx === prev.activeSheetIndex ? { ...s, colCount: s.colCount + 2 } : s
      );
      return { ...prev, sheets };
    });
    showToast('2 kolom baru ditambahkan');
  }, [mutateWorkbook, showToast]);

  const handleResizeColumn = useCallback(
    (colIdx: number, width: number) => {
      mutateWorkbook(
        (prev) => {
          const sheets = prev.sheets.map((s, idx) => {
            if (idx !== prev.activeSheetIndex) return s;
            return {
              ...s,
              colWidths: { ...s.colWidths, [colIdx]: Math.round(width) },
            };
          });
          return { ...prev, sheets };
        },
        false
      );
    },
    [mutateWorkbook]
  );

  const handleAddSheet = () => {
    mutateWorkbook((prev) => {
      const nextNum = prev.sheets.length + 1;
      const newSheet = {
        id: `sheet-${Date.now()}`,
        name: `Sheet${nextNum}`,
        rowCount: 30,
        colCount: 12,
        colWidths: {},
        rowHeights: {},
        merges: [],
        cells: {},
      };
      return {
        ...prev,
        sheets: [...prev.sheets, newSheet],
        activeSheetIndex: prev.sheets.length,
      };
    });
    setActiveCell({ r: 0, c: 0 });
  };

  // Real-time QRIS scan -> active cell insertion
  const handleApplyQrisScan = useCallback(
    (
      parsed: QrisParsedData,
      mode: QrisInputMode,
      manualAmountOverride?: number,
      autoAdvance = true
    ) => {
      const targetRow = activeCell.r;
      const targetCol = activeCell.c;
      const resolvedAmount =
        manualAmountOverride !== undefined
          ? manualAmountOverride
          : parsed.amount;
      const nowTime = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });

      let writtenSummary = '';

      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const nextCells = { ...s.cells };
          let maxCol = s.colCount;

          const writeCell = (
            r: number,
            c: number,
            val: CellPrimitive,
            extraStyle?: Partial<CellStyle>
          ) => {
            const k = cellKey(r, c);
            const prevCell = nextCells[k];
            nextCells[k] = {
              raw: val,
              style: {
                ...(prevCell?.style || {}),
                ...(extraStyle || {}),
              },
            };
            if (c + 2 > maxCol) maxCol = c + 2;
          };

          if (mode === 'amount') {
            const num = resolvedAmount ?? 0;
            const prevCell = nextCells[cellKey(targetRow, targetCol)];
            writeCell(targetRow, targetCol, num, {
              numFmt: prevCell?.style?.numFmt || '"Rp"#,##0',
              align: 'right',
            });
            writtenSummary = `Rp ${num.toLocaleString('id-ID')}`;
          } else if (mode === 'merchant') {
            writeCell(targetRow, targetCol, parsed.merchantName);
            writtenSummary = parsed.merchantName;
          } else if (mode === 'multi_row') {
            // If user targets column E (index 4) on Rekap QRIS where B=Waktu, C=Merchant, D=Kota, E=Nominal
            const isRekapNominalCol =
              s.name === 'Rekap QRIS' && targetCol === 4;
            const startC = isRekapNominalCol ? 1 : targetCol;
            writeCell(targetRow, startC, nowTime, { align: 'center' });
            writeCell(targetRow, startC + 1, parsed.merchantName, {
              align: 'left',
            });
            writeCell(targetRow, startC + 2, parsed.merchantCity, {
              align: 'left',
            });
            writeCell(targetRow, startC + 3, resolvedAmount ?? 0, {
              numFmt: '"Rp"#,##0',
              align: 'right',
            });
            writtenSummary = `${parsed.merchantName} · Rp ${(
              resolvedAmount ?? 0
            ).toLocaleString('id-ID')}`;
          } else {
            writeCell(targetRow, targetCol, parsed.raw);
            writtenSummary = parsed.raw.slice(0, 28);
          }

          return {
            ...s,
            rowCount: Math.max(s.rowCount, targetRow + 4),
            colCount: maxCol,
            cells: nextCells,
          };
        });

        return { ...prev, sheets };
      });

      const scanRec: QrisScanRecord = {
        id: `scan-${Date.now()}`,
        timestamp: Date.now(),
        cellRef: coordToCellRef(targetRow, targetCol),
        sheetName: activeSheet.name,
        parsed,
        writtenSummary,
      };
      saveScanRecord(scanRec).then(() =>
        listScanRecords().then(setScanHistory)
      );

      showToast(
        `QRIS masuk ke ${coordToCellRef(targetRow, targetCol)}: ${writtenSummary}`
      );

      if (autoAdvance) {
        setActiveCell({ r: targetRow + 1, c: targetCol });
      }
    },
    [activeCell, activeSheet.name, mutateWorkbook, showToast]
  );

  // Offline OCR text / number -> active cell(s) insertion
  const handleApplyOcr = useCallback(
    (payload: OcrInsertPayload) => {
      const targetRow = activeCell.r;
      const targetCol = activeCell.c;
      let summary = '';
      let rowsWritten = 1;

      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const nextCells = { ...s.cells };
          let maxRow = s.rowCount;
          let maxCol = s.colCount;

          const writeOcrCell = (
            r: number,
            c: number,
            val: CellPrimitive,
            extraStyle?: Partial<CellStyle>
          ) => {
            const k = cellKey(r, c);
            const prevCell = nextCells[k];
            nextCells[k] = {
              raw: val,
              style: {
                ...(prevCell?.style || {}),
                ...(extraStyle || {}),
              },
            };
            if (r + 3 > maxRow) maxRow = r + 3;
            if (c + 2 > maxCol) maxCol = c + 2;
          };

          if (payload.mode === 'number' && payload.numberValue !== undefined) {
            const prevCell = nextCells[cellKey(targetRow, targetCol)];
            writeOcrCell(targetRow, targetCol, payload.numberValue, {
              numFmt: prevCell?.style?.numFmt || '"Rp"#,##0',
              align: 'right',
            });
            summary = `Rp ${payload.numberValue.toLocaleString('id-ID')}`;
          } else if (payload.mode === 'lines' && payload.lines && payload.lines.length > 0) {
            rowsWritten = payload.lines.length;
            payload.lines.forEach((line, offset) => {
              const parsed = parseInputToCell(line, nextCells[cellKey(targetRow + offset, targetCol)]?.style);
              nextCells[cellKey(targetRow + offset, targetCol)] = parsed;
              if (targetRow + offset + 3 > maxRow) maxRow = targetRow + offset + 3;
            });
            summary = `${payload.lines.length} baris teks`;
          } else if (payload.text) {
            const parsed = parseInputToCell(payload.text, nextCells[cellKey(targetRow, targetCol)]?.style);
            nextCells[cellKey(targetRow, targetCol)] = parsed;
            summary = payload.text.slice(0, 28);
          }

          return {
            ...s,
            rowCount: maxRow,
            colCount: maxCol,
            cells: nextCells,
          };
        });

        return { ...prev, sheets };
      });

      showToast(
        `Teks OCR masuk ke ${coordToCellRef(targetRow, targetCol)}: ${summary}`
      );

      if (payload.autoAdvance) {
        setActiveCell({ r: targetRow + rowsWritten, c: targetCol });
      }
    },
    [activeCell, mutateWorkbook, showToast]
  );

  // Import XLSX
  const handleImportFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const imported = await importXlsxFile(buffer, file.name);
    setUndoStack([]);
    setRedoStack([]);
    setWorkbook(imported);
    setActiveCell({ r: 0, c: 0 });
    await saveActiveWorkbook(imported);
    setSavedWorkbooks(await listSavedWorkbooks());
    showToast(`Berhasil import ${file.name}`);
  };

  // Export XLSX
  const buildExportBlob = async (): Promise<{ blob: Blob; outName: string }> => {
    const bytes = await exportXlsxFile(workbook, evaluatedSheets);
    const arrayBuf = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const blob = new Blob([arrayBuf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const baseName = workbook.fileName.replace(/\.xlsx$/i, '');
    return { blob, outName: `${baseName}_updated.xlsx` };
  };

  const handleExportXlsx = async () => {
    setIsExporting(true);
    try {
      const { blob, outName } = await buildExportBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`File diekspor: ${outName}`);
    } catch {
      showToast('Gagal mengekspor file XLSX');
    } finally {
      setIsExporting(false);
    }
  };

  const handleShareXlsx = async () => {
    setIsExporting(true);
    try {
      const { blob, outName } = await buildExportBlob();
      const file = new File([blob], outName, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: outName,
          text: 'File XLSX hasil update SheetQR',
          files: [file],
        });
      } else {
        await handleExportXlsx();
      }
    } catch {
      // User cancelled share or unsupported
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      {/* Top Bar */}
      <TopBar
        fileName={workbook.fileName}
        formulaCount={formulaCount}
        onOpenFileHub={() => setIsFileHubOpen(true)}
        onExportXlsx={handleExportXlsx}
        onOpenScanner={() => setIsScannerOpen(true)}
        isExporting={isExporting}
      />

      {/* Formula Bar */}
      <FormulaBar
        activeCellRef={activeCellRef}
        rawInputValue={activeRawInputValue}
        hasFormula={Boolean(activeCellData?.formula)}
        showFormulas={showFormulas}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onToggleShowFormulas={() => setShowFormulas((v) => !v)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCommitValue={(val) => handleCommitCell(activeCell, val)}
      />

      {/* Formatting & Cell Coloring Bar */}
      <FormatToolbar
        currentStyle={activeCellData?.style}
        onUpdateStyle={handleUpdateStyle}
        onClearCell={handleClearCell}
        onAddRow={handleAddRow}
        onAddCol={handleAddCol}
      />

      {/* Main XLSX Grid Viewport */}
      <SpreadsheetGrid
        sheet={activeSheet}
        evaluatedCells={activeEvaluatedMap}
        activeCell={activeCell}
        showFormulas={showFormulas}
        externalEditTrigger={editTrigger}
        onSelectCell={setActiveCell}
        onCommitCell={handleCommitCell}
        onResizeColumn={handleResizeColumn}
      />

      {/* Sheet Tabs Bar */}
      <div className="flex items-center gap-1 px-2 py-1 bg-slate-100 border-t border-slate-200 overflow-x-auto no-scrollbar shrink-0">
        {workbook.sheets.map((s, idx) => {
          const isCurrent = idx === workbook.activeSheetIndex;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setWorkbook((prev) => ({ ...prev, activeSheetIndex: idx }));
                setActiveCell({ r: 0, c: 0 });
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isCurrent
                  ? 'bg-white text-emerald-700 font-semibold shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {s.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={handleAddSheet}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-200/70 whitespace-nowrap shrink-0"
          title="Tambah Sheet Baru"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Sheet</span>
        </button>
      </div>

      {/* Mobile Android Thumb-Zone Bottom Bar */}
      <nav className="md:hidden grid grid-cols-5 items-center h-14 px-1.5 bg-white border-t border-slate-200 shrink-0 z-30">
        <button
          type="button"
          onClick={() => setEditTrigger((n) => n + 1)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 active:text-emerald-700"
        >
          <Edit3 className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">Edit Sel</span>
        </button>

        <button
          type="button"
          onClick={() => setIsMobileColorSheetOpen(true)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 active:text-emerald-700"
        >
          <PaintBucket className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">Warna</span>
        </button>

        {/* Primary Thumb CTA: Scan QRIS */}
        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="flex flex-col items-center justify-center h-11 mx-0.5 rounded-xl bg-emerald-600 text-white shadow-sm active:scale-95 transition-transform"
        >
          <QrCode className="w-5 h-5" />
          <span className="text-[10px] font-semibold leading-none mt-0.5">
            Scan QRIS
          </span>
        </button>

        <button
          type="button"
          onClick={handleUndo}
          disabled={undoStack.length === 0}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 disabled:opacity-30"
        >
          <Undo2 className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">Undo</span>
        </button>

        <button
          type="button"
          onClick={() => setIsFileHubOpen(true)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 active:text-emerald-700"
        >
          <FolderOpen className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">File</span>
        </button>
      </nav>

      {/* Mobile Quick Color Bottom Sheet */}
      {isMobileColorSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-xs md:hidden"
          onClick={() => setIsMobileColorSheetOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-4 space-y-4 border-t border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">
                Warnai Sel {activeCellRef}
              </span>
              <button
                type="button"
                onClick={() => setIsMobileColorSheetOpen(false)}
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {MOBILE_FILL_SWATCHES.map((swatch) => (
                <button
                  key={swatch.label}
                  type="button"
                  onClick={() => {
                    handleUpdateStyle({ bgColor: swatch.hex || undefined });
                    setIsMobileColorSheetOpen(false);
                  }}
                  className="h-11 rounded-xl border border-slate-300 text-xs font-semibold flex items-center justify-center"
                  style={{
                    backgroundColor: swatch.hex || '#FFFFFF',
                    color:
                      swatch.hex === '#059669' || swatch.hex === '#0F172A'
                        ? '#FFFFFF'
                        : '#0F172A',
                  }}
                >
                  {swatch.label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-600">Atau pilih warna kustom:</span>
              <input
                type="color"
                value={activeCellData?.style?.bgColor || '#FEF9C3'}
                onChange={(e) =>
                  handleUpdateStyle({ bgColor: e.target.value.toUpperCase() })
                }
                className="w-12 h-9 rounded-lg border border-slate-200"
              />
            </div>
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-16 md:bottom-5 right-4 z-50 flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-medium shadow-lg max-w-xs">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toastMsg}</span>
        </div>
      )}

      {/* QRIS & OCR Scanner Modal */}
      <QrisScannerModal
        isOpen={isScannerOpen}
        activeCellRef={activeCellRef}
        onClose={() => setIsScannerOpen(false)}
        onApplyScan={handleApplyQrisScan}
        onApplyOcr={handleApplyOcr}
      />

      {/* File Hub Modal */}
      <FileHubModal
        isOpen={isFileHubOpen}
        currentWorkbook={workbook}
        savedWorkbooks={savedWorkbooks}
        scanHistory={scanHistory}
        onClose={() => setIsFileHubOpen(false)}
        onImportFile={handleImportFile}
        onCreateBlank={() => {
          const blank = createBlankWorkbook(`SheetQR_${Date.now().toString().slice(-4)}.xlsx`);
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(blank);
          setActiveCell({ r: 0, c: 0 });
          showToast('File baru dibuat');
        }}
        onLoadSampleQris={() => {
          const sample = createSampleQrisWorkbook();
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(sample);
          setActiveCell({ r: 7, c: 4 });
          showToast('Template Rekap QRIS dimuat');
        }}
        onSelectSavedWorkbook={(wb) => {
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(wb);
          setActiveCell({ r: 0, c: 0 });
          showToast(`Membuka ${wb.fileName}`);
        }}
        onDeleteSavedWorkbook={async (id) => {
          await deleteSavedWorkbook(id);
          setSavedWorkbooks(await listSavedWorkbooks());
        }}
        onExportXlsx={handleExportXlsx}
        onShareXlsx={handleShareXlsx}
      />
    </div>
  );
}
