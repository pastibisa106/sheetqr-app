import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  FileText,
  Flashlight,
  ImagePlus,
  ListOrdered,
  Loader2,
  QrCode,
  RefreshCw,
  ScanText,
  Send,
  X,
} from 'lucide-react';
import { QrisInputMode, QrisParsedData } from '../types/spreadsheet';
import {
  extractNumericCandidates,
  extractTextFromCanvas,
} from '../utils/ocrEngine';
import {
  generateSampleQrisPayload,
  parseQrisPayload,
  playScanBeep,
} from '../utils/qrisParser';

export interface OcrInsertPayload {
  mode: 'single' | 'lines' | 'number';
  text?: string;
  lines?: string[];
  numberValue?: number;
  autoAdvance?: boolean;
}

interface QrisScannerModalProps {
  isOpen: boolean;
  activeCellRef: string;
  onClose: () => void;
  onApplyScan: (
    parsed: QrisParsedData,
    mode: QrisInputMode,
    manualAmountOverride?: number,
    autoAdvance?: boolean
  ) => void;
  onApplyOcr: (payload: OcrInsertPayload) => void;
}

type ScannerTab = 'camera' | 'image' | 'simulator';

declare class BarcodeDetector {
  constructor(options?: { formats: string[] });
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
}

export const QrisScannerModal: React.FC<QrisScannerModalProps> = ({
  isOpen,
  activeCellRef,
  onClose,
  onApplyScan,
  onApplyOcr,
}) => {
  const [tab, setTab] = useState<ScannerTab>('camera');
  const [inputMode, setInputMode] = useState<QrisInputMode>('amount');
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [continuousMode, setContinuousMode] = useState(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);

  const [lastScanned, setLastScanned] = useState<QrisParsedData | null>(null);
  const [staticNominalDraft, setStaticNominalDraft] = useState<string>('');
  const [scanSuccessFlash, setScanSuccessFlash] = useState<string | null>(null);

  // OCR Text Extraction state
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);
  const [ocrNumbers, setOcrNumbers] = useState<number[]>([]);
  const [galleryMode, setGalleryMode] = useState<'auto' | 'ocr'>('auto');
  const [autoInsertOcr, setAutoInsertOcr] = useState(true);
  const [ocrAutoInsertedCell, setOcrAutoInsertedCell] = useState<string | null>(null);

  // Simulator state
  const [simMerchant, setSimMerchant] = useState('KOPI KENANGAN JAYA');
  const [simCity, setSimCity] = useState('JAKARTA');
  const [simNominal, setSimNominal] = useState('65000');
  const simCanvasRef = useRef<HTMLCanvasElement>(null);

  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastRawRef = useRef<{ raw: string; time: number }>({ raw: '', time: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ocrPhotoInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
    setHasTorch(false);
  }, []);

  const clearOcrState = () => {
    setOcrText('');
    setOcrNumbers([]);
    setOcrConfidence(null);
    setOcrError(null);
    setOcrAutoInsertedCell(null);
    if (ocrPreviewUrl) {
      URL.revokeObjectURL(ocrPreviewUrl);
      setOcrPreviewUrl(null);
    }
  };

  const handleDecodedRaw = useCallback(
    (rawString: string) => {
      const now = Date.now();
      if (
        lastRawRef.current.raw === rawString &&
        now - lastRawRef.current.time < 2200
      ) {
        return;
      }
      lastRawRef.current = { raw: rawString, time: now };

      const parsed = parseQrisPayload(rawString);
      playScanBeep();
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(80);
      }

      setLastScanned(parsed);
      setStaticNominalDraft(parsed.amount !== null ? String(parsed.amount) : '');

      const needsStaticAmount =
        (inputMode === 'amount' || inputMode === 'multi_row') &&
        parsed.isValidQris &&
        parsed.amount === null;

      if (!needsStaticAmount) {
        onApplyScan(parsed, inputMode, undefined, autoAdvance);
        const summary =
          inputMode === 'amount' && parsed.amount !== null
            ? `Rp ${parsed.amount.toLocaleString('id-ID')}`
            : inputMode === 'merchant'
            ? parsed.merchantName
            : inputMode === 'multi_row'
            ? `${parsed.merchantName} · Rp ${(parsed.amount ?? 0).toLocaleString('id-ID')}`
            : parsed.raw.slice(0, 24);

        setScanSuccessFlash(`Masuk ke ${activeCellRef}: ${summary}`);
        if (!continuousMode) {
          setTimeout(() => {
            stopCamera();
            onClose();
          }, 450);
        }
      }
    },
    [activeCellRef, autoAdvance, continuousMode, inputMode, onApplyScan, onClose, stopCamera]
  );

  const runOcrOnCanvas = useCallback(async (canvas: HTMLCanvasElement) => {
    setCameraError(null);
    setOcrError(null);
    setOcrAutoInsertedCell(null);
    setIsExtractingText(true);
    setOcrProgress(5);
    setOcrStatus('Menyiapkan foto...');
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    canvas.toBlob((blob) => {
      if (blob) {
        setOcrPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      }
    }, 'image/jpeg', 0.85);

    try {
      const result = await extractTextFromCanvas(canvas, 'ind+eng', (pct, status) => {
        setOcrProgress(pct);
        setOcrStatus(status);
      });
      playScanBeep();
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(60);
      }

      if (!result.text) {
        setOcrError('Tidak ada teks yang terbaca jelas pada foto. Coba dekatkan kamera atau tambah pencahayaan.');
      } else {
        setOcrText(result.text);
        setOcrNumbers(result.numbers);
        setOcrConfidence(result.confidence);

        if (autoInsertOcr) {
          const singleLineText = result.lines.join(' ');
          // If user chose Nominal (Rp) mode and a currency number was found, prefer the largest detected amount when purely numeric or single line number
          onApplyOcr({
            mode: 'single',
            text: singleLineText,
            lines: result.lines,
            autoAdvance: false,
          });
          setOcrAutoInsertedCell(activeCellRef);
          setScanSuccessFlash(`Teks masuk ke ${activeCellRef}: ${singleLineText.slice(0, 32)}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekstrak teks';
      setOcrError(`Gagal memproses OCR offline: ${msg}`);
    } finally {
      setIsExtractingText(false);
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeCellRef, autoInsertOcr, onApplyOcr]);

  // Capture current live camera frame (focused on center reticle) & extract text via offline OCR
  const handleCapturePhotoForOcr = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      ocrPhotoInputRef.current?.click();
      return;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const cw = video.clientWidth || vw;
    const ch = video.clientHeight || vh;

    // Account for object-cover cropping on the <video> element
    const videoAspect = vw / vh;
    const boxAspect = cw / ch;
    let visibleW = vw;
    let visibleH = vh;
    if (videoAspect > boxAspect) {
      visibleW = vh * boxAspect;
    } else {
      visibleH = vw / boxAspect;
    }

    // Focus crop inside the central ~82% x ~78% of the visible viewfinder (reticle zone)
    const cropW = Math.max(160, Math.round(visibleW * 0.82));
    const cropH = Math.max(120, Math.round(visibleH * 0.78));
    const sx = Math.max(0, Math.round((vw - cropW) / 2));
    const sy = Math.max(0, Math.round((vh - cropH) / 2));

    const canvas = document.createElement('canvas');
    const maxW = 1440;
    const scale = Math.min(1.5, maxW / cropW);
    canvas.width = Math.round(cropW * scale);
    canvas.height = Math.round(cropH * scale);

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, canvas.width, canvas.height);

    // Check if there is also a QR code in the snapped frame
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(imgData.data, canvas.width, canvas.height);
    if (qr?.data) {
      setLastScanned(parseQrisPayload(qr.data));
    }

    await runOcrOnCanvas(canvas);
  };

  // Camera initialization & real-time QR frame loop
  useEffect(() => {
    if (!isOpen || tab !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;
    let rafTimer: number | null = null;

    const startCamera = async () => {
      setCameraError(null);
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setCameraError(
            'Kamera live tidak tersedia. Gunakan tombol "Foto Teks (Kamera HP)" atau tab Galeri.'
          );
          return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean };
        if (caps && 'torch' in caps && caps.torch) {
          setHasTorch(true);
        }

        const nativeDetector =
          'BarcodeDetector' in window
            ? new BarcodeDetector({ formats: ['qr_code'] })
            : null;

        const scanFrame = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0 && !isExtractingText) {
            try {
              if (nativeDetector) {
                const codes = await nativeDetector.detect(video);
                if (codes.length > 0 && codes[0].rawValue) {
                  handleDecodedRaw(codes[0].rawValue);
                }
              } else {
                const canvas = scanCanvasRef.current;
                if (canvas) {
                  const targetW = Math.min(640, video.videoWidth);
                  const scale = targetW / video.videoWidth;
                  const targetH = Math.round(video.videoHeight * scale);
                  canvas.width = targetW;
                  canvas.height = targetH;
                  const ctx = canvas.getContext('2d', { willReadFrequently: true });
                  if (ctx) {
                    ctx.drawImage(video, 0, 0, targetW, targetH);
                    const imgData = ctx.getImageData(0, 0, targetW, targetH);
                    const qr = jsQR(imgData.data, targetW, targetH, {
                      inversionAttempts: 'dontInvert',
                    });
                    if (qr?.data) {
                      handleDecodedRaw(qr.data);
                    }
                  }
                }
              }
            } catch {
              // Ignore single-frame decode errors
            }
          }
          rafTimer = window.setTimeout(scanFrame, 160);
        };

        rafTimer = window.setTimeout(scanFrame, 220);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengakses kamera';
        setCameraError(
          `Akses kamera live diblokir atau tidak tersedia (${msg}). Gunakan tombol Foto Teks / Galeri di bawah.`
        );
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (rafTimer !== null) window.clearTimeout(rafTimer);
      stopCamera();
    };
  }, [facingMode, handleDecodedRaw, isExtractingText, isOpen, stopCamera, tab]);

  // Render QR canvas in simulator tab
  useEffect(() => {
    if (!isOpen || tab !== 'simulator' || !simCanvasRef.current) return;
    const payload = generateSampleQrisPayload({
      merchantName: simMerchant,
      merchantCity: simCity,
      amount: simNominal ? Number(simNominal) : null,
      referenceId: `INV${Math.floor(1000 + Math.random() * 9000)}`,
    });
    QRCode.toCanvas(simCanvasRef.current, payload, {
      width: 196,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    }).catch(() => {});
  }, [isOpen, simCity, simMerchant, simNominal, tab]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore if unsupported
    }
  };

  const processUploadedFile = async (file: File, forceOcr = false) => {
    setCameraError(null);
    setOcrError(null);

    const drawSourceToCanvas = async (): Promise<HTMLCanvasElement | null> => {
      const canvas = document.createElement('canvas');
      const maxDim = 1440;

      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file);
          const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          }
          bitmap.close();
          return canvas;
        } catch {
          // Fallback to Image element
        }
      }

      return await new Promise<HTMLCanvasElement | null>((resolve) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          }
          URL.revokeObjectURL(url);
          resolve(canvas);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(null);
        };
        img.src = url;
      });
    };

    const canvas = await drawSourceToCanvas();
    if (!canvas) {
      setOcrError('Gagal membaca file gambar.');
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr =
      !forceOcr && galleryMode === 'auto'
        ? jsQR(imgData.data, canvas.width, canvas.height)
        : null;

    if (qr?.data) {
      handleDecodedRaw(qr.data);
    } else {
      await runOcrOnCanvas(canvas);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processUploadedFile(file, galleryMode === 'ocr');
    e.target.value = '';
  };

  const handleNativeCameraPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processUploadedFile(file, true);
    e.target.value = '';
  };

  const handleApplyManualStaticAmount = () => {
    if (!lastScanned) return;
    const num = Number(staticNominalDraft.replace(/[^\d.-]/g, '')) || 0;
    onApplyScan(lastScanned, inputMode, num, autoAdvance);
    setScanSuccessFlash(
      `Masuk ke ${activeCellRef}: Rp ${num.toLocaleString('id-ID')}`
    );
    setLastScanned(null);
    if (!continuousMode) {
      stopCamera();
      onClose();
    }
  };

  const handleInsertOcr = (mode: 'single' | 'lines' | 'number', numberValue?: number) => {
    const trimmed = ocrText.trim();
    if (!trimmed && mode !== 'number') return;
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    onApplyOcr({
      mode,
      text: lines.join(' '),
      lines,
      numberValue,
      autoAdvance,
    });

    const summary =
      mode === 'number' && numberValue !== undefined
        ? `Rp ${numberValue.toLocaleString('id-ID')}`
        : mode === 'lines'
        ? `${lines.length} baris teks`
        : lines.join(' ').slice(0, 28);

    setScanSuccessFlash(`Teks masuk ke ${activeCellRef}: ${summary}`);
    clearOcrState();
    if (!continuousMode) {
      stopCamera();
      onClose();
    }
  };

  const handleOcrTextChange = (val: string) => {
    setOcrText(val);
    setOcrNumbers(extractNumericCandidates(val));
  };

  if (!isOpen) return null;

  const ocrLines = ocrText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h2
                className="text-sm font-bold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Scan QRIS &amp; Ekstrak Teks
              </h2>
              <p className="text-xs text-slate-500">
                Target sel aktif:{' '}
                <span
                  className="font-semibold text-emerald-700"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {activeCellRef}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              clearOcrState();
              onClose();
            }}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Segmented Tabs */}
        <div className="px-4 pt-3 pb-2 bg-slate-50 border-b border-slate-200">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setTab('camera');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'camera'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Kamera</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setTab('image');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'image'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Galeri / Foto</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setTab('simulator');
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'simulator'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Uji QRIS</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div ref={scrollBodyRef} className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Hidden native camera input for Android fallback / direct photo capture */}
          <input
            ref={ocrPhotoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleNativeCameraPhoto}
            className="hidden"
          />

          {/* Auto Input Target Config (for QRIS) */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {(
              [
                { id: 'amount', label: 'Nominal (Rp)' },
                { id: 'merchant', label: 'Nama Merchant' },
                { id: 'multi_row', label: 'Multi-Kolom' },
                { id: 'raw', label: 'Raw QRIS' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setInputMode(m.id)}
                className={`py-1.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inputMode === m.id
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoInsertOcr}
                onChange={(e) => setAutoInsertOcr(e.target.checked)}
                className="rounded accent-emerald-600 w-4 h-4"
              />
              <span>Auto-input foto teks</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="rounded accent-emerald-600 w-4 h-4"
              />
              <span>Auto-turun baris</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => setContinuousMode(e.target.checked)}
                className="rounded accent-emerald-600 w-4 h-4"
              />
              <span>Kontinyu</span>
            </label>
          </div>

          {scanSuccessFlash && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">{scanSuccessFlash}</span>
            </div>
          )}

          {ocrError && (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
              <span>{ocrError}</span>
              <button
                type="button"
                onClick={() => setOcrError(null)}
                className="text-rose-500 hover:text-rose-700 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* OCR Extraction Progress */}
          {isExtractingText && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-900">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  <span>{ocrStatus || 'Mengekstrak teks...'}</span>
                </span>
                <span className="tabular-nums">{ocrProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-emerald-200/70 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-150"
                  style={{ width: `${ocrProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* OCR Extracted Text Review & Insert Panel */}
          {ocrText && !isExtractingText && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ScanText className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 truncate">
                    {ocrAutoInsertedCell
                      ? `Tersimpan ke Sel ${ocrAutoInsertedCell}`
                      : 'Hasil Ekstrak Teks (OCR Offline)'}
                  </span>
                  {ocrConfidence !== null && (
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      · {ocrConfidence}%
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={clearOcrState}
                  className="text-xs text-slate-500 hover:text-rose-600 px-1.5 py-0.5 shrink-0"
                >
                  Tutup Info
                </button>
              </div>

              <div className="flex gap-2.5 items-start">
                {ocrPreviewUrl && (
                  <img
                    src={ocrPreviewUrl}
                    alt="Pratinjau foto teks"
                    className="w-18 h-22 object-cover rounded-lg border border-slate-200 shrink-0 bg-slate-100"
                  />
                )}
                <textarea
                  rows={4}
                  value={ocrText}
                  onChange={(e) => handleOcrTextChange(e.target.value)}
                  placeholder="Teks hasil ekstraksi dapat diedit sebelum dimasukkan ke sel..."
                  className="flex-1 w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-600 outline-none p-2.5 text-xs text-slate-900 leading-relaxed"
                />
              </div>

              {/* Detected Numeric Candidates */}
              {ocrNumbers.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-slate-600">
                    Angka terdeteksi (ketuk untuk ganti sel {activeCellRef} jadi angka):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ocrNumbers.slice(0, 6).map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => handleInsertOcr('number', num)}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold tabular-nums transition-colors"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {num.toLocaleString('id-ID')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Insert Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleInsertOcr('single')}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {ocrAutoInsertedCell
                      ? `Perbarui Sel ${activeCellRef}`
                      : `Masukkan ke Sel ${activeCellRef}`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={ocrLines.length <= 1}
                  onClick={() => handleInsertOcr('lines')}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  <span>Isi {ocrLines.length} Baris ke Bawah</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab 1: Camera Viewfinder */}
          {tab === 'camera' && (
            <div className="space-y-2.5">
              <div className="relative rounded-2xl overflow-hidden bg-slate-900 h-52 sm:h-64 flex items-center justify-center border border-slate-200">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={scanCanvasRef} className="hidden" />

                {/* Viewfinder reticle */}
                {!cameraError && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-52 h-36 sm:w-64 sm:h-44 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]" />
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 bg-slate-900/95 p-4 flex flex-col items-center justify-center text-center">
                    <Camera className="w-7 h-7 text-slate-400 mb-1.5" />
                    <p className="text-xs text-slate-200 leading-relaxed max-w-xs">
                      {cameraError}
                    </p>
                    <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => ocrPhotoInputRef.current?.click()}
                        className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Foto Teks (Kamera HP)
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('image')}
                        className="px-3 py-2 rounded-lg bg-white text-slate-900 text-xs font-semibold"
                      >
                        Pilih Gambar
                      </button>
                    </div>
                  </div>
                )}

                {/* Camera controls */}
                {!cameraError && (
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-2">
                    {hasTorch && (
                      <button
                        type="button"
                        onClick={toggleTorch}
                        className={`w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md transition-colors ${
                          torchOn
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-900/60 text-white'
                        }`}
                        title="Lampu Kilat / Senter"
                      >
                        <Flashlight className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) =>
                          m === 'environment' ? 'user' : 'environment'
                        )
                      }
                      className="w-9 h-9 rounded-full bg-slate-900/60 text-white flex items-center justify-center backdrop-blur-md"
                      title="Ganti Kamera"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {/* Photo Text OCR Trigger Bar - immediately visible above the fold */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isExtractingText}
                  onClick={handleCapturePhotoForOcr}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors min-h-[44px]"
                >
                  <ScanText className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">Foto &amp; Ekstrak Teks</span>
                </button>
                <button
                  type="button"
                  disabled={isExtractingText}
                  onClick={() => ocrPhotoInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition-colors min-h-[44px]"
                >
                  <Camera className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">Kamera HP (HD)</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab 2: Upload Image Offline (QRIS + OCR Text) */}
          {tab === 'image' && (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center space-y-3">
              <ImagePlus className="w-9 h-9 text-emerald-600 mx-auto" />
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  Scan QRIS atau Ekstrak Teks dari Foto
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Jika gambar berisi QRIS akan langsung terbaca; jika foto berisi teks
                  (struk, nota, daftar angka) akan otomatis diekstrak 100% offline.
                </p>
              </div>

              <div className="inline-flex p-1 bg-slate-200/80 rounded-xl">
                <button
                  type="button"
                  onClick={() => setGalleryMode('auto')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    galleryMode === 'auto'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Otomatis (QRIS / Teks)
                </button>
                <button
                  type="button"
                  onClick={() => setGalleryMode('ocr')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    galleryMode === 'ocr'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Khusus Ekstrak Teks
                </button>
              </div>

              {cameraError && (
                <p className="text-xs text-rose-600 font-medium">{cameraError}</p>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
              <div>
                <button
                  type="button"
                  disabled={isExtractingText}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  Pilih Foto / Screenshot
                </button>
              </div>
            </div>
          )}

          {/* Tab 3: Built-in Offline QRIS Simulator */}
          {tab === 'simulator' && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Merchant
                  </label>
                  <input
                    type="text"
                    value={simMerchant}
                    onChange={(e) => setSimMerchant(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Kota
                  </label>
                  <input
                    type="text"
                    value={simCity}
                    onChange={(e) => setSimCity(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    value={simNominal}
                    onChange={(e) => setSimNominal(e.target.value)}
                    placeholder="0 = Statis"
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 tabular-nums"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                <div className="bg-white p-2 rounded-xl border border-slate-200 shrink-0">
                  <canvas ref={simCanvasRef} />
                </div>
                <div className="flex-1 space-y-2 text-center sm:text-left">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    QRIS EMVCo standar Indonesia lengkap dengan validasi CRC-16.
                    Anda dapat memindai layar ini dari perangkat lain atau langsung
                    memasukkan datanya ke sel aktif.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const payload = generateSampleQrisPayload({
                        merchantName: simMerchant,
                        merchantCity: simCity,
                        amount: simNominal ? Number(simNominal) : null,
                        referenceId: `INV${Math.floor(1000 + Math.random() * 9000)}`,
                      });
                      handleDecodedRaw(payload);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Input ke Sel {activeCellRef} Sekarang</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Static QRIS Prompt (when Tag 54 is empty) */}
          {lastScanned &&
            lastScanned.isValidQris &&
            lastScanned.amount === null &&
            (inputMode === 'amount' || inputMode === 'multi_row') && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {lastScanned.merchantName}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      QRIS Statis (tanpa nominal). Masukkan nominal transaksi:
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    autoFocus
                    value={staticNominalDraft}
                    onChange={(e) => setStaticNominalDraft(e.target.value)}
                    placeholder="Contoh: 50000"
                    className="flex-1 h-10 px-3 rounded-lg border border-amber-300 bg-white text-sm font-semibold text-slate-900 tabular-nums"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  />
                  <button
                    type="button"
                    onClick={handleApplyManualStaticAmount}
                    className="px-4 h-10 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 whitespace-nowrap"
                  >
                    Simpan ke {activeCellRef}
                  </button>
                </div>
              </div>
            )}

          {/* Decoded QRIS Metadata Preview */}
          {lastScanned && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  {lastScanned.isValidQris ? lastScanned.merchantName : 'QR Terbaca'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {lastScanned.isValidQris
                    ? lastScanned.crcValid
                      ? 'QRIS Valid · CRC OK'
                      : 'QRIS Terbaca'
                    : 'QR Umum'}
                </span>
              </div>
              {lastScanned.isValidQris && (
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                  <span>Kota: {lastScanned.merchantCity}</span>
                  <span>·</span>
                  <span>
                    Tipe:{' '}
                    {lastScanned.pointOfInitiation === 'dynamic' ? 'Dinamis' : 'Statis'}
                  </span>
                  {lastScanned.nmid && (
                    <>
                      <span>·</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>
                        NMID: {lastScanned.nmid}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
