import ExcelJS from 'exceljs';
import {
  CellBorders,
  CellData,
  CellImage,
  CellPrimitive,
  CellStyle,
  HorizontalAlign,
  MergedRange,
  SheetData,
  WorkbookData,
} from '../types/spreadsheet';
import { cellKey, colIndexToLetter, parseCellKey } from './formulaEngine';

// Standard Office theme base palette approximation for ExcelJS theme colors
const THEME_PALETTE: Record<number, string> = {
  0: 'FFFFFF', // Background 1 (White)
  1: '000000', // Text 1 (Black)
  2: 'E7E6E6', // Background 2
  3: '44546A', // Text 2
  4: '4472C4', // Accent 1
  5: 'ED7D31', // Accent 2
  6: 'A5A5A5', // Accent 3
  7: 'FFC000', // Accent 4
  8: '5B9BD5', // Accent 5
  9: '70AD47', // Accent 6
};

function applyTint(hex: string, tint?: number): string {
  if (!tint || tint === 0) return `#${hex}`;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  const adjust = (channel: number) => {
    if (tint < 0) {
      return Math.round(channel * (1 + tint));
    }
    return Math.round(channel * (1 - tint) + 255 * tint);
  };

  const nr = Math.max(0, Math.min(255, adjust(r))).toString(16).padStart(2, '0');
  const ng = Math.max(0, Math.min(255, adjust(g))).toString(16).padStart(2, '0');
  const nb = Math.max(0, Math.min(255, adjust(b))).toString(16).padStart(2, '0');
  return `#${nr}${ng}${nb}`.toUpperCase();
}

function excelColorToHex(color?: Partial<ExcelJS.Color>): string | undefined {
  if (!color) return undefined;
  if (color.argb) {
    const clean = color.argb.trim();
    if (clean.length === 8) {
      // Skip fully transparent ARGB 00xxxxxx
      if (clean.startsWith('00')) return undefined;
      return `#${clean.slice(2).toUpperCase()}`;
    }
    if (clean.length === 6) {
      return `#${clean.toUpperCase()}`;
    }
  }
  if (typeof color.theme === 'number') {
    const base = THEME_PALETTE[color.theme];
    if (base) {
      const tintVal = (color as Partial<ExcelJS.Color> & { tint?: number }).tint;
      return applyTint(base, tintVal);
    }
  }
  return undefined;
}

function hexToExcelArgb(hex: string): string {
  const clean = hex.replace('#', '').trim().toUpperCase();
  if (clean.length === 6) return `FF${clean}`;
  if (clean.length === 8) return clean;
  return 'FF000000';
}

function extractCellStyle(cell: ExcelJS.Cell): CellStyle | undefined {
  const style: CellStyle = {};
  let hasAny = false;

  if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern !== 'none') {
    const fillHex = excelColorToHex(cell.fill.fgColor);
    if (fillHex) {
      style.bgColor = fillHex;
      hasAny = true;
    }
  }

  if (cell.font) {
    if (cell.font.bold) {
      style.bold = true;
      hasAny = true;
    }
    if (cell.font.italic) {
      style.italic = true;
      hasAny = true;
    }
    if (cell.font.underline) {
      style.underline = true;
      hasAny = true;
    }
    if (cell.font.size) {
      style.fontSize = cell.font.size;
      hasAny = true;
    }
    const textHex = excelColorToHex(cell.font.color);
    if (textHex) {
      style.textColor = textHex;
      hasAny = true;
    }
  }

  if (cell.alignment) {
    const h = cell.alignment.horizontal;
    if (h === 'left' || h === 'center' || h === 'right') {
      style.align = h;
      hasAny = true;
    }
    if (cell.alignment.wrapText) {
      style.wrapText = true;
      hasAny = true;
    }
  }

  if (cell.numFmt && cell.numFmt !== 'General') {
    style.numFmt = cell.numFmt;
    hasAny = true;
  }

  if (cell.border) {
    const borders: CellBorders = {};
    let hasBorder = false;
    (['top', 'right', 'bottom', 'left'] as const).forEach((side) => {
      const b = cell.border?.[side];
      if (b && b.style) {
        borders[side] = excelColorToHex(b.color) || '#94A3B8';
        hasBorder = true;
      }
    });
    if (hasBorder) {
      style.borders = borders;
      hasAny = true;
    }
  }

  return hasAny ? style : undefined;
}

