import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CellCoord,
  CellPrimitive,
  CellRange,
  MergedRange,
  SheetData,
} from '../types/spreadsheet';
import {
  cellKey,
  colIndexToLetter,
  formatDisplayValue,
  getSheetBounds,
  isMultiCellRange,
  normalizeRange,
} from '../utils/formulaEngine';

interface SpreadsheetGridProps {
  sheet: SheetData;
  evaluatedCells: Map<string, CellPrimitive>;
  activeCell: CellCoord;
  selectionRange: CellRange;
  showFormulas: boolean;
  externalEditTrigger: number;
  onChangeSelection: (active: CellCoord, range: CellRange) => void;
  onCommitCell: (coord: CellCoord, rawInput: string) => void;
  onClearRange: () => void;
  onCopyRange?: () => void;
  onPasteRange?: () => void;
  onResizeColumn: (colIdx: number, width: number) => void;
}

type DragMode = 'mouse' | 'handle-end' | 'handle-start' | 'touch-range';

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  sheet,
  evaluatedCells,
  activeCell,
  selectionRange,
  showFormulas,
  externalEditTrigger,
  onChangeSelection,
  onCommitCell,
  onClearRange,
  onCopyRange,
  onPasteRange,
  onResizeColumn,
}) => {
  const { rows, cols } = useMemo(() => getSheetBounds(sheet), [sheet]);
  const [editingCoord, setEditingCoord] = useState<CellCoord | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [isDragBlocking, setIsDragBlocking] = useState(false);

  const gridContainerRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const lastTapRef = useRef<{ key: string; time: number } | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const justFinishedDragTimeRef = useRef<number>(0);

  const dragStateRef = useRef<{
    active: boolean;
    mode: DragMode;
    anchor: CellCoord;
    activeCell: CellCoord;
  } | null>(null);

  const longPressTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{
    x: number;
    y: number;
    coord: CellCoord;
  } | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const lastPointerClientRef = useRef<{ x: number; y: number } | null>(null);

  const normRange = useMemo(
    () => normalizeRange(selectionRange),
    [selectionRange]
  );
  const isMultiSelected = useMemo(
    () => isMultiCellRange(selectionRange),
    [selectionRange]
  );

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

  // Scroll cell into view when activeCell changes via Name Box or keyboard
  const scrollCellIntoView = useCallback((coord: CellCoord) => {
    const container = gridContainerRef.current;
    if (!container) return;
    const td = container.querySelector<HTMLElement>(
      `td[data-r="${coord.r}"][data-c="${coord.c}"]`
    );
    if (td) {
      td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, []);

  useEffect(() => {
    if (!dragStateRef.current?.active) {
      scrollCellIntoView(activeCell);
    }
  }, [activeCell, scrollCellIntoView]);

  const commitInlineEdit = (moveDown = false) => {
    if (!editingCoord) return;
    onCommitCell(editingCoord, editDraft);
    const nextR = Math.min(rows - 1, editingCoord.r + 1);
    const prevC = editingCoord.c;
    setEditingCoord(null);
    if (moveDown) {
      const next = { r: nextR, c: prevC };
      onChangeSelection(next, { start: next, end: next });
    }
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const cancelInlineEdit = () => {
    setEditingCoord(null);
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const findCellAtPoint = useCallback(
    (clientX: number, clientY: number): CellCoord | null => {
      const el = document.elementFromPoint(clientX, clientY);
      const td = el?.closest('td[data-r][data-c]') as HTMLElement | null;
      if (!td) return null;
      const r = Number(td.dataset.r);
      const c = Number(td.dataset.c);
      if (Number.isNaN(r) || Number.isNaN(c)) return null;
      return { r, c };
    },
    []
  );

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const stopDrag = useCallback(() => {
    if (dragStateRef.current?.active) {
      justFinishedDragTimeRef.current = Date.now();
    }
    dragStateRef.current = null;
    lastPointerClientRef.current = null;
    setIsDragBlocking(false);
    stopAutoScroll();
  }, [stopAutoScroll]);

  const updateRangeFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const drag = dragStateRef.current;
      if (!drag || !drag.active) return;
      const hit = findCellAtPoint(clientX, clientY);
      if (!hit) return;
      onChangeSelection(drag.activeCell, {
        start: drag.anchor,
        end: hit,
      });
    },
    [findCellAtPoint, onChangeSelection]
  );

  const startAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) return;
    const step = () => {
      const drag = dragStateRef.current;
      const container = gridContainerRef.current;
      const pt = lastPointerClientRef.current;
      if (!drag?.active || !container || !pt) {
        autoScrollRafRef.current = null;
        return;
      }

      const rect = container.getBoundingClientRect();
      const edge = 38;
      let dx = 0;
      let dy = 0;

      if (pt.y < rect.top + 28 + edge) dy = -10;
      else if (pt.y > rect.bottom - edge) dy = 10;

      if (pt.x < rect.left + 44 + edge) dx = -12;
      else if (pt.x > rect.right - edge) dx = 12;

      if (dx !== 0 || dy !== 0) {
        container.scrollBy(dx, dy);
        updateRangeFromPoint(pt.x, pt.y);
      }
      autoScrollRafRef.current = requestAnimationFrame(step);
    };
    autoScrollRafRef.current = requestAnimationFrame(step);
  }, [updateRangeFromPoint]);

  // Global drag listeners for mouse & touch range selection
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!dragStateRef.current?.active) return;
      lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      updateRangeFromPoint(e.clientX, e.clientY);
      startAutoScrollLoop();
    };

    const handleMouseUp = () => {
      if (dragStateRef.current?.active) {
        stopDrag();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (longPressTimerRef.current !== null && touchOriginRef.current && e.touches.length === 1) {
        const t = e.touches[0];
        const dist = Math.hypot(
          t.clientX - touchOriginRef.current.x,
          t.clientY - touchOriginRef.current.y
        );
        if (dist > 8) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
          touchOriginRef.current = null;
        }
      }

      if (!dragStateRef.current?.active) return;
      if (e.touches.length === 0) return;
      e.preventDefault();
      const t = e.touches[0];
      lastPointerClientRef.current = { x: t.clientX, y: t.clientY };
      updateRangeFromPoint(t.clientX, t.clientY);
      startAutoScrollLoop();
    };

    const handleTouchEnd = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      touchOriginRef.current = null;
      if (dragStateRef.current?.active) {
        stopDrag();
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      stopAutoScroll();
    };
  }, [startAutoScrollLoop, stopAutoScroll, stopDrag, updateRangeFromPoint]);

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCoord) return;

    const focus = selectionRange.end;
    const moveSingle = (next: CellCoord) => {
      onChangeSelection(next, { start: next, end: next });
      scrollCellIntoView(next);
    };
    const extendRange = (nextEnd: CellCoord) => {
      onChangeSelection(activeCell, { start: activeCell, end: nextEnd });
      scrollCellIntoView(nextEnd);
    };

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      onChangeSelection(
        { r: 0, c: 0 },
        { start: { r: 0, c: 0 }, end: { r: rows - 1, c: cols - 1 } }
      );
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      if (onCopyRange) {
        e.preventDefault();
        onCopyRange();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      if (onPasteRange) {
        e.preventDefault();
        onPasteRange();
      }
      return;
    }

    if (e.key === 'Escape' && isMultiSelected) {
      e.preventDefault();
      onChangeSelection(activeCell, { start: activeCell, end: activeCell });
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (e.shiftKey) {
        extendRange({ r: Math.max(0, focus.r - 1), c: focus.c });
      } else {
        moveSingle({ r: Math.max(0, activeCell.r - 1), c: activeCell.c });
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (e.shiftKey) {
        extendRange({ r: Math.min(rows - 1, focus.r + 1), c: focus.c });
      } else {
        moveSingle({ r: Math.min(rows - 1, activeCell.r + 1), c: activeCell.c });
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey) {
        extendRange({ r: focus.r, c: Math.max(0, focus.c - 1) });
      } else {
        moveSingle({ r: activeCell.r, c: Math.max(0, activeCell.c - 1) });
      }
    } else if (e.key === 'ArrowRight' || e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey && e.key === 'ArrowRight') {
        extendRange({ r: focus.r, c: Math.min(cols - 1, focus.c + 1) });
      } else {
        moveSingle({ r: activeCell.r, c: Math.min(cols - 1, activeCell.c + 1) });
      }
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      beginEdit(activeCell);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onClearRange();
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

  const handleCellMouseDown = (
    e: React.MouseEvent<HTMLTableCellElement>,
    r: number,
    c: number
  ) => {
    if (e.button !== 0) return;
    if (Date.now() - lastTouchTimeRef.current < 500) return;

    if (editingCoord && (editingCoord.r !== r || editingCoord.c !== c)) {
      commitInlineEdit(false);
    }
    if (editingCoord?.r === r && editingCoord?.c === c) return;

    if (e.shiftKey) {
      e.preventDefault();
      onChangeSelection(activeCell, { start: activeCell, end: { r, c } });
      gridContainerRef.current?.focus({ preventScroll: true });
      return;
    }

    const clicked = { r, c };
    onChangeSelection(clicked, { start: clicked, end: clicked });
    dragStateRef.current = {
      active: true,
      mode: 'mouse',
      anchor: clicked,
      activeCell: clicked,
    };
    setIsDragBlocking(true);
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const handleCellTouchStart = (
    e: React.TouchEvent<HTMLTableCellElement>,
    r: number,
    c: number
  ) => {
    lastTouchTimeRef.current = Date.now();
    if (e.touches.length !== 1) return;
    if (editingCoord?.r === r && editingCoord?.c === c) return;

    const t = e.touches[0];
    touchOriginRef.current = { x: t.clientX, y: t.clientY, coord: { r, c } };
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = window.setTimeout(() => {
      const origin = touchOriginRef.current;
      if (!origin) return;
      if (editingCoord) {
        commitInlineEdit(false);
      }
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(15);
      }
      onChangeSelection(origin.coord, {
        start: origin.coord,
        end: origin.coord,
      });
      dragStateRef.current = {
        active: true,
        mode: 'touch-range',
        anchor: origin.coord,
        activeCell: origin.coord,
      };
      setIsDragBlocking(true);
      longPressTimerRef.current = null;
    }, 320);
  };

  const handleCellClick = (
    e: React.MouseEvent<HTMLTableCellElement>,
    r: number,
    c: number
  ) => {
    if (Date.now() - justFinishedDragTimeRef.current < 350) {
      return;
    }
    if (editingCoord && (editingCoord.r !== r || editingCoord.c !== c)) {
      commitInlineEdit(false);
    }
    if (e.shiftKey) return;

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

    if (Date.now() - lastTouchTimeRef.current < 500) {
      const tapped = { r, c };
      onChangeSelection(tapped, { start: tapped, end: tapped });
    }
  };

  const startHandleDrag = (
    handleType: 'handle-end' | 'handle-start',
    clientX: number,
    clientY: number
  ) => {
    if (editingCoord) {
      commitInlineEdit(false);
    }
    const anchor: CellCoord =
      handleType === 'handle-end'
        ? { r: normRange.minR, c: normRange.minC }
        : { r: normRange.maxR, c: normRange.maxC };

    dragStateRef.current = {
      active: true,
      mode: handleType,
      anchor,
      activeCell: anchor,
    };
    lastPointerClientRef.current = { x: clientX, y: clientY };
    setIsDragBlocking(true);
  };

  const handleSelectColumn = (c: number, shiftKey: boolean) => {
    if (editingCoord) commitInlineEdit(false);
    if (shiftKey) {
      const startC = activeCell.c;
      onChangeSelection(
        { r: 0, c: startC },
        { start: { r: 0, c: startC }, end: { r: rows - 1, c } }
      );
    } else {
      onChangeSelection(
        { r: 0, c },
        { start: { r: 0, c }, end: { r: rows - 1, c } }
      );
    }
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const handleSelectRow = (r: number, shiftKey: boolean) => {
    if (editingCoord) commitInlineEdit(false);
    if (shiftKey) {
      const startR = activeCell.r;
      onChangeSelection(
        { r: startR, c: 0 },
        { start: { r: startR, c: 0 }, end: { r, c: cols - 1 } }
      );
    } else {
      onChangeSelection(
        { r, c: 0 },
        { start: { r, c: 0 }, end: { r, c: cols - 1 } }
      );
    }
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const handleSelectAll = () => {
    if (editingCoord) commitInlineEdit(false);
    onChangeSelection(
      { r: 0, c: 0 },
      { start: { r: 0, c: 0 }, end: { r: rows - 1, c: cols - 1 } }
    );
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  return (
    <div
      ref={gridContainerRef}
      tabIndex={0}
      onKeyDown={handleGridKeyDown}
      className={`flex-1 overflow-auto sheet-scroll bg-slate-100 outline-none relative select-none ${
        isDragBlocking ? 'touch-none' : ''
      }`}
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
            {/* Top-left corner cell: tap to select all */}
            <th
              onClick={handleSelectAll}
              title="Pilih semua sel"
              className="sticky top-0 left-0 z-30 h-7 bg-slate-100 hover:bg-slate-200 border-b border-r border-slate-300 text-[10px] font-semibold text-slate-400 cursor-pointer"
            >
              #
            </th>

            {Array.from({ length: cols }, (_, c) => {
              const isColInSelection =
                c >= normRange.minC && c <= normRange.maxC;
              return (
                <th
                  key={c}
                  onClick={(e) => handleSelectColumn(c, e.shiftKey)}
                  title={`Ketuk untuk blok kolom ${colIndexToLetter(c)}`}
                  className={`sticky top-0 z-20 h-7 border-b border-r border-slate-300 text-[11px] font-semibold relative transition-colors cursor-pointer ${
                    isColInSelection
                      ? 'bg-emerald-100/90 text-emerald-800 border-b-emerald-600'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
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
                    onClick={(e) => e.stopPropagation()}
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
            const isRowInSelection =
              r >= normRange.minR && r <= normRange.maxR;

            return (
              <tr key={r} style={{ height: rowHeight }}>
                {/* Sticky Row Header */}
                <th
                  onClick={(e) => handleSelectRow(r, e.shiftKey)}
                  title={`Ketuk untuk blok baris ${r + 1}`}
                  className={`sticky left-0 z-10 border-b border-r border-slate-300 text-[11px] font-medium tabular-nums cursor-pointer transition-colors ${
                    isRowInSelection
                      ? 'bg-emerald-100/90 text-emerald-800 font-semibold border-r-emerald-600'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200/70'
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
                  const endR = r + rowSpan - 1;
                  const endC = c + colSpan - 1;

                  const cell = sheet.cells[k];
                  const isActive = activeCell.r === r && activeCell.c === c;
                  const isEditing =
                    editingCoord?.r === r && editingCoord?.c === c;

                  const inSelection =
                    endR >= normRange.minR &&
                    r <= normRange.maxR &&
                    endC >= normRange.minC &&
                    c <= normRange.maxC;

                  const isTopEdge = inSelection && r <= normRange.minR;
                  const isBottomEdge = inSelection && endR >= normRange.maxR;
                  const isLeftEdge = inSelection && c <= normRange.minC;
                  const isRightEdge = inSelection && endC >= normRange.maxC;

                  const showTopLeftHandle =
                    !isEditing && isTopEdge && isLeftEdge;
                  const showBottomRightHandle =
                    !isEditing && isBottomEdge && isRightEdge;

                  const evalValue = evaluatedCells.has(k)
                    ? evaluatedCells.get(k) ?? null
                    : cell?.raw ?? null;

                  const displayStr =
                    showFormulas && cell?.formula
                      ? cell.formula
                      : formatDisplayValue(evalValue, cell?.style?.numFmt);

                  const isNumeric =
                    typeof evalValue === 'number' && !showFormulas;
                  const isError =
                    typeof evalValue === 'string' &&
                    evalValue.startsWith('#') &&
                    [
                      '#REF!',
                      '#DIV/0!',
                      '#VALUE!',
                      '#NAME?',
                      '#NUM!',
                      '#N/A',
                      '#ERROR!',
                    ].some((err) => evalValue.startsWith(err));

                  // Build crisp selection borders + subtle emerald range tint without wiping custom bgColor
                  const boxShadows: string[] = [];
                  if (inSelection && (!isActive || isMultiSelected)) {
                    boxShadows.push('inset 0 0 0 9999px rgba(16, 185, 129, 0.14)');
                  }
                  if (isTopEdge) boxShadows.push('inset 0 2px 0 0 #059669');
                  if (isBottomEdge) boxShadows.push('inset 0 -2px 0 0 #059669');
                  if (isLeftEdge) boxShadows.push('inset 2px 0 0 0 #059669');
                  if (isRightEdge) boxShadows.push('inset -2px 0 0 0 #059669');

                  const styleObj: React.CSSProperties = {
                    backgroundColor: cell?.style?.bgColor || '#FFFFFF',
                    color: isError
                      ? '#DC2626'
                      : cell?.style?.textColor || '#0F172A',
                    fontWeight: cell?.style?.bold ? 700 : 400,
                    fontStyle: cell?.style?.italic ? 'italic' : 'normal',
                    textDecoration: cell?.style?.underline
                      ? 'underline'
                      : 'none',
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
                    boxShadow:
                      boxShadows.length > 0 ? boxShadows.join(', ') : undefined,
                  };

                  return (
                    <td
                      key={c}
                      data-r={r}
                      data-c={c}
                      rowSpan={rowSpan}
                      colSpan={colSpan}
                      onMouseDown={(e) => handleCellMouseDown(e, r, c)}
                      onTouchStart={(e) => handleCellTouchStart(e, r, c)}
                      onClick={(e) => handleCellClick(e, r, c)}
                      onDoubleClick={() => beginEdit({ r, c })}
                      style={styleObj}
                      className={`relative border-b border-r border-slate-200 px-2 py-0.5 align-middle cursor-cell ${
                        isActive
                          ? 'outline-2 -outline-offset-2 outline-emerald-600 z-10'
                          : inSelection
                          ? 'z-[5]'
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
                              const next = {
                                r,
                                c: Math.min(cols - 1, c + 1),
                              };
                              onChangeSelection(next, {
                                start: next,
                                end: next,
                              });
                            }
                          }}
                          className="w-full h-full bg-white text-slate-900 text-xs sm:text-sm outline-none px-0.5 select-text"
                          style={{
                            fontFamily: editDraft.startsWith('=')
                              ? 'var(--font-mono)'
                              : 'var(--font-sans)',
                          }}
                        />
                      ) : cell?.image ? (
                        <div className="flex flex-col items-center justify-center gap-0.5 w-full h-full py-0.5 overflow-hidden">
                          <img
                            src={cell.image.dataUrl}
                            alt={cell.image.name || 'Gambar sel'}
                            className="max-h-20 max-w-full w-auto object-contain rounded-sm pointer-events-none"
                          />
                          {displayStr && (
                            <span className="truncate w-full text-[11px] leading-tight">
                              {displayStr}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`truncate leading-snug overflow-hidden ${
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

                      {/* Top-Left Selection Drag Handle (Touch & Mouse) */}
                      {showTopLeftHandle && (
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            startHandleDrag('handle-start', e.clientX, e.clientY);
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            lastTouchTimeRef.current = Date.now();
                            if (e.touches.length === 1) {
                              startHandleDrag(
                                'handle-start',
                                e.touches[0].clientX,
                                e.touches[0].clientY
                              );
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          title="Seret untuk memperluas blok sel"
                          className={`absolute z-30 w-6 h-6 flex items-center justify-center touch-none cursor-nwse-resize ${
                            r === 0 && c === 0
                              ? 'top-0 left-0 -translate-x-1 -translate-y-1'
                              : '-top-3 -left-3'
                          }`}
                        >
                          <span className="w-3 h-3 rounded-full bg-emerald-600 border-2 border-white shadow-md pointer-events-none" />
                        </div>
                      )}

                      {/* Bottom-Right Selection Drag Handle (Touch & Mouse) */}
                      {showBottomRightHandle && (
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            startHandleDrag('handle-end', e.clientX, e.clientY);
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            lastTouchTimeRef.current = Date.now();
                            if (e.touches.length === 1) {
                              startHandleDrag(
                                'handle-end',
                                e.touches[0].clientX,
                                e.touches[0].clientY
                              );
                            }
                          }}
                          onClick={(e) => e.stopPropagation()}
                          title="Seret sudut ini untuk blok sel (misal A1:A10)"
                          className="absolute -bottom-3 -right-3 z-30 w-7 h-7 flex items-center justify-center touch-none cursor-nwse-resize"
                        >
                          <span className="w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow-md pointer-events-none" />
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
