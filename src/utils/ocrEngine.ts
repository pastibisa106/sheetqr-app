import { createWorker, Worker } from 'tesseract.js';

export interface OcrExtractionResult {
  text: string;
  lines: string[];
  numbers: number[];
  confidence: number;
}

let cachedWorker: Worker | null = null;
let cachedLangKey = '';

function preprocessCanvasForOcr(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  const minWidth = 1000;
  const scale = source.width < minWidth ? Math.min(2, minWidth / Math.max(1, source.width)) : 1;
  out.width = Math.round(source.width * scale);
  out.height = Math.round(source.height * scale);

  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;

  ctx.drawImage(source, 0, 0, out.width, out.height);
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const data = imgData.data;

  // Grayscale + gentle contrast stretch for clearer receipt/document OCR
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const contrasted = Math.max(0, Math.min(255, (lum - 128) * 1.35 + 128));
    data[i] = contrasted;
    data[i + 1] = contrasted;
    data[i + 2] = contrasted;
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

export function extractNumericCandidates(text: string): number[] {
  const matches = text.match(/(?:rp\.?\s*)?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\b\d{3,}\b/gi);
  if (!matches) return [];

  const seen = new Set<number>();
  const results: number[] = [];

  for (const rawMatch of matches) {
    let clean = rawMatch.replace(/rp\.?\s*/gi, '').trim();
    // Indonesian thousands separator normalization (e.g. 45.000 or 1.250.000)
    if (/^\d{1,3}(\.\d{3})+$/.test(clean)) {
      clean = clean.replace(/\./g, '');
    } else if (/^\d{1,3}(,\d{3})+$/.test(clean)) {
      clean = clean.replace(/,/g, '');
    } else {
      clean = clean.replace(/,/g, '.');
    }
    const val = Number(clean);
    if (Number.isFinite(val) && val > 0 && !seen.has(val)) {
      seen.add(val);
      results.push(val);
    }
  }

  return results;
}

export async function extractTextFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  langs: 'ind+eng' | 'eng' = 'ind+eng',
  onProgress?: (progressPct: number, statusLabel: string) => void
): Promise<OcrExtractionResult> {
  if (!cachedWorker || cachedLangKey !== langs) {
    if (cachedWorker) {
      await cachedWorker.terminate().catch(() => {});
      cachedWorker = null;
    }

    onProgress?.(10, 'Memuat mesin OCR offline...');
    cachedWorker = await createWorker(langs, 1, {
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract',
      langPath: '/tessdata',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onProgress?.(Math.round(35 + m.progress * 60), 'Membaca teks dari foto...');
        } else if (m.status === 'loading language traineddata') {
          onProgress?.(Math.round(15 + m.progress * 20), 'Memuat kamus Bahasa Indonesia...');
        }
      },
    });
    cachedLangKey = langs;
  }

  onProgress?.(35, 'Memproses gambar...');
  const processed = preprocessCanvasForOcr(sourceCanvas);
  const { data } = await cachedWorker.recognize(processed);

  const rawText = (data.text || '').trim();
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const numbers = extractNumericCandidates(rawText);
  onProgress?.(100, 'Selesai');

  return {
    text: rawText,
    lines,
    numbers,
    confidence: Math.round(data.confidence || 0),
  };
}
