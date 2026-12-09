import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ClipboardCopy,
  ClipboardPaste,
  Eraser,
  ImagePlus,
  Italic,
  PaintBucket,
  Plus,
  Type,
} from 'lucide-react';
import { CellStyle, HorizontalAlign } from '../types/spreadsheet';

const FILL_COLORS = [
  { label: 'Tanpa Warna', hex: '' },
  { label: 'Putih', hex: '#FFFFFF' },
  { label: 'Kuning Lembut', hex: '#FEF9C3' },
  { label: 'Hijau Mint', hex: '#D1FAE5' },
  { label: 'Biru Langit', hex: '#DBEAFE' },
  { label: 'Oranye Hangat', hex: '#FFEDD5' },
  { label: 'Merah Muda', hex: '#FFE4E6' },
  { label: 'Abu-abu Muda', hex: '#F1F5F9' },
  { label: 'Hijau Emerald', hex: '#059669' },
  { label: 'Biru Navy', hex: '#1E3A8A' },
  { label: 'Kuning Emas', hex: '#FACC15' },
  { label: 'Merah Terang', hex: '#DC2626' },
  { label: 'Gelap Slate', hex: '#0F172A' },
];

const TEXT_COLORS = [
  { label: 'Hitam Slate', hex: '#0F172A' },
  { label: 'Putih', hex: '#FFFFFF' },
  { label: 'Abu-abu', hex: '#64748B' },
  { label: 'Hijau Emerald', hex: '#059669' },
  { label: 'Biru', hex: '#2563EB' },
  { label: 'Merah', hex: '#DC2626' },
  { label: 'Oranye', hex: '#D97706' },
];

interface FormatToolbarProps {
  currentStyle?: CellStyle;
  hasImage?: boolean;
  hasClipboard?: boolean;
  onUpdateStyle: (patch: Partial<CellStyle>) => void;
  onOpenInsertImage: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onClearCell: () => void;
  onAddRow: () => void;
  onAddCol: () => void;
}

