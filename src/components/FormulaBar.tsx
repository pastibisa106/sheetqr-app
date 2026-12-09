import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Redo2, Undo2, X } from 'lucide-react';

interface FormulaBarProps {
  activeRangeRef: string;
  rawInputValue: string;
  hasFormula: boolean;
  showFormulas: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onToggleShowFormulas: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCommitValue: (value: string) => void;
  onNavigateRange: (rangeText: string) => boolean;
}

export const FormulaBar: React.FC<FormulaBarProps> = ({
  activeRangeRef,
  rawInputValue,
  hasFormula,
  showFormulas,
  canUndo,
  canRedo,
  onToggleShowFormulas,
  onUndo,
  onRedo,
  onCommitValue,
  onNavigateRange,
}) => {
  const [draft, setDraft] = useState(rawInputValue);
  const [isFocused, setIsFocused] = useState(false);

  const [nameBoxDraft, setNameBoxDraft] = useState(activeRangeRef);
  const [isNameBoxFocused, setIsNameBoxFocused] = useState(false);
  const nameBoxInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(rawInputValue);
  }, [rawInputValue, activeRangeRef]);

  useEffect(() => {
    if (!isNameBoxFocused) {
      setNameBoxDraft(activeRangeRef);
    }
  }, [activeRangeRef, isNameBoxFocused]);

  const handleCommit = () => {
    if (draft !== rawInputValue) {
      onCommitValue(draft);
    }
    setIsFocused(false);
  };

  const handleCancel = () => {
    setDraft(rawInputValue);
    setIsFocused(false);
  };

  const handleNameBoxCommit = () => {
    const trimmed = nameBoxDraft.trim().toUpperCase();
    if (trimmed && trimmed !== activeRangeRef) {
      const ok = onNavigateRange(trimmed);
      if (!ok) {
        setNameBoxDraft(activeRangeRef);
      }
    } else {
      setNameBoxDraft(activeRangeRef);
    }
    setIsNameBoxFocused(false);
  };

  const isRangeDisplay = activeRangeRef.includes(':') || isNameBoxFocused;

  return (
    <div className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 bg-slate-50 border-b border-slate-200 shrink-0">
      {/* Interactive Name Box (tap to type e.g. A1:A10) */}
      <input
        ref={nameBoxInputRef}
        type="text"
        value={nameBoxDraft}
        onFocus={(e) => {
          setIsNameBoxFocused(true);
          e.currentTarget.select();
        }}
        onChange={(e) => setNameBoxDraft(e.target.value.toUpperCase())}
        onBlur={handleNameBoxCommit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleNameBoxCommit();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setNameBoxDraft(activeRangeRef);
            setIsNameBoxFocused(false);
            e.currentTarget.blur();
          }
        }}
        aria-label="Koordinat atau blok sel"
        title="Ketuk untuk lompat atau blok sel (contoh: A1:A10)"
        className={`h-8 px-1.5 text-center rounded-md bg-white border text-xs font-semibold text-slate-800 shrink-0 tabular-nums outline-none transition-all ${
          isNameBoxFocused
            ? 'w-24 sm:w-28 border-emerald-600 ring-1 ring-emerald-600/20'
            : isRangeDisplay
            ? 'w-20 sm:w-24 border-emerald-300 bg-emerald-50/60 text-emerald-800'
            : 'w-14 sm:w-16 border-slate-200 hover:border-slate-300'
        }`}
        style={{ fontFamily: 'var(--font-mono)' }}
      />

      {/* Undo / Redo */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-200/70 disabled:opacity-30 transition-colors"
          title="Urungkan (Undo)"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-200/70 disabled:opacity-30 transition-colors"
          title="Ulangi (Redo)"
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      {/* fx Formula Input */}
      <div className="flex-1 flex items-center bg-white border border-slate-200 focus-within:border-emerald-600 focus-within:ring-1 focus-within:ring-emerald-600/20 rounded-md h-8 px-2 min-w-0">
        <span
          className={`text-xs font-semibold italic mr-2 select-none shrink-0 ${
            hasFormula ? 'text-emerald-600' : 'text-slate-400'
          }`}
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          fx
        </span>
        <input
          type="text"
          value={draft}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleCommit();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              handleCancel();
              (e.target as HTMLInputElement).blur();
            }
          }}
          placeholder="Ketik nilai atau rumus (cth: =SUM(E5:E15))"
          className="w-full text-xs sm:text-sm text-slate-900 bg-transparent outline-none truncate"
          style={{ fontFamily: draft.startsWith('=') ? 'var(--font-mono)' : 'var(--font-sans)' }}
        />
        {isFocused && (
          <div className="flex items-center gap-0.5 ml-1 shrink-0">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleCancel();
              }}
              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
              title="Batal"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                handleCommit();
              }}
              className="p-1 rounded text-emerald-600 hover:bg-emerald-50"
              title="Terapkan"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Show Formulas Toggle */}
      <button
        type="button"
        onClick={onToggleShowFormulas}
        className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
          showFormulas
            ? 'bg-emerald-600 text-white border-emerald-600'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
        }`}
        title="Tampilkan / sembunyikan rumus di seluruh sel"
      >
        {showFormulas ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        <span className="hidden sm:inline">Rumus</span>
      </button>
    </div>
  );
};
