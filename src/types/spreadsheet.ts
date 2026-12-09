export type HorizontalAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'middle' | 'bottom';

export interface CellBorders {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
}

export interface CellStyle {
  bgColor?: string;
  textColor?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: HorizontalAlign;
  vAlign?: VerticalAlign;
  fontSize?: number;
  numFmt?: string;
  wrapText?: boolean;
  borders?: CellBorders;
}

export type CellPrimitive = string | number | boolean | null;

export interface CellImage {
  dataUrl: string;
  extension: 'png' | 'jpeg';
  width: number;
  height: number;
  name?: string;
}

export interface CellData {
  raw: CellPrimitive;
  formula?: string;
  cachedResult?: CellPrimitive;
  style?: CellStyle;
  image?: CellImage;
}

export interface MergedRange {
  s: { r: number; c: number };
  e: { r: number; c: number };
}

export interface SheetData {
  id: string;
  name: string;
  rowCount: number;
  colCount: number;
  colWidths: Record<number, number>;
  rowHeights: Record<number, number>;
  merges: MergedRange[];
  cells: Record<string, CellData>;
}

export interface WorkbookData {
  id: string;
  fileName: string;
  sheets: SheetData[];
  activeSheetIndex: number;
  updatedAt: number;
}

export interface CellCoord {
  r: number;
  c: number;
}

export interface CellRange {
  start: CellCoord;
  end: CellCoord;
}

export interface QrisParsedData {
  raw: string;
  isValidQris: boolean;
  crcValid: boolean;
  pointOfInitiation: 'static' | 'dynamic' | 'unknown';
  merchantName: string;
  merchantCity: string;
  amount: number | null;
  currency: string;
  nmid?: string;
  acquirer?: string;
  referenceId?: string;
  terminalId?: string;
  tags: Record<string, string>;
}

export type QrisInputMode = 'amount' | 'merchant' | 'multi_row' | 'raw';

export interface QrisScanRecord {
  id: string;
  timestamp: number;
  cellRef: string;
  sheetName: string;
  parsed: QrisParsedData;
  writtenSummary: string;
}
