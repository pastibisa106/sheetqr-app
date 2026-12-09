import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Edit3,
  Eraser,
  FolderOpen,
  ImagePlus,
  PaintBucket,
  Pencil,
  Plus,
  QrCode,
  Trash2,
  X,
} from 'lucide-react';
import { FileHubModal } from './components/FileHubModal';
import { FormatToolbar } from './components/FormatToolbar';
import { FormulaBar } from './components/FormulaBar';
import { InsertImageModal } from './components/InsertImageModal';
import { OcrInsertPayload, QrisScannerModal } from './components/QrisScannerModal';
import { RenameModal } from './components/RenameModal';
import { SpreadsheetGrid } from './components/SpreadsheetGrid';
import { TopBar } from './components/TopBar';
import {
  CellCoord,
  CellData,
  CellImage,
  CellPrimitive,
  CellRange,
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
  formatRangeRef,
  getSheetBounds,
  isMultiCellRange,
  normalizeRange,
  parseRangeInput,
} from './utils/formulaEngine';
import {
  deleteSavedWorkbook,
  listSavedWorkbooks,
  listScanRecords,
  loadActiveWorkbook,
  saveActiveWorkbook,
  saveScanRecord,
  saveWorkbookRecord,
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
  const [selectionRange, setSelectionRange] = useState<CellRange>({
    start: { r: 7, c: 4 },
    end: { r: 7, c: 4 },
  });
  const [clipboardCells, setClipboardCells] = useState<CellData[][] | null>(null);
  const [showFormulas, setShowFormulas] = useState(false);

  const [undoStack, setUndoStack] = useState<WorkbookData[]>([]);
  const [redoStack, setRedoStack] = useState<WorkbookData[]>([]);

  const [savedWorkbooks, setSavedWorkbooks] = useState<WorkbookData[]>([]);
  const [scanHistory, setScanHistory] = useState<QrisScanRecord[]>([]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isInsertImageOpen, setIsInsertImageOpen] = useState(false);
  const [isFileHubOpen, setIsFileHubOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<
    { type: 'active' } | { type: 'saved'; wb: WorkbookData } | null
  >(null);
  const [deleteSheetTarget, setDeleteSheetTarget] = useState<{
    index: number;
    name: string;
  } | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [isMobileColorSheetOpen, setIsMobileColorSheetOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [editTrigger, setEditTrigger] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const savedBadgeTimerRef = useRef<number | null>(null);
  const isHydratedRef = useRef(false);
  const renamedCustomExportRef = useRef(false);

  const selectSingleCell = useCallback((coord: CellCoord) => {
    setActiveCell(coord);
    setSelectionRange({ start: coord, end: coord });
  }, []);

  const handleChangeSelection = useCallback(
    (coord: CellCoord, range: CellRange) => {
      setActiveCell(coord);
      setSelectionRange(range);
    },
    []
  );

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
        selectSingleCell({ r: 0, c: 0 });
      }
      setSavedWorkbooks(allSaved);
      setScanHistory(scans);
      isHydratedRef.current = true;
    })();
    return () => {
      mounted = false;
    };
  }, [selectSingleCell]);

  // Persist active workbook offline automatically
  useEffect(() => {
    if (!isHydratedRef.current) return;
    const timer = window.setTimeout(async () => {
      await saveActiveWorkbook(workbook);
      const updatedList = await listSavedWorkbooks();
      setSavedWorkbooks(updatedList);
      setHasUnsavedChanges(false);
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
  const activeRangeRef = useMemo(
    () => formatRangeRef(selectionRange),
    [selectionRange]
  );
  const isMultiSelected = useMemo(
    () => isMultiCellRange(selectionRange),
    [selectionRange]
  );

  const rangeStats = useMemo(() => {
    const { minR, maxR, minC, maxC } = normalizeRange(selectionRange);
    const cellCount = (maxR - minR + 1) * (maxC - minC + 1);
    let numCount = 0;
    let sum = 0;
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const k = cellKey(r, c);
        const val = activeEvaluatedMap.has(k)
          ? activeEvaluatedMap.get(k)
          : activeSheet.cells[k]?.raw;
        if (typeof val === 'number' && Number.isFinite(val)) {
          numCount++;
          sum += val;
        }
      }
    }
    return {
      cellCount,
      numCount,
      sum,
      avg: numCount > 0 ? sum / numCount : 0,
    };
  }, [selectionRange, activeEvaluatedMap, activeSheet.cells]);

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
      setHasUnsavedChanges(true);
      setJustSaved(false);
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
          if (prevCell?.image) {
            updatedCell.image = prevCell.image;
          }
          const nextCells = { ...s.cells };
          if (
            updatedCell.raw === null &&
            !updatedCell.formula &&
            !updatedCell.style &&
            !updatedCell.image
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
      const { minR, maxR, minC, maxC } = normalizeRange(selectionRange);
      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const nextCells = { ...s.cells };
          for (let r = minR; r <= maxR; r++) {
            for (let c = minC; c <= maxC; c++) {
              const k = cellKey(r, c);
              const prevCell = nextCells[k] || { raw: null };
              const mergedStyle: CellStyle = {
                ...(prevCell.style || {}),
                ...patch,
              };
              if (patch.bgColor === undefined && 'bgColor' in patch) {
                delete mergedStyle.bgColor;
              }
              nextCells[k] = {
                ...prevCell,
                style: mergedStyle,
              };
            }
          }
          return {
            ...s,
            cells: nextCells,
          };
        });
        return { ...prev, sheets };
      });
    },
    [selectionRange, mutateWorkbook]
  );

  const handleInsertImage = useCallback(
    (image: CellImage, autoFitRow: boolean) => {
      const k = cellKey(activeCell.r, activeCell.c);
      mutateWorkbook((prev) => {
        const sheets = prev.sheets.map((s, idx) => {
          if (idx !== prev.activeSheetIndex) return s;
          const prevCell = s.cells[k] || { raw: null };
          const nextRowHeights = { ...s.rowHeights };
          if (autoFitRow && (!nextRowHeights[activeCell.r] || nextRowHeights[activeCell.r] < 92)) {
            nextRowHeights[activeCell.r] = 92;
          }
          return {
            ...s,
            rowHeights: nextRowHeights,
            cells: {
              ...s.cells,
              [k]: {
                ...prevCell,
                image,
              },
            },
          };
        });
        return { ...prev, sheets };
      });
      showToast(`Gambar disisipkan ke ${activeCellRef}`);
    },
    [activeCell, activeCellRef, mutateWorkbook, showToast]
  );

  const handleRemoveImage = useCallback(() => {
    const k = cellKey(activeCell.r, activeCell.c);
    mutateWorkbook((prev) => {
      const sheets = prev.sheets.map((s, idx) => {
        if (idx !== prev.activeSheetIndex) return s;
        const prevCell = s.cells[k];
        if (!prevCell) return s;
        const nextCells = { ...s.cells };
        const rest = { ...prevCell };
        delete rest.image;
        if (rest.raw === null && !rest.formula && !rest.style) {
          delete nextCells[k];
        } else {
          nextCells[k] = rest;
        }
        return { ...s, cells: nextCells };
      });
      return { ...prev, sheets };
    });
    showToast(`Gambar dihapus dari ${activeCellRef}`);
  }, [activeCell, activeCellRef, mutateWorkbook, showToast]);

  const handleClearCell = useCallback(() => {
    const { minR, maxR, minC, maxC } = normalizeRange(selectionRange);
    mutateWorkbook((prev) => {
      const sheets = prev.sheets.map((s, idx) => {
        if (idx !== prev.activeSheetIndex) return s;
        const nextCells = { ...s.cells };
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            const k = cellKey(r, c);
            const prevCell = nextCells[k];
            if (!prevCell) continue;
            if (prevCell.style) {
              nextCells[k] = { raw: null, style: prevCell.style };
            } else {
              delete nextCells[k];
            }
          }
        }
        return { ...s, cells: nextCells };
      });
      return { ...prev, sheets };
    });
    if (isMultiSelected) {
      showToast(`Isi blok ${activeRangeRef} dihapus`);
    }
  }, [selectionRange, isMultiSelected, activeRangeRef, mutateWorkbook, showToast]);

  const handleCopyRange = useCallback(() => {
    const { minR, maxR, minC, maxC } = normalizeRange(selectionRange);
    const matrix: CellData[][] = [];
    const tsvLines: string[] = [];
    for (let r = minR; r <= maxR; r++) {
      const rowData: CellData[] = [];
      const tsvCols: string[] = [];
      for (let c = minC; c <= maxC; c++) {
        const k = cellKey(r, c);
        const cell = activeSheet.cells[k];
        rowData.push(cell ? { ...cell } : { raw: null });
        const txt = cell?.formula
          ? cell.formula
          : cell?.raw !== null && cell?.raw !== undefined
          ? String(cell.raw)
          : '';
        tsvCols.push(txt);
      }
      matrix.push(rowData);
      tsvLines.push(tsvCols.join('\t'));
    }
    setClipboardCells(matrix);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(tsvLines.join('\n')).catch(() => {});
    }
    showToast(`Disalin: ${activeRangeRef}`);
  }, [selectionRange, activeSheet.cells, activeRangeRef, showToast]);

  const handlePasteRange = useCallback(async () => {
    let matrix = clipboardCells;
    if (!matrix && navigator.clipboard?.readText) {
      try {
        const clipText = await navigator.clipboard.readText();
        if (clipText) {
          matrix = clipText.split(/\r?\n/).map((line) =>
            line.split('\t').map((cellText) => parseInputToCell(cellText))
          );
        }
      } catch {
        // Clipboard read permission denied; rely on internal clipboard
      }
    }
    if (!matrix || matrix.length === 0) {
      showToast('Belum ada sel yang disalin');
      return;
    }

    const startR = activeCell.r;
    const startC = activeCell.c;
    const pasteRows = matrix.length;
    const pasteCols = matrix[0]?.length || 1;

    mutateWorkbook((prev) => {
      const sheets = prev.sheets.map((s, idx) => {
        if (idx !== prev.activeSheetIndex) return s;
        const nextCells = { ...s.cells };
        matrix!.forEach((rowCells, rOff) => {
          rowCells.forEach((cellData, cOff) => {
            const tr = startR + rOff;
            const tc = startC + cOff;
            const k = cellKey(tr, tc);
            if (
              cellData.raw === null &&
              !cellData.formula &&
              !cellData.style &&
              !cellData.image
            ) {
              delete nextCells[k];
            } else {
              nextCells[k] = { ...cellData };
            }
          });
        });
        return {
          ...s,
          rowCount: Math.max(s.rowCount, startR + pasteRows + 3),
          colCount: Math.max(s.colCount, startC + pasteCols + 2),
          cells: nextCells,
        };
      });
      return { ...prev, sheets };
    });

    const endCoord = { r: startR + pasteRows - 1, c: startC + pasteCols - 1 };
    setSelectionRange({ start: activeCell, end: endCoord });
    showToast(`Ditempel ke ${coordToCellRef(startR, startC)}`);
  }, [clipboardCells, activeCell, mutateWorkbook, showToast]);

  const handleNavigateRange = useCallback(
    (rangeText: string): boolean => {
      const { rows, cols } = getSheetBounds(activeSheet);
      const parsed = parseRangeInput(rangeText, rows, cols);
      if (!parsed) {
        showToast('Format sel tidak valid (contoh: A1:A10)');
        return false;
      }
      setActiveCell(parsed.activeCell);
      setSelectionRange(parsed.range);
      return true;
    },
    [activeSheet, showToast]
  );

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
      const existingNames = new Set(prev.sheets.map((s) => s.name.toLowerCase()));
      let nextNum = prev.sheets.length + 1;
      while (existingNames.has(`sheet${nextNum}`)) {
        nextNum++;
      }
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
    selectSingleCell({ r: 0, c: 0 });
  };

  const handleConfirmDeleteSheet = useCallback(() => {
    if (!deleteSheetTarget) return;
    if (workbook.sheets.length <= 1) {
      showToast('Minimal harus ada 1 sheet dalam file');
      setDeleteSheetTarget(null);
      return;
    }

    const { index, name } = deleteSheetTarget;
    mutateWorkbook((prev) => {
      if (prev.sheets.length <= 1) return prev;
      const nextSheets = prev.sheets.filter((_, idx) => idx !== index);
      let nextActiveIdx = prev.activeSheetIndex;
      if (prev.activeSheetIndex === index) {
        nextActiveIdx = Math.min(index, nextSheets.length - 1);
      } else if (prev.activeSheetIndex > index) {
        nextActiveIdx = prev.activeSheetIndex - 1;
      }
      return {
        ...prev,
        sheets: nextSheets,
        activeSheetIndex: nextActiveIdx,
      };
    });
    selectSingleCell({ r: 0, c: 0 });
    setDeleteSheetTarget(null);
    showToast(`Sheet "${name}" dihapus`);
  }, [deleteSheetTarget, workbook.sheets.length, mutateWorkbook, selectSingleCell, showToast]);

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
        selectSingleCell({ r: targetRow + 1, c: targetCol });
      }
    },
    [activeCell, activeSheet.name, mutateWorkbook, selectSingleCell, showToast]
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
        selectSingleCell({ r: targetRow + rowsWritten, c: targetCol });
      }
    },
    [activeCell, mutateWorkbook, selectSingleCell, showToast]
  );

  // Explicit Save to offline IndexedDB storage + Ctrl+S
  const handleSaveWorkbook = useCallback(async () => {
    const stamped: WorkbookData = { ...workbook, updatedAt: Date.now() };
    await saveActiveWorkbook(stamped);
    const updatedList = await listSavedWorkbooks();
    setSavedWorkbooks(updatedList);
    setHasUnsavedChanges(false);
    setJustSaved(true);
    if (savedBadgeTimerRef.current) window.clearTimeout(savedBadgeTimerRef.current);
    savedBadgeTimerRef.current = window.setTimeout(() => setJustSaved(false), 2000);
    showToast(`Tersimpan offline: ${stamped.fileName}`);
  }, [workbook, showToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveWorkbook();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveWorkbook]);

  const handleConfirmRename = useCallback(
    async (newFileName: string, newSheetName?: string) => {
      if (!renameTarget) return;

      if (renameTarget.type === 'active') {
        renamedCustomExportRef.current = true;
        mutateWorkbook((prev) => ({
          ...prev,
          fileName: newFileName,
          sheets: prev.sheets.map((s, idx) =>
            idx === prev.activeSheetIndex && newSheetName
              ? { ...s, name: newSheetName }
              : s
          ),
        }));
        showToast(`Nama diubah: ${newFileName}`);
      } else {
        const target = renameTarget.wb;
        const updated: WorkbookData = {
          ...target,
          fileName: newFileName,
          updatedAt: Date.now(),
        };
        await saveWorkbookRecord(updated);
        setSavedWorkbooks(await listSavedWorkbooks());
        if (target.id === workbook.id) {
          renamedCustomExportRef.current = true;
          setWorkbook((prev) => ({ ...prev, fileName: newFileName }));
        }
        showToast(`Nama diubah: ${newFileName}`);
      }
    },
    [renameTarget, mutateWorkbook, workbook.id, showToast]
  );

  // Import XLSX
  const handleImportFile = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const imported = await importXlsxFile(buffer, file.name);
    renamedCustomExportRef.current = false;
    setUndoStack([]);
    setRedoStack([]);
    setWorkbook(imported);
    selectSingleCell({ r: 0, c: 0 });
    await saveActiveWorkbook(imported);
    setSavedWorkbooks(await listSavedWorkbooks());
    setHasUnsavedChanges(false);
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
    const outName = renamedCustomExportRef.current
      ? `${baseName}.xlsx`
      : `${baseName}_updated.xlsx`;
    return { blob, outName };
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
        hasUnsavedChanges={hasUnsavedChanges}
        justSaved={justSaved}
        onSaveWorkbook={handleSaveWorkbook}
        onOpenRename={() => setRenameTarget({ type: 'active' })}
        onOpenFileHub={() => setIsFileHubOpen(true)}
        onExportXlsx={handleExportXlsx}
        onOpenScanner={() => setIsScannerOpen(true)}
        isExporting={isExporting}
      />

      {/* Formula Bar */}
      <FormulaBar
        activeRangeRef={activeRangeRef}
        rawInputValue={activeRawInputValue}
        hasFormula={Boolean(activeCellData?.formula)}
        showFormulas={showFormulas}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onToggleShowFormulas={() => setShowFormulas((v) => !v)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCommitValue={(val) => handleCommitCell(activeCell, val)}
        onNavigateRange={handleNavigateRange}
      />

      {/* Formatting & Cell Coloring Bar */}
      <FormatToolbar
        currentStyle={activeCellData?.style}
        hasImage={Boolean(activeCellData?.image)}
        hasClipboard={Boolean(clipboardCells)}
        onUpdateStyle={handleUpdateStyle}
        onOpenInsertImage={() => setIsInsertImageOpen(true)}
        onCopy={handleCopyRange}
        onPaste={handlePasteRange}
        onClearCell={handleClearCell}
        onAddRow={handleAddRow}
        onAddCol={handleAddCol}
      />

      {/* Contextual Range Action & Stats Bar when multiple cells are blocked */}
      {isMultiSelected && (
        <div className="flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1 bg-emerald-50 border-b border-emerald-200 text-xs shrink-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span
              className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-semibold text-[11px] tabular-nums"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {activeRangeRef}
            </span>
            <span className="text-emerald-900 font-medium">
              {rangeStats.cellCount} sel
            </span>
            {rangeStats.numCount > 0 && (
              <span
                className="text-emerald-800 bg-white/80 px-2 py-0.5 rounded border border-emerald-200 tabular-nums"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                Total: {rangeStats.sum.toLocaleString('id-ID')}
                {rangeStats.numCount > 1
                  ? ` · Rata2: ${Math.round(rangeStats.avg).toLocaleString('id-ID')}`
                  : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCopyRange}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-medium"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
              <span>Salin</span>
            </button>
            {clipboardCells && (
              <button
                type="button"
                onClick={handlePasteRange}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-medium"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Tempel</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearCell}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
            <button
              type="button"
              onClick={() => selectSingleCell(activeCell)}
              className="p-1 rounded text-emerald-700 hover:bg-emerald-100"
              title="Tutup blok sel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main XLSX Grid Viewport */}
      <SpreadsheetGrid
        sheet={activeSheet}
        evaluatedCells={activeEvaluatedMap}
        activeCell={activeCell}
        selectionRange={selectionRange}
        showFormulas={showFormulas}
        externalEditTrigger={editTrigger}
        onChangeSelection={handleChangeSelection}
        onCommitCell={handleCommitCell}
        onClearRange={handleClearCell}
        onCopyRange={handleCopyRange}
        onPasteRange={handlePasteRange}
        onResizeColumn={handleResizeColumn}
      />

      {/* Sheet Tabs Bar */}
      <div className="flex items-center gap-1 px-2 py-1 bg-slate-100 border-t border-slate-200 overflow-x-auto no-scrollbar shrink-0">
        {workbook.sheets.map((s, idx) => {
          const isCurrent = idx === workbook.activeSheetIndex;
          return (
            <div
              key={s.id}
              className={`inline-flex items-center rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isCurrent
                  ? 'bg-white text-emerald-700 font-semibold shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setWorkbook((prev) => ({ ...prev, activeSheetIndex: idx }));
                  selectSingleCell({ r: 0, c: 0 });
                }}
                onDoubleClick={() => setRenameTarget({ type: 'active' })}
                className="px-2.5 py-1 text-left"
              >
                {s.name}
              </button>
              {isCurrent && (
                <>
                  <button
                    type="button"
                    onClick={() => setRenameTarget({ type: 'active' })}
                    className="px-1 py-1 text-slate-400 hover:text-emerald-700"
                    title="Ubah nama file atau sheet (Rename)"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  {workbook.sheets.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteSheetTarget({ index: idx, name: s.name })
                      }
                      className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-rose-600"
                      title={`Hapus sheet ${s.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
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
          onClick={() => setIsInsertImageOpen(true)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 active:text-emerald-700"
        >
          <ImagePlus className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">Gambar</span>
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
          onClick={() => setIsMobileColorSheetOpen(true)}
          className="flex flex-col items-center justify-center min-h-[44px] text-slate-600 active:text-emerald-700"
        >
          <PaintBucket className="w-4 h-4" />
          <span className="text-[10px] font-medium mt-0.5">Warna</span>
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
                {isMultiSelected
                  ? `Warnai Blok ${activeRangeRef}`
                  : `Warnai Sel ${activeCellRef}`}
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

      {/* Insert Image Modal */}
      <InsertImageModal
        isOpen={isInsertImageOpen}
        activeCellRef={activeCellRef}
        existingImage={activeCellData?.image}
        onClose={() => setIsInsertImageOpen(false)}
        onInsertImage={handleInsertImage}
        onRemoveImage={handleRemoveImage}
      />

      {/* Delete Sheet Confirmation Modal */}
      {deleteSheetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm sm:p-4"
          onClick={() => setDeleteSheetTarget(null)}
        >
          <div
            className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 p-4 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3
                  className="text-sm font-bold text-slate-900"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Hapus Sheet "{deleteSheetTarget.name}"?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Seluruh data dan rumus di sheet ini akan dihapus. Anda masih
                  bisa membatalkannya lewat tombol Undo.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDeleteSheetTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteSheet}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
              >
                Hapus Sheet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename File & Sheet Modal */}
      <RenameModal
        isOpen={Boolean(renameTarget)}
        initialFileName={
          renameTarget?.type === 'saved'
            ? renameTarget.wb.fileName
            : workbook.fileName
        }
        initialSheetName={activeSheet.name}
        showSheetField={renameTarget?.type === 'active'}
        title={
          renameTarget?.type === 'saved'
            ? 'Ubah Nama File Tersimpan'
            : 'Ubah Nama File & Sheet'
        }
        onClose={() => setRenameTarget(null)}
        onConfirm={handleConfirmRename}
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
          renamedCustomExportRef.current = true;
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(blank);
          selectSingleCell({ r: 0, c: 0 });
          showToast('File baru dibuat');
        }}
        onLoadSampleQris={() => {
          const sample = createSampleQrisWorkbook();
          renamedCustomExportRef.current = false;
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(sample);
          selectSingleCell({ r: 7, c: 4 });
          showToast('Template Rekap QRIS dimuat');
        }}
        onSaveCurrent={handleSaveWorkbook}
        onRenameCurrent={() => setRenameTarget({ type: 'active' })}
        onRenameSavedWorkbook={(wb) => setRenameTarget({ type: 'saved', wb })}
        onSelectSavedWorkbook={(wb) => {
          renamedCustomExportRef.current = false;
          setUndoStack([]);
          setRedoStack([]);
          setWorkbook(wb);
          selectSingleCell({ r: 0, c: 0 });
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
