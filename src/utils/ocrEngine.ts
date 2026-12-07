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
  const minWidth = 900;
  const maxWidth = 1600;
  let scale = 1;
  if (source.width < minWidth) {
    scale = Math.min(2, minWidth / Math.max(1, source.width));
  } else if (source.width > maxWidth) {
    scale = maxWidth / source.width;
  }

  out.width = Math.max(1, Math.round(source.width * scale));
  out.height = Math.max(1, Math.round(source.height * scale));

  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;

  ctx.drawImage(source, 0, 0, out.width, out.height);
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const data = imgData.data;

  // Grayscale + contrast stretch for clearer receipt/document OCR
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
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  let lastWorkerError: string | null = null;

  try {
    if (!cachedWorker || cachedLangKey !== langs) {
      if (cachedWorker) {
        await cachedWorker.terminate().catch(() => {});
        cachedWorker = null;
      }

      onProgress?.(10, 'Memuat mesin OCR offline...');
      cachedWorker = await createWorker(langs, 1, {
        workerPath: `${origin}/tesseract/worker.min.js`,
        corePath: `${origin}/tesseract`,
        langPath: `${origin}/tessdata`,
        gzip: true,
        workerBlobURL: false,
        logger: (m) => {
          if (m.status === 'recognizing text') {
            onProgress?.(Math.round(35 + m.progress * 60), 'Membaca teks dari foto...');
          } else if (m.status === 'loading language traineddata') {
            onProgress?.(Math.round(15 + m.progress * 20), 'Memuat kamus Indonesia...');
          }
        },
        errorHandler: (err) => {
          lastWorkerError =
            err instanceof Error ? err.message : typeof err === 'string' ? err : 'Worker OCR error';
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
  } catch (err) {
    if (cachedWorker) {
      await cachedWorker.terminate().catch(() => {});
      cachedWorker = null;
      cachedLangKey = '';
    }
    const reason =
      lastWorkerError ||
      (err instanceof Error ? err.message : typeof err === 'string' ? err : 'Gagal memproses gambar');
    throw new Error(reason);
  }
}
