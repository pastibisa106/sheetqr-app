import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CellCoord, CellPrimitive, MergedRange, SheetData } from '../types/spreadsheet';
import {
  cellKey,
  colIndexToLetter,
  formatDisplayValue,
  getSheetBounds,
} from '../utils/formulaEngine';

interface SpreadsheetGridProps {
  sheet: SheetData;
  evaluatedCells: Map<string, CellPrimitive>;
  activeCell: CellCoord;
  showFormulas: boolean;
  externalEditTrigger: number;
  onSelectCell: (coord: CellCoord) => void;
  onCommitCell: (coord: CellCoord, rawInput: string) => void;
  onResizeColumn: (colIdx: number, width: number) => void;
}

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  sheet,
  evaluatedCells,
  activeCell,
  showFormulas,
  externalEditTrigger,
  onSelectCell,
  onCommitCell,
  onResizeColumn,
}) => {
  const { rows, cols } = useMemo(() => getSheetBounds(sheet), [sheet]);
  const [editingCoord, setEditingCoord] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const lastTapRef = useRef<{ key: string; time: number } | null>(null);

  // Build merge lookup maps for fast O(1) cell rendering
  const { mergeAnchorMap, mergedHiddenSet } = useMemo(() => {
    const anchor = new Map<string, MergedRange>();
    const hidden = new Set<string>();
    for (const m of sheet.merges) {
      anchor.set(cellKey(m.s.r, m.s.c), m);
      for (let r = m.s.r; r <= m.e.r; r++) {
        for (let c = m.s.c; c <= m.e.c; c++) {
          if (r !== m.s.r || c !== m.s.c) {
            hidden.add(cellKey(r, c));
          }
        }
      }
    }
    return { mergeAnchorMap: anchor, mergedHiddenSet: hidden };
  }, [sheet.merges]);

  const beginEdit = (coord: CellCoord, initialOverride?: string) => {
    const k = cellKey(coord.r, coord.c);
    const cell = sheet.cells[k];
    const currentText =
      initialOverride !== undefined
        ? initialOverride
        : cell?.formula
        ? cell.formula
        : cell?.raw !== null && cell?.raw !== undefined
        ? String(cell.raw)
        : '';
    setEditingCoord(coord);
    setEditDraft(currentText);
  };

  // Trigger editing from mobile bottom "Edit Sel" button
  useEffect(() => {
    if (externalEditTrigger > 0) {
      beginEdit(activeCell);
    }
  }, [externalEditTrigger]);

  useEffect(() => {
    if (editingCoord && inlineInputRef.current) {
      inlineInputRef.current.focus();
    }
  }, [editingCoord]);

  const commitInlineEdit = (moveDown = false) => {
    if (!editingCoord) return;
    onCommitCell(editingCoord, editDraft);
    const nextR = Math.min(rows - 1, editingCoord.r + 1);
    const prevC = editingCoord.c;
    setEditingCoord(null);
    if (moveDown) {
      onSelectCell({ r: nextR, c: prevC });
    }
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const cancelInlineEdit = () => {
    setEditingCoord(null);
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCoord) return;

    const { r, c } = activeCell;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      onSelectCell({ r: Math.max(0, r - 1), c });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onSelectCell({ r: Math.min(rows - 1, r + 1), c });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onSelectCell({ r, c: Math.max(0, c - 1) });
    } else if (e.key === 'ArrowRight' || e.key === 'Tab') {
      e.preventDefault();
      onSelectCell({ r, c: Math.min(cols - 1, c + 1) });
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      beginEdit(activeCell);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onCommitCell(activeCell, '');
    } else if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      e.preventDefault();
      beginEdit(activeCell, e.key);
    }
  };

  const startColResize = (colIdx: number, startX: number) => {
    const startWidth = sheet.colWidths[colIdx] || 112;
    const handleMove = (moveEvt: MouseEvent) => {
      const delta = moveEvt.clientX - startX;
      onResizeColumn(colIdx, Math.max(54, Math.min(420, startWidth + delta)));
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const handleCellTap = (r: number, c: number) => {
    if (editingCoord && (editingCoord.r !== r || editingCoord.c !== c)) {
      commitInlineEdit(false);
    }
    const k = cellKey(r, c);
    const now = Date.now();
    if (
      lastTapRef.current &&
      lastTapRef.current.key === k &&
      now - lastTapRef.current.time < 320
    ) {
      beginEdit({ r, c });
      lastTapRef.current = null;
      return;
    }
    lastTapRef.current = { key: k, time: now };
    onSelectCell({ r, c });
  };

  return (
    <div
      ref={gridContainerRef}
      tabIndex={0}
      onKeyDown={handleGridKeyDown}
      className="flex-1 overflow-auto sheet-scroll bg-slate-100 outline-none relative select-none"
    >
      <table className="border-collapse table-fixed bg-white">
        <colgroup>
          <col style={{ width: 44 }} />
          {Array.from({ length: cols }, (_, c) => (
            <col key={c} style={{ width: sheet.colWidths[c] || 112 }} />
          ))}
        </colgroup>

        <thead>
          <tr>
            {/* Top-left corner cell */}
            <th className="sticky top-0 left-0 z-30 h-7 bg-slate-100 border-b border-r border-slate-300 text-[11px] font-medium text-slate-400" />

            {Array.from({ length: cols }, (_, c) => {
              const isColActive = activeCell.c === c;
              return (
                <th
                  key={c}
                  className={`sticky top-0 z-20 h-7 border-b border-r border-slate-300 text-[11px] font-semibold relative transition-colors ${
                    isColActive
                      ? 'bg-emerald-50 text-emerald-800 border-b-emerald-600'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  <div className="truncate px-1">{colIndexToLetter(c)}</div>
                  {/* Desktop column resize handle */}
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      startColResize(c, e.clientX);
                    }}
                    className="hidden sm:block absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/40"
                    title="Seret untuk ubah lebar kolom"
                  />
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {Array.from({ length: rows }, (_, r) => {
            const rowHeight = sheet.rowHeights[r] || 34;
            const isRowActive = activeCell.r === r;

            return (
              <tr key={r} style={{ height: rowHeight }}>
                {/* Sticky Row Header */}
                <th
                  className={`sticky left-0 z-10 border-b border-r border-slate-300 text-[11px] font-medium tabular-nums ${
                    isRowActive
                      ? 'bg-emerald-50 text-emerald-800 font-semibold border-r-emerald-600'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {r + 1}
                </th>

                {Array.from({ length: cols }, (_, c) => {
                  const k = cellKey(r, c);
                  if (mergedHiddenSet.has(k)) {
                    return null;
                  }

                  const merge = mergeAnchorMap.get(k);
                  const rowSpan = merge ? merge.e.r - merge.s.r + 1 : 1;
                  const colSpan = merge ? merge.e.c - merge.s.c + 1 : 1;

                  const cell = sheet.cells[k];
                  const isActive = activeCell.r === r && activeCell.c === c;
                  const isEditing =
                    editingCoord?.r === r && editingCoord?.c === c;

                  const evalValue = evaluatedCells.has(k)
                    ? evaluatedCells.get(k) ?? null
                    : cell?.raw ?? null;

                  const displayStr = showFormulas && cell?.formula
                    ? cell.formula
                    : formatDisplayValue(evalValue, cell?.style?.numFmt);

                  const isNumeric = typeof evalValue === 'number' && !showFormulas;
                  const isError =
                    typeof evalValue === 'string' &&
                    evalValue.startsWith('#') &&
                    ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#NUM!', '#N/A', '#ERROR!'].some(
                      (err) => evalValue.startsWith(err)
                    );

                  const styleObj: React.CSSProperties = {
                    backgroundColor: cell?.style?.bgColor || '#FFFFFF',
                    color: isError
                      ? '#DC2626'
                      : cell?.style?.textColor || '#0F172A',
                    fontWeight: cell?.style?.bold ? 700 : 400,
                    fontStyle: cell?.style?.italic ? 'italic' : 'normal',
                    textDecoration: cell?.style?.underline ? 'underline' : 'none',
                    textAlign:
                      cell?.style?.align || (isNumeric ? 'right' : 'left'),
                    fontSize: cell?.style?.fontSize
                      ? `${Math.min(18, Math.max(11, cell.style.fontSize))}px`
                      : '13px',
                    borderTop: cell?.style?.borders?.top
                      ? `1px solid ${cell.style.borders.top}`
                      : undefined,
                    borderRight: cell?.style?.borders?.right
                      ? `1px solid ${cell.style.borders.right}`
                      : undefined,
                    borderBottom: cell?.style?.borders?.bottom
                      ? `1px solid ${cell.style.borders.bottom}`
                      : undefined,
                    borderLeft: cell?.style?.borders?.left
                      ? `1px solid ${cell.style.borders.left}`
                      : undefined,
                  };

                  return (
                    <td
                      key={c}
                      rowSpan={rowSpan}
                      colSpan={colSpan}
                      onClick={() => handleCellTap(r, c)}
                      onDoubleClick={() => beginEdit({ r, c })}
                      style={styleObj}
                      className={`relative border-b border-r border-slate-200 px-2 py-0.5 align-middle cursor-cell overflow-hidden ${
                        isActive
                          ? 'outline-2 -outline-offset-2 outline-emerald-600 z-10'
                          : ''
                      }`}
                    >
                      {/* Formula indicator triangle */}
                      {cell?.formula && !isEditing && (
                        <span
                          className="absolute top-0 right-0 w-0 h-0 border-t-[6px] border-l-[6px] border-t-emerald-600 border-l-transparent pointer-events-none"
                          title={`Rumus: ${cell.formula}`}
                        />
                      )}

                      {isEditing ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onBlur={() => commitInlineEdit(false)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitInlineEdit(true);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelInlineEdit();
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              commitInlineEdit(false);
                              onSelectCell({ r, c: Math.min(cols - 1, c + 1) });
                            }
                          }}
                          className="w-full h-full bg-white text-slate-900 text-xs sm:text-sm outline-none px-0.5 select-text"
                          style={{
                            fontFamily: editDraft.startsWith('=')
                              ? 'var(--font-mono)'
                              : 'var(--font-sans)',
                          }}
                        />
                      ) : (
                        <div
                          className={`truncate leading-snug ${
                            isNumeric || (showFormulas && cell?.formula)
                              ? 'tabular-nums'
                              : ''
                          }`}
                          style={{
                            fontFamily:
                              (showFormulas && cell?.formula) || isNumeric
                                ? 'var(--font-mono)'
                                : 'var(--font-sans)',
                          }}
                        >
                          {displayStr}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