function extractRawAndFormula(cell: ExcelJS.Cell): {
  raw: CellPrimitive;
  formula?: string;
  cachedResult?: CellPrimitive;
} {
  const val = cell.value;
  if (val === null || val === undefined) {
    return { raw: null };
  }

  if (typeof val === 'object' && !(val instanceof Date)) {
    // Formula object
    if ('formula' in val || 'sharedFormula' in val) {
      const formulaStr = cell.formula || (val as ExcelJS.CellFormulaValue).formula;
      const resVal = (val as ExcelJS.CellFormulaValue).result;
      let cached: CellPrimitive = null;
      if (resVal instanceof Date) {
        cached = resVal.toISOString().slice(0, 10);
      } else if (typeof resVal === 'object' && resVal !== null && 'error' in resVal) {
        cached = (resVal as { error: string }).error;
      } else if (
        typeof resVal === 'string' ||
        typeof resVal === 'number' ||
        typeof resVal === 'boolean'
      ) {
        cached = resVal;
      }
      if (formulaStr) {
        return {
          raw: cached,
          formula: formulaStr.startsWith('=') ? formulaStr : `=${formulaStr}`,
          cachedResult: cached,
        };
      }
      return { raw: cached };
    }

    // RichText
    if ('richText' in val && Array.isArray((val as ExcelJS.CellRichTextValue).richText)) {
      const text = (val as ExcelJS.CellRichTextValue).richText
        .map((part) => part.text)
        .join('');
      return { raw: text };
    }

    // Hyperlink
    if ('hyperlink' in val && 'text' in val) {
      return { raw: String((val as ExcelJS.CellHyperlinkValue).text) };
    }

    // Error
    if ('error' in val) {
      return { raw: String((val as ExcelJS.CellErrorValue).error) };
    }
  }

  if (val instanceof Date) {
    return { raw: val.toISOString().slice(0, 10) };
  }

  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return { raw: val };
  }

  return { raw: String(val) };
}

