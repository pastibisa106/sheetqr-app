import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  Flashlight,
  ImagePlus,
  QrCode,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { QrisInputMode, QrisParsedData } from '../types/spreadsheet';
import {
  generateSampleQrisPayload,
  parseQrisPayload,
  playScanBeep,
} from '../utils/qrisParser';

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

  // Simulator state
  const [simMerchant, setSimMerchant] = useState('KOPI KENANGAN JAYA');
  const [simCity, setSimCity] = useState('JAKARTA');
  const [simNominal, setSimNominal] = useState('65000');
  const simCanvasRef = useRef<HTMLCanvasElement>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastRawRef = useRef<{ raw: string; time: number }>({ raw: '', time: 0 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setTorchOn(false);
    setHasTorch(false);
  }, []);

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

      // Real-time auto input if not waiting for static amount entry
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
            'Kamera tidak tersedia di browser/izin ditolak. Gunakan tab Galeri atau Simulator QRIS.'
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
          if (video && video.readyState >= 2 && video.videoWidth > 0) {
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
          rafTimer = window.setTimeout(scanFrame, 140);
        };

        rafTimer = window.setTimeout(scanFrame, 200);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal mengakses kamera';
        setCameraError(
          `Akses kamera diblokir atau perangkat tidak memiliki kamera (${msg}). Silakan pakai Galeri atau Simulator QRIS.`
        );
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (rafTimer !== null) window.clearTimeout(rafTimer);
      stopCamera();
    };
  }, [facingMode, handleDecodedRaw, isOpen, stopCamera, tab]);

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

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imgData.data, canvas.width, canvas.height);
        if (qr?.data) {
          handleDecodedRaw(qr.data);
        } else {
          setCameraError('Tidak ditemukan kode QR / QRIS yang jelas pada gambar tersebut.');
        }
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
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

  if (!isOpen) return null;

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
                Scan QRIS Real-Time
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
              <span>Galeri</span>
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
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Auto Input Target Config */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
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
                className={`py-2 px-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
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
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="rounded accent-emerald-600 w-4 h-4"
              />
              <span>Auto-turun baris setelah scan</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => setContinuousMode(e.target.checked)}
                className="rounded accent-emerald-600 w-4 h-4"
              />
              <span>Scan kontinyu</span>
            </label>
          </div>

          {scanSuccessFlash && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="truncate">{scanSuccessFlash}</span>
            </div>
          )}

          {/* Tab 1: Camera Viewfinder */}
          {tab === 'camera' && (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] flex items-center justify-center border border-slate-200">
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
                    <div className="w-52 h-52 sm:w-60 sm:h-60 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)] relative">
                      <span className="absolute -bottom-7 left-0 right-0 text-center text-[11px] font-medium text-white/90">
                        Arahkan ke kode QRIS
                      </span>
                    </div>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 bg-slate-900/95 p-5 flex flex-col items-center justify-center text-center">
                    <Camera className="w-8 h-8 text-slate-400 mb-2" />
                    <p className="text-xs text-slate-200 leading-relaxed max-w-xs">
                      {cameraError}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setTab('image')}
                        className="px-3 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-semibold"
                      >
                        Pilih Gambar
                      </button>
                      <button
                        type="button"
                        onClick={() => setTab('simulator')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Uji QRIS
                      </button>
                    </div>
                  </div>
                )}

                {/* Camera controls */}
                {!cameraError && (
                  <div className="absolute top-3 right-3 flex items-center gap-2">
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
            </div>
          )}

          {/* Tab 2: Upload Image Offline */}
          {tab === 'image' && (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-3">
              <ImagePlus className="w-9 h-9 text-emerald-600 mx-auto" />
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  Scan QRIS dari Galeri / Screenshot
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Diproses 100% offline di perangkat tanpa unggah ke server.
                </p>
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
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors"
              >
                Pilih Gambar QRIS
              </button>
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