export const FormatToolbar: React.FC<FormatToolbarProps> = ({
  currentStyle,
  hasImage,
  hasClipboard,
  onUpdateStyle,
  onOpenInsertImage,
  onCopy,
  onPaste,
  onClearCell,
  onAddRow,
  onAddCol,
}) => {
  const [openMenu, setOpenMenu] = useState<'fill' | 'text' | null>(null);

  const activeFill = currentStyle?.bgColor || '';
  const activeText = currentStyle?.textColor || '#0F172A';
  const activeNumFmt = currentStyle?.numFmt || '';

  const setAlign = (align: HorizontalAlign) => onUpdateStyle({ align });

  return (
    <div className="relative bg-white border-b border-slate-200 px-2 sm:px-3 py-1 shrink-0 z-20">
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {/* Fill Color Button */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'fill' ? null : 'fill')}
          className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            openMenu === 'fill'
              ? 'bg-slate-100 border-slate-300 text-slate-900'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Warnai Latar Sel"
        >
          <PaintBucket className="w-3.5 h-3.5" />
          <span
            className="w-3.5 h-3.5 rounded-sm border border-slate-300 shrink-0"
            style={{ backgroundColor: activeFill || '#FFFFFF' }}
          />
          <span className="hidden md:inline">Warna Sel</span>
        </button>

        {/* Text Color Button */}
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === 'text' ? null : 'text')}
          className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            openMenu === 'text'
              ? 'bg-slate-100 border-slate-300 text-slate-900'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Warna Teks"
        >
          <Type className="w-3.5 h-3.5" />
          <span
            className="w-3.5 h-1 rounded-full shrink-0"
            style={{ backgroundColor: activeText }}
          />
        </button>

        {/* Insert Image Button */}
        <button
          type="button"
          onClick={onOpenInsertImage}
          className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
            hasImage
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
          title="Sisipkan Gambar ke Sel (Insert Image)"
        >
          <ImagePlus className="w-3.5 h-3.5 text-emerald-600" />
          <span>Gambar</span>
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* Bold & Italic */}
        <button
          type="button"
          onClick={() => onUpdateStyle({ bold: !currentStyle?.bold })}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border text-xs transition-colors shrink-0 ${
            currentStyle?.bold
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Tebal (Bold)"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onUpdateStyle({ italic: !currentStyle?.italic })}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border text-xs transition-colors shrink-0 ${
            currentStyle?.italic
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Miring (Italic)"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* Alignments */}
        <button
          type="button"
          onClick={() => setAlign('left')}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors shrink-0 ${
            currentStyle?.align === 'left'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Rata Kiri"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setAlign('center')}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors shrink-0 ${
            currentStyle?.align === 'center'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Rata Tengah"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setAlign('right')}
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors shrink-0 ${
            currentStyle?.align === 'right'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Rata Kanan"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* Quick Number Formats */}
        <button
          type="button"
          onClick={() =>
            onUpdateStyle({
              numFmt: activeNumFmt.includes('Rp') ? undefined : '"Rp"#,##0',
              align: activeNumFmt.includes('Rp') ? currentStyle?.align : 'right',
            })
          }
          className={`px-2.5 h-8 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeNumFmt.includes('Rp')
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Format Rupiah (Rp)"
        >
          Rp
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateStyle({
              numFmt: activeNumFmt.includes('%') ? undefined : '0.0%',
            })
          }
          className={`px-2.5 h-8 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeNumFmt.includes('%')
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
          title="Format Persentase (%)"
        >
          %
        </button>

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* Copy / Paste */}
        <button
          type="button"
          onClick={onCopy}
          className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shrink-0"
          title="Salin sel/blok aktif"
        >
          <ClipboardCopy className="w-3.5 h-3.5" />
        </button>
        {hasClipboard && (
          <button
            type="button"
            onClick={onPaste}
            className="inline-flex items-center gap-1 px-2 h-8 rounded-md border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-medium whitespace-nowrap shrink-0"
            title="Tempel hasil salinan ke sel aktif"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Tempel</span>
          </button>
        )}

        <div className="w-px h-5 bg-slate-200 mx-0.5 shrink-0" />

        {/* Sheet Row / Col & Clear */}
        <button
          type="button"
          onClick={onAddRow}
          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Baris</span>
        </button>
        <button
          type="button"
          onClick={onAddCol}
          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Kolom</span>
        </button>
        <button
          type="button"
          onClick={onClearCell}
          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-slate-200 bg-white text-xs font-medium text-rose-600 hover:bg-rose-50 whitespace-nowrap shrink-0"
          title="Hapus isi sel atau blok aktif"
        >
          <Eraser className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Hapus</span>
        </button>
      </div>

      {/* Color Picker Popover */}
      {openMenu && (
        <div className="absolute left-2 sm:left-3 top-11 z-40 w-72 rounded-xl bg-white border border-slate-200 shadow-lg p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-800">
              {openMenu === 'fill' ? 'Pilih Warna Latar Sel' : 'Pilih Warna Teks'}
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="text-xs text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
            >
              Tutup
            </button>
          </div>

          <div className="grid grid-cols-6 gap-1.5">
            {(openMenu === 'fill' ? FILL_COLORS : TEXT_COLORS).map((c) => (
              <button
                key={c.label}
                type="button"
                title={c.label}
                onClick={() => {
                  if (openMenu === 'fill') {
                    onUpdateStyle({ bgColor: c.hex || undefined });
                  } else {
                    onUpdateStyle({ textColor: c.hex });
                  }
                  setOpenMenu(null);
                }}
                className="h-8 rounded-md border border-slate-300 flex items-center justify-center text-[10px] font-semibold transition-transform active:scale-95"
                style={{
                  backgroundColor: c.hex || '#FFFFFF',
                  color: c.hex === '#0F172A' || c.hex === '#1E3A8A' || c.hex === '#DC2626' || c.hex === '#059669' ? '#FFFFFF' : '#0F172A',
                }}
              >
                {c.hex === '' ? '×' : ''}
              </button>
            ))}
          </div>

          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
            <label className="text-xs text-slate-600">Warna Kustom:</label>
            <input
              type="color"
              value={openMenu === 'fill' ? activeFill || '#FEF9C3' : activeText}
              onChange={(e) => {
                const hex = e.target.value.toUpperCase();
                if (openMenu === 'fill') {
                  onUpdateStyle({ bgColor: hex });
                } else {
                  onUpdateStyle({ textColor: hex });
                }
              }}
              className="w-10 h-7 rounded cursor-pointer border border-slate-200"
            />
          </div>
        </div>
      )}
    </div>
  );
};
