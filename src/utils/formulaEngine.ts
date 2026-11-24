import { DetailedCellError, HyperFormula } from 'hyperformula';
import { CellPrimitive, SheetData, WorkbookData } from '../types/spreadsheet';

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
