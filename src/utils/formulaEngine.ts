import { DetailedCellError, HyperFormula } from 'hyperformula';
import { CellCoord, CellPrimitive, CellRange, SheetData, WorkbookData } from '../types/spreadsheet';

export function colIndexToLetter(index: number): string {
  let result = '';
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function letterToColIndex(letters: string): number {
  let result = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    result = result * 26 + (upper.charCodeAt(i) - 64);
  }
  return result - 1;
}

export function coordToCellRef(r: number, c: number): string {
  return `${colIndexToLetter(c)}${r + 1}`;
}

export function cellKey(r: number, c: number): string {
  return `${r},${c}`;
}

export function parseCellKey(key: string): { r: number; c: number } {
  const [r, c] = key.split(',').map(Number);
  return { r, c };
}

export interface NormalizedRange {
  minR: number;
  maxR: number;
  minC: number;
  maxC: number;
}

export function normalizeRange(range: CellRange): NormalizedRange {
  return {
    minR: Math.min(range.start.r, range.end.r),
    maxR: Math.max(range.start.r, range.end.r),
    minC: Math.min(range.start.c, range.end.c),
    maxC: Math.max(range.start.c, range.end.c),
  };
}

export function isMultiCellRange(range: CellRange): boolean {
  return range.start.r !== range.end.r || range.start.c !== range.end.c;
}

export function formatRangeRef(range: CellRange): string {
  const { minR, maxR, minC, maxC } = normalizeRange(range);
  if (minR === maxR && minC === maxC) {
    return coordToCellRef(minR, minC);
  }
  return `${coordToCellRef(minR, minC)}:${coordToCellRef(maxR, maxC)}`;
}

export function parseCellRef(ref: string): CellCoord | null {
  const match = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d{1,6})$/);
  if (!match) return null;
  const c = letterToColIndex(match[1]);
  const r = parseInt(match[2], 10) - 1;
  if (r < 0 || c < 0) return null;
  return { r, c };
}

export function parseRangeInput(
  input: string,
  maxRows: number,
  maxCols: number
): { activeCell: CellCoord; range: CellRange } | null {
  const cleaned = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return null;
  const parts = cleaned.split(':');
  if (parts.length === 1) {
    const coord = parseCellRef(parts[0]);
    if (!coord) return null;
    const clamped: CellCoord = {
      r: Math.min(Math.max(0, coord.r), Math.max(0, maxRows - 1)),
      c: Math.min(Math.max(0, coord.c), Math.max(0, maxCols - 1)),
    };
    return { activeCell: clamped, range: { start: clamped, end: clamped } };
  }
  if (parts.length === 2) {
    const start = parseCellRef(parts[0]);
    const end = parseCellRef(parts[1]);
    if (!start || !end) return null;
    const clampedStart: CellCoord = {
      r: Math.min(Math.max(0, start.r), Math.max(0, maxRows - 1)),
      c: Math.min(Math.max(0, start.c), Math.max(0, maxCols - 1)),
    };
    const clampedEnd: CellCoord = {
      r: Math.min(Math.max(0, end.r), Math.max(0, maxRows - 1)),
      c: Math.min(Math.max(0, end.c), Math.max(0, maxCols - 1)),
    };
    return {
      activeCell: clampedStart,
      range: { start: clampedStart, end: clampedEnd },
    };
  }
  return null;
}

export function evaluateWorkbook(
  workbook: WorkbookData
): Map<string, Map<string, CellPrimitive>> {
  const sheetInputs: Record<string, (string | number | boolean | null)[][]> = {};

  for (const sheet of workbook.sheets) {
    let maxR = Math.max(sheet.rowCount, 1);
    let maxC = Math.max(sheet.colCount, 1);

    for (const key of Object.keys(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (r + 1 > maxR) maxR = r + 1;
      if (c + 1 > maxC) maxC = c + 1;
    }

    const matrix: (string | number | boolean | null)[][] = Array.from(
      { length: maxR },
      () => Array(maxC).fill(null)
    );

    for (const [key, cell] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      if (r < 0 || c < 0) continue;
      if (cell.formula) {
        matrix[r][c] = cell.formula.startsWith('=')
          ? cell.formula
          : `=${cell.formula}`;
      } else {
        matrix[r][c] = cell.raw ?? null;
      }
    }

    sheetInputs[sheet.name] = matrix;
  }

  const resultsBySheetId = new Map<string, Map<string, CellPrimitive>>();

  let hf: HyperFormula | null = null;
  try {
    hf = HyperFormula.buildFromSheets(sheetInputs, {
      licenseKey: 'gpl-v3',
      useColumnIndex: false,
      precisionRounding: 10,
    });

    for (const sheet of workbook.sheets) {
      const sheetId = hf.getSheetId(sheet.name);
      const cellMap = new Map<string, CellPrimitive>();

      if (sheetId !== undefined) {
        for (const [key, cell] of Object.entries(sheet.cells)) {
          const { r, c } = parseCellKey(key);
          if (cell.formula) {
            const val = hf.getCellValue({ sheet: sheetId, row: r, col: c });
            if (val instanceof DetailedCellError) {
              cellMap.set(key, val.value || '#ERROR!');
            } else if (val === null || val === undefined) {
              cellMap.set(key, cell.cachedResult ?? '');
            } else {
              cellMap.set(key, val as CellPrimitive);
            }
          } else {
            cellMap.set(key, cell.raw ?? null);
          }
        }
      }
      resultsBySheetId.set(sheet.id, cellMap);
    }
  } catch {
    for (const sheet of workbook.sheets) {
      const cellMap = new Map<string, CellPrimitive>();
      for (const [key, cell] of Object.entries(sheet.cells)) {
        cellMap.set(key, cell.formula ? (cell.cachedResult ?? cell.formula) : cell.raw);
      }
      resultsBySheetId.set(sheet.id, cellMap);
    }
  } finally {
    if (hf) {
      hf.destroy();
    }
  }

  return resultsBySheetId;
}

export function formatDisplayValue(
  value: CellPrimitive,
  numFmt?: string
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '#NUM!';
    const fmt = (numFmt || '').toLowerCase();

    if (fmt.includes('%')) {
      const decimals = fmt.includes('0.00') ? 2 : fmt.includes('0.0') ? 1 : 0;
      return `${(value * 100).toFixed(decimals)}%`;
    }

    if (fmt.includes('rp') || fmt.includes('idr')) {
      const absVal = Math.abs(Math.round(value));
      const formatted = absVal.toLocaleString('id-ID');
      return value < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
    }

    if (fmt.includes('$')) {
      return value.toLocaleString('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 2,
      });
    }

    if (fmt.includes('#,##0') || fmt.includes('#.##0')) {
      const hasDecimals = fmt.includes('.00');
      return value.toLocaleString('id-ID', {
        minimumFractionDigits: hasDecimals ? 2 : 0,
        maximumFractionDigits: hasDecimals ? 2 : 2,
      });
    }

    if (Number.isInteger(value)) {
      return value.toString();
    }
    return Number(value.toFixed(4)).toString();
  }

  return String(value);
}

export function getSheetBounds(sheet: SheetData): { rows: number; cols: number } {
  let rows = Math.max(sheet.rowCount, 30);
  let cols = Math.max(sheet.colCount, 12);
  for (const key of Object.keys(sheet.cells)) {
    const { r, c } = parseCellKey(key);
    if (r + 5 > rows) rows = r + 5;
    if (c + 3 > cols) cols = c + 3;
  }
  return { rows, cols };
}