function decodeA1Range(rangeStr: string): MergedRange | null {
  const match = rangeStr.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!match) return null;
  const colToNum = (s: string) => {
    let n = 0;
    const u = s.toUpperCase();
    for (let i = 0; i < u.length; i++) n = n * 26 + (u.charCodeAt(i) - 64);
    return n - 1;
  };
  return {
    s: { r: parseInt(match[2], 10) - 1, c: colToNum(match[1]) },
    e: { r: parseInt(match[4], 10) - 1, c: colToNum(match[3]) },
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function importXlsxFile(
  buffer: ArrayBuffer,
  fileName: string
): Promise<WorkbookData> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheets: SheetData[] = workbook.worksheets.map((ws, idx) => {
    const cells: Record<string, CellData> = {};
    const colWidths: Record<number, number> = {};
    const rowHeights: Record<number, number> = {};
    let maxRow = Math.max(ws.rowCount || 0, 25);
    let maxCol = Math.max(ws.columnCount || 0, 10);

    // Column widths
    ws.columns?.forEach((col, cIdx) => {
      if (col && col.width) {
        // Excel character width -> px approximation
        colWidths[cIdx] = Math.max(56, Math.min(360, Math.round(col.width * 8.2)));
      }
    });

    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const r = rowNumber - 1;
      if (row.height) {
        rowHeights[r] = Math.max(28, Math.min(160, Math.round(row.height * 1.33)));
      }
      if (rowNumber > maxRow) maxRow = rowNumber;

      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const c = colNumber - 1;
        if (colNumber > maxCol) maxCol = colNumber;

        // Skip merged slave cells unless they carry border/style
        const { raw, formula, cachedResult } = extractRawAndFormula(cell);
        const style = extractCellStyle(cell);

        if (raw !== null || formula !== undefined || style !== undefined) {
          cells[cellKey(r, c)] = {
            raw,
            ...(formula ? { formula } : {}),
            ...(cachedResult !== undefined ? { cachedResult } : {}),
            ...(style ? { style } : {}),
          };
        }
      });
    });

    const merges: MergedRange[] = [];
    const rawMerges = ws.model?.merges || [];
    for (const m of rawMerges) {
      const parsed = decodeA1Range(m);
      if (parsed) merges.push(parsed);
    }

    // Extract embedded images anchored to cells
    try {
      const wsImages = ws.getImages?.() || [];
      for (const imgRef of wsImages) {
        const imgAsset = workbook.getImage(Number(imgRef.imageId));
        if (!imgAsset) continue;

        const extRaw = String(imgAsset.extension || 'png').toLowerCase();
        const extension: 'png' | 'jpeg' =
          extRaw === 'jpg' || extRaw === 'jpeg' ? 'jpeg' : 'png';
        const mime = extension === 'jpeg' ? 'image/jpeg' : 'image/png';

        let base64Str = '';
        if (imgAsset.base64) {
          base64Str = imgAsset.base64.replace(/^data:image\/[^;]+;base64,/, '');
        } else if (imgAsset.buffer) {
          const u8 =
            imgAsset.buffer instanceof Uint8Array
              ? imgAsset.buffer
              : new Uint8Array(imgAsset.buffer as ArrayBuffer);
          base64Str = uint8ToBase64(u8);
        }
        if (!base64Str) continue;

        const tl = imgRef.range?.tl as
          | { nativeRow?: number; nativeCol?: number; row?: number; col?: number }
          | undefined;
        const r = Math.max(0, Math.floor(tl?.nativeRow ?? tl?.row ?? 0));
        const c = Math.max(0, Math.floor(tl?.nativeCol ?? tl?.col ?? 0));
        if (r + 1 > maxRow) maxRow = r + 1;
        if (c + 1 > maxCol) maxCol = c + 1;

        const k = cellKey(r, c);
        const existing = cells[k] || { raw: null };
        const cellImage: CellImage = {
          dataUrl: `data:${mime};base64,${base64Str}`,
          extension,
          width: 120,
          height: 90,
          name: (imgAsset as ExcelJS.Image & { name?: string }).name,
        };
        cells[k] = {
          ...existing,
          image: cellImage,
        };
        if (!rowHeights[r] || rowHeights[r] < 88) {
          rowHeights[r] = 92;
        }
      }
    } catch {
      // Ignore malformed image metadata in external XLSX files
    }

    return {
      id: `sheet-${Date.now()}-${idx}`,
      name: ws.name || `Sheet${idx + 1}`,
      rowCount: Math.max(maxRow + 5, 30),
      colCount: Math.max(maxCol + 2, 12),
      colWidths,
      rowHeights,
      merges,
      cells,
    };
  });

  if (sheets.length === 0) {
    return createBlankWorkbook(fileName);
  }

  return {
    id: `wb-${Date.now()}`,
    fileName,
    sheets,
    activeSheetIndex: 0,
    updatedAt: Date.now(),
  };
}

