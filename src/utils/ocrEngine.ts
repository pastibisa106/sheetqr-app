import { createWorker, Page, Worker } from 'tesseract.js';

export interface OcrExtractionResult {
  text: string;
  lines: string[];
  numbers: number[];
  confidence: number;
}

let cachedWorker: Worker | null = null;
let cachedLangKey = '';

/**
 * Bradley-Roth adaptive local thresholding via integral image.
 * Turns printed/label dark text crisp black on pure white while erasing
 * colored textured backgrounds (e.g. packaging, powder, wood, plastic glare).
 */
function preprocessCanvasForOcr(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  const minWidth = 1000;
  const maxWidth = 1600;
  let scale = 1;
  if (source.width < minWidth) {
    scale = Math.min(2, minWidth / Math.max(1, source.width));
  } else if (source.width > maxWidth) {
    scale = maxWidth / source.width;
  }

  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  out.width = w;
  out.height = h;

  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;

  ctx.drawImage(source, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const totalPixels = w * h;
  const lum = new Uint8Array(totalPixels);
  const integral = new Int32Array(totalPixels);

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const pIdx = (rowOffset + x) * 4;
      const v = Math.round(
        0.299 * data[pIdx] + 0.587 * data[pIdx + 1] + 0.114 * data[pIdx + 2]
      );
      lum[rowOffset + x] = v;
      rowSum += v;
      integral[rowOffset + x] = (y > 0 ? integral[(y - 1) * w + x] : 0) + rowSum;
    }
  }

  const winSize = Math.max(18, Math.round(Math.min(w, h) / 22));
  const halfWin = Math.floor(winSize / 2);
  const t = 0.12;
  const minLocalDelta = 15;

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - halfWin);
    const y2 = Math.min(h - 1, y + halfWin);
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - halfWin);
      const x2 = Math.min(w - 1, x + halfWin);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[y2 * w + x2] -
        (y1 > 0 ? integral[(y1 - 1) * w + x2] : 0) -
        (x1 > 0 ? integral[y2 * w + (x1 - 1)] : 0) +
        (y1 > 0 && x1 > 0 ? integral[(y1 - 1) * w + (x1 - 1)] : 0);

      const mean = sum / count;
      const v = lum[rowOffset + x];
      const isInk = v < mean * (1 - t) && mean - v > minLocalDelta;
      const val = isInk ? 0 : 255;

      const pIdx = (rowOffset + x) * 4;
      data[pIdx] = val;
      data[pIdx + 1] = val;
      data[pIdx + 2] = val;
      data[pIdx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

function extractCleanLines(page: Page): { lines: string[]; avgConfidence: number } {
  const cleanLines: string[] = [];
  const confidences: number[] = [];

  for (const block of page.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        if (line.confidence < 62) continue;

        const goodWords = (line.words || []).filter((word) => {
          const text = (word.text || '').trim();
          if (!text) return false;
          // Allow punctuation connectors like ':' or '-' inside high-confidence lines
          if (/^[:/\-.]$/.test(text)) {
            return word.confidence >= 55;
          }
          const alnumCount = (text.match(/[a-zA-Z0-9]/g) || []).length;
          if (alnumCount === 0) return false;
          // Drop single stray 1-char noise at low confidence
          if (text.length === 1 && word.confidence < 75) return false;
          return word.confidence >= 45;
        });

        const joined = goodWords.map((w) => w.text.trim()).join(' ').trim();
        const totalAlnum = (joined.match(/[a-zA-Z0-9]/g) || []).length;
        if (totalAlnum >= 2) {
          cleanLines.push(joined);
          confidences.push(line.confidence);
        }
      }
    }
  }

  if (cleanLines.length > 0) {
    const avg = Math.round(
      confidences.reduce((sum, c) => sum + c, 0) / confidences.length
    );
    return { lines: cleanLines, avgConfidence: avg };
  }

  // Fallback if all lines were below strict threshold
  const fallbackLines = (page.text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => (l.match(/[a-zA-Z0-9]/g) || []).length >= 2);

  return {
    lines: fallbackLines,
    avgConfidence: Math.round(page.confidence || 0),
  };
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

    onProgress?.(35, 'Membersihkan latar & menajamkan teks...');
    const processed = preprocessCanvasForOcr(sourceCanvas);
    const { data } = await cachedWorker.recognize(
      processed,
      { rotateAuto: true },
      { blocks: true }
    );

    const { lines, avgConfidence } = extractCleanLines(data);
    const cleanText = lines.join('\n').trim();
    const numbers = extractNumericCandidates(cleanText);
    onProgress?.(100, 'Selesai');

    return {
      text: cleanText,
      lines,
      numbers,
      confidence: avgConfidence,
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