export async function exportXlsxFile(
  workbookData: WorkbookData,
  evaluatedSheets: Map<string, Map<string, CellPrimitive>>
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SheetQR Android Offline';
  workbook.created = new Date();
  workbook.modified = new Date();

  for (const sheet of workbookData.sheets) {
    const ws = workbook.addWorksheet(sheet.name);
    const evalMap = evaluatedSheets.get(sheet.id);

    // Apply column widths
    for (const [colIdxStr, widthPx] of Object.entries(sheet.colWidths)) {
      const colNum = Number(colIdxStr) + 1;
      ws.getColumn(colNum).width = Math.max(8, Math.round(widthPx / 8.2));
    }

    // Apply row heights
    for (const [rowIdxStr, heightPx] of Object.entries(sheet.rowHeights)) {
      const rowNum = Number(rowIdxStr) + 1;
      ws.getRow(rowNum).height = Math.max(18, Math.round(heightPx / 1.33));
    }

    // Write cells
    for (const [key, cellData] of Object.entries(sheet.cells)) {
      const { r, c } = parseCellKey(key);
      const excelCell = ws.getCell(r + 1, c + 1);

      if (cellData.formula) {
        const cleanFormula = cellData.formula.startsWith('=')
          ? cellData.formula.slice(1)
          : cellData.formula;
        const evalVal = evalMap?.get(key) ?? cellData.cachedResult ?? null;
        excelCell.value = {
          formula: cleanFormula,
          result: evalVal === null ? undefined : (evalVal as string | number | boolean),
        };
      } else {
        excelCell.value = cellData.raw;
      }

      if (cellData.style) {
        const s = cellData.style;
        if (s.bgColor) {
          excelCell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: hexToExcelArgb(s.bgColor) },
          };
        }

        if (s.bold || s.italic || s.underline || s.textColor || s.fontSize) {
          excelCell.font = {
            name: 'Calibri',
            size: s.fontSize || 11,
            bold: Boolean(s.bold),
            italic: Boolean(s.italic),
            underline: Boolean(s.underline),
            color: s.textColor ? { argb: hexToExcelArgb(s.textColor) } : undefined,
          };
        }

        if (s.align || s.wrapText) {
          excelCell.alignment = {
            horizontal: s.align as HorizontalAlign,
            vertical: 'middle',
            wrapText: s.wrapText,
          };
        }

        if (s.numFmt) {
          excelCell.numFmt = s.numFmt;
        }

        if (s.borders) {
          excelCell.border = {
            top: s.borders.top
              ? { style: 'thin', color: { argb: hexToExcelArgb(s.borders.top) } }
              : undefined,
            right: s.borders.right
              ? { style: 'thin', color: { argb: hexToExcelArgb(s.borders.right) } }
              : undefined,
            bottom: s.borders.bottom
              ? { style: 'thin', color: { argb: hexToExcelArgb(s.borders.bottom) } }
              : undefined,
            left: s.borders.left
              ? { style: 'thin', color: { argb: hexToExcelArgb(s.borders.left) } }
              : undefined,
          };
        }
      }
      // Export embedded cell image if present
      if (cellData.image?.dataUrl) {
        const commaIdx = cellData.image.dataUrl.indexOf(',');
        const base64Data =
          commaIdx !== -1
            ? cellData.image.dataUrl.slice(commaIdx + 1)
            : cellData.image.dataUrl;
        if (base64Data) {
          try {
            const imgId = workbook.addImage({
              base64: base64Data,
              extension: cellData.image.extension || 'jpeg',
            });
            const cellColW = sheet.colWidths[c] || 112;
            const cellRowH = sheet.rowHeights[r] || 92;
            const maxBoxW = Math.max(72, cellColW - 8);
            const maxBoxH = Math.max(64, cellRowH - 8);
            const aspect =
              cellData.image.width > 0 && cellData.image.height > 0
                ? cellData.image.width / cellData.image.height
                : 1.33;
            let fitW = maxBoxW;
            let fitH = Math.round(fitW / aspect);
            if (fitH > maxBoxH) {
              fitH = maxBoxH;
              fitW = Math.round(fitH * aspect);
            }

            ws.addImage(imgId, {
              tl: { col: c + 0.04, row: r + 0.04 },
              ext: { width: Math.max(32, fitW), height: Math.max(32, fitH) },
              editAs: 'oneCell',
            });
            if (!sheet.rowHeights[r] || sheet.rowHeights[r] < 80) {
              ws.getRow(r + 1).height = Math.max(68, Math.round((fitH + 10) / 1.33));
            }
          } catch {
            // Skip invalid image data on export
          }
        }
      }
    }

    // Apply merged cells
    for (const m of sheet.merges) {
      const startRef = `${colIndexToLetter(m.s.c)}${m.s.r + 1}`;
      const endRef = `${colIndexToLetter(m.e.c)}${m.e.r + 1}`;
      try {
        ws.mergeCells(`${startRef}:${endRef}`);
      } catch {
        // Ignore overlapping merge conflicts
      }
    }
  }

  const out = await workbook.xlsx.writeBuffer();
  return new Uint8Array(out);
}

export function createBlankWorkbook(fileName = 'Dokumen_Baru.xlsx'): WorkbookData {
  return {
    id: `wb-${Date.now()}`,
    fileName,
    sheets: [
      {
        id: `sheet-${Date.now()}-0`,
        name: 'Sheet1',
        rowCount: 35,
        colCount: 12,
        colWidths: {},
        rowHeights: {},
        merges: [],
        cells: {},
      },
    ],
    activeSheetIndex: 0,
    updatedAt: Date.now(),
  };
}

export function createSampleQrisWorkbook(): WorkbookData {
  const cells: Record<string, CellData> = {};
  const headerBg = '#059669';
  const summaryBg = '#ECFDF5';
  const borderAll = {
    top: '#CBD5E1',
    right: '#CBD5E1',
    bottom: '#CBD5E1',
    left: '#CBD5E1',
  };

  // Title Row 1 (A1:H1 merged)
  cells[cellKey(0, 0)] = {
    raw: 'REKAP TRANSAKSI QRIS HARIAN (OFFLINE)',
    style: {
      bold: true,
      fontSize: 13,
      bgColor: '#0F172A',
      textColor: '#FFFFFF',
      align: 'left',
    },
  };

  // Summary strip Row 2
  cells[cellKey(1, 0)] = {
    raw: 'Total Bruto:',
    style: { bold: true, bgColor: summaryBg, textColor: '#065F46', borders: borderAll },
  };
  cells[cellKey(1, 1)] = {
    raw: null,
    formula: '=SUM(E5:E15)',
    style: {
      bold: true,
      bgColor: summaryBg,
      textColor: '#065F46',
      numFmt: '"Rp"#,##0',
      align: 'right',
      borders: borderAll,
    },
  };
  cells[cellKey(1, 2)] = {
    raw: 'Total Bersih:',
    style: { bold: true, bgColor: summaryBg, textColor: '#065F46', borders: borderAll },
  };
  cells[cellKey(1, 3)] = {
    raw: null,
    formula: '=SUM(G5:G15)',
    style: {
      bold: true,
      bgColor: summaryBg,
      textColor: '#065F46',
      numFmt: '"Rp"#,##0',
      align: 'right',
      borders: borderAll,
    },
  };
  cells[cellKey(1, 4)] = {
    raw: 'Jml Scan:',
    style: { bold: true, bgColor: summaryBg, textColor: '#065F46', borders: borderAll },
  };
  cells[cellKey(1, 5)] = {
    raw: null,
    formula: '=COUNTIF(E5:E15,">0")',
    style: {
      bold: true,
      bgColor: summaryBg,
      textColor: '#065F46',
      align: 'center',
      borders: borderAll,
    },
  };
  cells[cellKey(1, 6)] = {
    raw: 'Rata-rata:',
    style: { bold: true, bgColor: summaryBg, textColor: '#065F46', borders: borderAll },
  };
  cells[cellKey(1, 7)] = {
    raw: null,
    formula: '=IF(F2>0,AVERAGE(E5:E15),0)',
    style: {
      bold: true,
      bgColor: summaryBg,
      textColor: '#065F46',
      numFmt: '"Rp"#,##0',
      align: 'right',
      borders: borderAll,
    },
  };

  // Headers Row 4 (index 3)
  const headers = [
    'No',
    'Waktu Scan',
    'Nama Merchant QRIS',
    'Kota',
    'Nominal QRIS (Rp)',
    'MDR 0.7%',
    'Total Bersih (Rp)',
    'Status',
  ];
  headers.forEach((h, colIdx) => {
    cells[cellKey(3, colIdx)] = {
      raw: h,
      style: {
        bold: true,
        bgColor: headerBg,
        textColor: '#FFFFFF',
        align: colIdx === 0 || colIdx === 7 ? 'center' : colIdx >= 4 ? 'right' : 'left',
        borders: borderAll,
      },
    };
  });

  // Sample rows 5-7 (indices 4..6)
  const initialRows = [
    [1, '08:15', 'WARUNG KOPI NUSANTARA', 'JAKARTA', 45000],
    [2, '09:02', 'BAKMI SEJAHTERA 88', 'BANDUNG', 128000],
    [3, '10:30', 'TOKO BUKU PELITA', 'SURABAYA', 75500],
  ];

  for (let i = 0; i < 11; i++) {
    const r = 4 + i;
    const sample = initialRows[i];
    const rowBg = i % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
    const rowNumExcel = r + 1;

    cells[cellKey(r, 0)] = {
      raw: i + 1,
      style: { align: 'center', bgColor: rowBg, borders: borderAll },
    };
    cells[cellKey(r, 1)] = {
      raw: sample ? (sample[1] as string) : '',
      style: { align: 'center', bgColor: rowBg, borders: borderAll },
    };
    cells[cellKey(r, 2)] = {
      raw: sample ? (sample[2] as string) : '',
      style: { align: 'left', bgColor: rowBg, borders: borderAll },
    };
    cells[cellKey(r, 3)] = {
      raw: sample ? (sample[3] as string) : '',
      style: { align: 'left', bgColor: rowBg, borders: borderAll },
    };
    cells[cellKey(r, 4)] = {
      raw: sample ? (sample[4] as number) : null,
      style: {
        align: 'right',
        numFmt: '"Rp"#,##0',
        bgColor: sample ? rowBg : '#FEF9C3', // Soft yellow highlight on ready-to-scan cells
        borders: borderAll,
      },
    };
    cells[cellKey(r, 5)] = {
      raw: null,
      formula: `=ROUND(E${rowNumExcel}*0.007,0)`,
      style: {
        align: 'right',
        numFmt: '"Rp"#,##0',
        bgColor: rowBg,
        textColor: '#64748B',
        borders: borderAll,
      },
    };
    cells[cellKey(r, 6)] = {
      raw: null,
      formula: `=E${rowNumExcel}-F${rowNumExcel}`,
      style: {
        align: 'right',
        bold: true,
        numFmt: '"Rp"#,##0',
        bgColor: rowBg,
        borders: borderAll,
      },
    };
    cells[cellKey(r, 7)] = {
      raw: null,
      formula: `=IF(E${rowNumExcel}>0,"Lunas","Menunggu")`,
      style: {
        align: 'center',
        bold: true,
        bgColor: rowBg,
        textColor: '#059669',
        borders: borderAll,
      },
    };
  }

  return {
    id: `wb-sample-qris`,
    fileName: 'Rekap_Transaksi_QRIS_Harian.xlsx',
    sheets: [
      {
        id: 'sheet-rekap-qris',
        name: 'Rekap QRIS',
        rowCount: 30,
        colCount: 10,
        colWidths: {
          0: 54,
          1: 96,
          2: 220,
          3: 118,
          4: 152,
          5: 115,
          6: 152,
          7: 110,
        },
        rowHeights: {
          0: 42,
          1: 36,
          3: 38,
        },
        merges: [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }],
        cells,
      },
      {
        id: 'sheet-ringkasan',
        name: 'Ringkasan',
        rowCount: 20,
        colCount: 8,
        colWidths: { 0: 210, 1: 165 },
        rowHeights: {},
        merges: [],
        cells: {
          [cellKey(0, 0)]: {
            raw: 'RINGKASAN LINTAS SHEET',
            style: { bold: true, bgColor: '#059669', textColor: '#FFFFFF', borders: borderAll },
          },
          [cellKey(0, 1)]: {
            raw: 'Nilai',
            style: { bold: true, bgColor: '#059669', textColor: '#FFFFFF', align: 'right', borders: borderAll },
          },
          [cellKey(1, 0)]: {
            raw: 'Total Transaksi Bruto',
            style: { borders: borderAll },
          },
          [cellKey(1, 1)]: {
            raw: null,
            formula: "='Rekap QRIS'!B2",
            style: { bold: true, numFmt: '"Rp"#,##0', align: 'right', borders: borderAll },
          },
          [cellKey(2, 0)]: {
            raw: 'Total Biaya MDR (0.7%)',
            style: { borders: borderAll },
          },
          [cellKey(2, 1)]: {
            raw: null,
            formula: "=SUM('Rekap QRIS'!F5:F15)",
            style: { numFmt: '"Rp"#,##0', align: 'right', borders: borderAll },
          },
          [cellKey(3, 0)]: {
            raw: 'Total Bersih Diterima',
            style: { bold: true, bgColor: summaryBg, borders: borderAll },
          },
          [cellKey(3, 1)]: {
            raw: null,
            formula: "='Rekap QRIS'!D2",
            style: { bold: true, bgColor: summaryBg, textColor: '#065F46', numFmt: '"Rp"#,##0', align: 'right', borders: borderAll },
          },
        },
      },
    ],
    activeSheetIndex: 0,
    updatedAt: Date.now(),
  };
}
