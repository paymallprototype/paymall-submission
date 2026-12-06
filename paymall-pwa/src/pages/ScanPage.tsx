import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode';
import { MobileShell } from '../components/layout/MobileShell';
import { CachedImage } from '../components/templates/CachedImage';
import { usePayMall } from '../context/PayMallContext';
import { isUuid } from '../lib/checkoutApi';
import { Product } from '../types/grocery';
import { decodeBarcodeToNumber, findProductByBarcode } from '../utils/commerce';

const CAMERA_SCANNER_ID = 'paymall-camera-scanner';
const FILE_SCANNER_ID = 'paymall-file-scanner';

const BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.CODABAR,
];

const QR_FORMATS: Html5QrcodeSupportedFormats[] = [Html5QrcodeSupportedFormats.QR_CODE];

const ALL_SUPPORTED_FORMATS: Html5QrcodeSupportedFormats[] = [
  ...BARCODE_FORMATS,
  ...QR_FORMATS,
];

interface ScanOutcome {
  decodedCode: string;
  rawText: string;
  formatName?: string;
  product?: Product;
  addedToCart: boolean;
}

export const ScanPage: React.FC = () => {
  const {
    mode,
    database,
    selectedMartId,
    selectMart,
    navigate,
    goBack,
    addToCart,
    billSummary,
    isOnline,
    isUsingLiveCatalog,
    searchLiveStoreProducts,
    showToast,
  } = usePayMall();

  const [scanTab, setScanTab] = useState<'barcode' | 'qr'>('barcode');
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);

  const [decodingFile, setDecodingFile] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanOutcome, setScanOutcome] = useState<ScanOutcome | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScanRef = useRef<{ code: string; at: number } | null>(null);
  const processingRef = useRef(false);

  const currentMart =
    database.marts.find((m) => m.id === selectedMartId) ?? database.marts[0];

  const matchProductInCatalog = useCallback(
    async (rawCode: string): Promise<{ decodedCode: string; product?: Product }> => {
      const decodedCode = decodeBarcodeToNumber(rawCode);
      const currentMartProducts = currentMart
        ? database.products.filter((p) => p.martId === currentMart.id)
        : database.products;

      let matchedProduct = findProductByBarcode(currentMartProducts, decodedCode);

      if (
        !matchedProduct &&
        isUsingLiveCatalog &&
        isOnline &&
        currentMart &&
        isUuid(currentMart.id)
      ) {
        const liveResults = await searchLiveStoreProducts(currentMart.id, '', decodedCode);
        matchedProduct = liveResults?.[0];
      }

      return { decodedCode, product: matchedProduct };
    },
    [currentMart, database.products, isOnline, isUsingLiveCatalog, searchLiveStoreProducts]
  );

  const handleDecodedPayload = useCallback(
    async (
      rawText: string,
      formatName?: string,
      options?: { fromFile?: boolean }
    ): Promise<boolean> => {
      const trimmed = rawText.trim();
      if (!trimmed) return false;

      if (!options?.fromFile) {
        const now = Date.now();
        if (
          lastScanRef.current &&
          lastScanRef.current.code === trimmed &&
          now - lastScanRef.current.at < 2500
        ) {
          return false;
        }
        if (processingRef.current) return false;
        lastScanRef.current = { code: trimmed, at: now };
      }

      processingRef.current = true;
      setScanError(null);

      try {
        const isQrPayload =
          scanTab === 'qr' || formatName?.toUpperCase() === 'QR_CODE';

        if (isQrPayload) {
          const matchedMart = database.marts.find(
            (m) =>
              m.id.toLowerCase() === trimmed.toLowerCase() ||
              m.name.toLowerCase().includes(trimmed.toLowerCase()) ||
              trimmed.toLowerCase().includes(m.id.toLowerCase())
          );
          if (matchedMart) {
            setShowManualModal(false);
            setManualInput('');
            selectMart(matchedMart.id);
            return true;
          }
        }

        const { decodedCode, product } = await matchProductInCatalog(trimmed);
        if (product) {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(40);
          }
          const outcome = addToCart(product, undefined, { source: 'barcode' });
          setScanOutcome({
            decodedCode,
            rawText: trimmed,
            formatName,
            product,
            addedToCart: outcome === 'added',
          });
          if (outcome !== 'blocked') {
            setShowManualModal(false);
            setManualInput('');
          }
          return true;
        }

        setScanOutcome({
          decodedCode,
          rawText: trimmed,
          formatName,
          addedToCart: false,
        });
        showToast(
          `No matching product found in ${currentMart?.name ?? 'this store'}`
        );
        return false;
      } finally {
        processingRef.current = false;
      }
    },
    [
      addToCart,
      currentMart?.name,
      database.marts,
      matchProductInCatalog,
      scanTab,
      selectMart,
      showToast,
    ]
  );

  const handleDecodedRef = useRef(handleDecodedPayload);
  handleDecodedRef.current = handleDecodedPayload;

  // Start and clean up local html5-qrcode live camera scanner
  useEffect(() => {
    let cancelled = false;
    let started = false;

    const formatsToSupport = scanTab === 'barcode' ? BARCODE_FORMATS : QR_FORMATS;
    const scanner = new Html5Qrcode(CAMERA_SCANNER_ID, {
      formatsToSupport,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    scannerRef.current = scanner;
    setCameraPaused(false);
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      setCameraError('Camera not available in this browser. Upload a photo or enter manually.');
      return () => {
        scannerRef.current = null;
        try {
          scanner.clear();
        } catch {
          // ignore cleanup errors
        }
      };
    }

    const startPromise = scanner
      .start(
        { facingMode: 'environment' },
        {
          fps: 24,
          disableFlip: false,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            if (scanTab === 'barcode') {
              return {
                width: Math.max(220, Math.round(viewfinderWidth * 0.88)),
                height: Math.max(120, Math.round(viewfinderHeight * 0.68)),
              };
            }
            const size = Math.max(180, Math.round(Math.min(viewfinderWidth, viewfinderHeight) * 0.78));
            return { width: size, height: size };
          },
          videoConstraints: {
            facingMode: 'environment',
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        },
        (decodedText, decodedResult) => {
          if (cancelled) return;
          const formatName = decodedResult?.result?.format?.formatName;
          void handleDecodedRef.current(decodedText, formatName);
        },
        () => {
          // Expected per-frame "no code found" signal while scanning
        }
      )
      .then(async () => {
        started = true;
        if (cancelled) {
          return scanner
            .stop()
            .then(() => scanner.clear())
            .catch(() => undefined);
        }
        setCameraActive(true);
        setCameraError(null);
        try {
          const capabilities = scanner.getRunningTrackCameraCapabilities();
          setTorchSupported(capabilities.torchFeature().isSupported());
        } catch {
          setTorchSupported(false);
        }
        try {
          const videoEl = document.querySelector(
            `#${CAMERA_SCANNER_ID} video`
          ) as HTMLVideoElement | null;
          const track = (videoEl?.srcObject as MediaStream | null)?.getVideoTracks()?.[0];
          if (track && typeof track.applyConstraints === 'function') {
            await track.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            });
          }
        } catch {
          // Continuous autofocus constraint not supported on all cameras
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraActive(false);
          setTorchSupported(false);
          setCameraError(
            'Camera access unavailable. Upload a barcode image or enter the code manually.'
          );
        }
      });

    return () => {
      cancelled = true;
      setCameraActive(false);
      setCameraPaused(false);
      setTorchOn(false);
      setTorchSupported(false);
      scannerRef.current = null;

      void startPromise.finally(() => {
        if (started) {
          try {
            const state = scanner.getState();
            if (
              state === Html5QrcodeScannerState.SCANNING ||
              state === Html5QrcodeScannerState.PAUSED
            ) {
              void scanner
                .stop()
                .then(() => scanner.clear())
                .catch(() => undefined);
              return;
            }
          } catch {
            // ignore state check failures
          }
        }
        try {
          scanner.clear();
        } catch {
          // ignore cleanup errors
        }
      });
    };
  }, [scanTab, cameraRetryKey]);

  const handleToggleTorch = async () => {
    const next = !torchOn;
    setTorchOn(next);
    const scanner = scannerRef.current;
    if (scanner && cameraActive && torchSupported) {
      try {
        await scanner.getRunningTrackCameraCapabilities().torchFeature().apply(next);
      } catch {
        showToast('Flashlight control is unavailable on this camera');
      }
    }
  };

  const decodeCanvasSnapshot = useCallback(
    async (canvas: HTMLCanvasElement): Promise<{ text: string; format?: string } | null> => {
      // 1. Fast native BarcodeDetector pass if supported
      const Detector = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (
              source: HTMLCanvasElement
            ) => Promise<Array<{ rawValue?: string; format?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (Detector) {
        try {
          const formats =
            scanTab === 'barcode'
              ? ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'itf', 'codabar']
              : ['qr_code'];
          const detector = new Detector({ formats });
          const hits = await detector.detect(canvas);
          const hit = hits.find((h) => Boolean(h.rawValue?.trim()));
          if (hit?.rawValue) {
            return { text: hit.rawValue.trim(), format: hit.format };
          }
        } catch {
          // Fall through to html5-qrcode
        }
      }

      // 2. Local html5-qrcode file decoder pass
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) return null;

      const file = new File([blob], 'snapshot.png', { type: 'image/png' });
      const fileScanner = new Html5Qrcode(FILE_SCANNER_ID, {
        formatsToSupport: scanTab === 'barcode' ? BARCODE_FORMATS : QR_FORMATS,
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      try {
        const result = await fileScanner.scanFileV2(file, false);
        return {
          text: result.decodedText,
          format: result.result?.format?.formatName,
        };
      } catch {
        return null;
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // ignore cleanup errors
        }
      }
    },
    [scanTab]
  );

  const handleCenterScanButton = async () => {
    const scanner = scannerRef.current;
    if (!cameraActive || !scanner) {
      setCameraRetryKey((k) => k + 1);
      return;
    }

    if (cameraPaused) {
      try {
        scanner.resume();
        setCameraPaused(false);
      } catch {
        setCameraRetryKey((k) => k + 1);
      }
      return;
    }

    if (decodingFile) return;

    const videoEl = document.querySelector(
      `#${CAMERA_SCANNER_ID} video`
    ) as HTMLVideoElement | null;
    if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
      showToast('Camera frame is not ready yet. Please try again.');
      return;
    }

    setScanError(null);
    setDecodingFile(true);
    try {
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = videoEl.videoWidth;
      fullCanvas.height = videoEl.videoHeight;
      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) throw new Error('Canvas unavailable');
      fullCtx.drawImage(videoEl, 0, 0, fullCanvas.width, fullCanvas.height);

      let decoded = await decodeCanvasSnapshot(fullCanvas);

      // Retry with a high-contrast center crop if full-frame missed
      if (!decoded) {
        const cropW = Math.round(fullCanvas.width * 0.85);
        const cropH = Math.round(fullCanvas.height * (scanTab === 'barcode' ? 0.55 : 0.75));
        const cropX = Math.round((fullCanvas.width - cropW) / 2);
        const cropY = Math.round((fullCanvas.height - cropH) / 2);

        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        const cropCtx = cropCanvas.getContext('2d');
        if (cropCtx) {
          cropCtx.filter = 'contrast(1.35) grayscale(1)';
          cropCtx.drawImage(fullCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
          decoded = await decodeCanvasSnapshot(cropCanvas);
        }
      }

      if (decoded?.text) {
        await handleDecodedPayload(decoded.text, decoded.format, { fromFile: true });
      } else {
        setScanError(
          'Could not detect a barcode in that snapshot. Hold slightly closer, tap Flashlight if dim, or try again.'
        );
      }
    } catch {
      setScanError('Could not capture frame. Please try again or upload a photo.');
    } finally {
      setDecodingFile(false);
    }
  };

  const handleManualLookup = async (code: string) => {
    await handleDecodedPayload(code, undefined, { fromFile: true });
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setScanError(null);
    setDecodingFile(true);

    const fileScanner = new Html5Qrcode(FILE_SCANNER_ID, {
      formatsToSupport: ALL_SUPPORTED_FORMATS,
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });

    try {
      const result = await fileScanner.scanFileV2(file, false);
      const formatName = result.result?.format?.formatName;
      await handleDecodedPayload(result.decodedText, formatName, { fromFile: true });
    } catch {
      setScanOutcome(null);
      setScanError(
        'Could not decode a barcode or QR code from that image. Try a clearer photo or enter the barcode manually.'
      );
    } finally {
      try {
        fileScanner.clear();
      } catch {
        // ignore cleanup errors
      }
      setDecodingFile(false);
      e.target.value = '';
    }
  };

  const quickPickProducts = (
    currentMart
      ? database.products.filter((p) => p.martId === currentMart.id)
      : database.products
  ).slice(0, 3);

  const fallbackQuickProducts =
    quickPickProducts.length > 0 ? quickPickProducts : database.products.slice(0, 3);

  return (
    <MobileShell darkSurface>
      {/* Hidden mount point for local file barcode decoding */}
      <div id={FILE_SCANNER_ID} className="hidden" aria-hidden="true" />

      {/* Top Floating Header */}
      <header className="relative z-10 px-4 pt-4 pb-3 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={goBack}
            aria-label="Close scanner"
            className="w-10 h-10 rounded-full bg-light-surface-container-lowest/90 border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>

          <div className="text-center">
            <h1 className="font-headline text-headline-md text-light-on-secondary">
              {scanTab === 'barcode' ? 'Scan & Add' : 'Scan Store QR'}
            </h1>
            <p className="font-body text-body-sm text-light-on-secondary/80">
              {currentMart?.name ?? 'Fresh Mart'} •{' '}
              {mode === 'online' ? 'Online Mode' : 'In-store Mode'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('cart')}
            aria-label={`View Cart (${billSummary.unitCount} items)`}
            className="relative w-10 h-10 rounded-full bg-light-surface-container-lowest/90 border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              shopping_cart
            </span>
            {billSummary.unitCount > 0 ? (
              <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-discount-gold text-on-discount-gold font-label text-[11px] font-bold flex items-center justify-center">
                {billSummary.unitCount}
              </span>
            ) : null}
          </button>
        </div>

        {/* Barcode vs QR Mode Switch */}
        <div
          role="tablist"
          aria-label="Scanner mode"
          className="grid grid-cols-2 p-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant shadow-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scanTab === 'barcode'}
            onClick={() => {
              setScanOutcome(null);
              setScanError(null);
              setScanTab('barcode');
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-full transition-colors ${
              scanTab === 'barcode'
                ? 'bg-light-primary text-light-on-primary font-semibold'
                : 'text-light-on-surface hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              barcode_scanner
            </span>
            <span className="font-label text-label-lg">Barcode</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scanTab === 'qr'}
            onClick={() => {
              setScanOutcome(null);
              setScanError(null);
              setScanTab('qr');
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-full transition-colors ${
              scanTab === 'qr'
                ? 'bg-light-primary text-light-on-primary font-semibold'
                : 'text-light-on-surface hover:bg-light-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              qr_code_2
            </span>
            <span className="font-label text-label-lg">QR Code</span>
          </button>
        </div>
      </header>

      {/* Camera Viewfinder & Controls */}
      <main className="relative z-10 px-4 flex-1 flex flex-col items-center justify-between py-4 gap-4">
        <div className="flex-1 flex flex-col items-center justify-center w-full">
          <div
            className={`relative flex flex-col items-center justify-center overflow-hidden rounded-xl ${
              scanTab === 'barcode' ? 'w-72 h-44' : 'w-60 h-60'
            } ${torchOn ? 'bg-white/10' : 'bg-black/35'}`}
          >
            {/* Dedicated empty mount element managed by html5-qrcode */}
            <div
              id={CAMERA_SCANNER_ID}
              className={`absolute inset-0 w-full h-full [&_video]:w-full [&_video]:h-full [&_video]:object-cover ${
                cameraActive ? 'opacity-90' : 'opacity-0'
              }`}
            />

            {/* Viewfinder frame & laser overlay */}
            <span className="pointer-events-none absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-discount-gold rounded-tl-md z-10" />
            <span className="pointer-events-none absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-discount-gold rounded-tr-md z-10" />
            <span className="pointer-events-none absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-discount-gold rounded-bl-md z-10" />
            <span className="pointer-events-none absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-discount-gold rounded-br-md z-10" />

            <div className="pointer-events-none relative z-10 w-56 h-0.5 bg-light-primary shadow-sm" />
            {!cameraActive || cameraPaused ? (
              <span
                className="pointer-events-none relative z-10 material-symbols-outlined text-[54px] text-light-primary mt-3 opacity-85"
                aria-hidden="true"
              >
                {scanTab === 'barcode' ? 'barcode' : 'qr_code_2'}
              </span>
            ) : null}
          </div>

          <p className="mt-4 font-body text-body-sm text-light-on-secondary text-center opacity-90">
            {cameraError
              ? cameraError
              : cameraPaused
                ? 'Scanner paused — tap Resume to continue scanning'
                : scanTab === 'barcode'
                  ? 'Align product barcode inside the frame or upload a barcode image'
                  : 'Align store checkout QR code inside the square frame'}
          </p>

          <button
            type="button"
            onClick={() => setShowManualModal(true)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest/15 border border-light-outline-variant/40 text-light-on-secondary px-4 py-1.5 font-label text-label-md hover:bg-white/20"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              keyboard
            </span>
            <span>
              {scanTab === 'barcode' ? 'Enter barcode manually' : 'Enter store code'}
            </span>
          </button>
        </div>

        {/* Local Barcode Image Decoding State */}
        {decodingFile ? (
          <div className="w-full rounded-xl bg-light-surface-container-lowest text-light-secondary p-4 flex items-center gap-3 shadow-md">
            <span className="material-symbols-outlined animate-spin text-success">sync</span>
            <div>
              <div className="font-title text-title-md font-bold">Decoding Barcode Locally...</div>
              <div className="font-body text-body-sm text-light-on-surface-variant">
                Reading barcode digits and matching product catalog offline
              </div>
            </div>
          </div>
        ) : null}

        {scanError ? (
          <div
            role="alert"
            className="w-full rounded-xl bg-light-error-container text-light-on-error-container p-4 flex flex-col gap-2 shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="font-title text-title-md font-bold">Barcode Not Detected</span>
              <button
                type="button"
                onClick={() => setScanError(null)}
                aria-label="Dismiss error"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <p className="font-body text-body-sm">{scanError}</p>
          </div>
        ) : null}

        {scanOutcome ? (
          <section className="w-full rounded-xl bg-light-surface-container-lowest text-light-secondary p-4 flex flex-col gap-3 shadow-lg border border-light-outline-variant">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                {scanOutcome.product ? (
                  <CachedImage
                    src={scanOutcome.product.image}
                    alt={scanOutcome.product.name}
                    className="w-12 h-12 rounded-md object-cover border border-light-outline-variant shrink-0"
                  />
                ) : null}
                <div className="min-w-0">
                  <span className="rounded-full bg-light-primary text-light-on-primary px-2.5 py-0.5 font-label text-[10px] font-bold uppercase">
                    Local Scan{scanOutcome.formatName ? ` • ${scanOutcome.formatName}` : ''}
                  </span>
                  <h2 className="font-headline text-title-lg text-light-secondary mt-1 truncate">
                    {scanOutcome.product ? scanOutcome.product.name : 'Product Not Found'}
                  </h2>
                  {scanOutcome.product ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {scanOutcome.product.brand} • {scanOutcome.product.weight} • ₹
                      {scanOutcome.product.price}
                    </p>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScanOutcome(null)}
                aria-label="Close scan result"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {scanOutcome.product ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    addToCart(scanOutcome.product!, undefined, { source: 'barcode' })
                  }
                  className="flex-1 rounded-full bg-success text-on-success py-2.5 px-4 font-label text-label-md font-bold"
                >
                  {scanOutcome.addedToCart ? 'Add Another (+1)' : 'Add to Cart'}
                </button>
                <button
                  type="button"
                  onClick={() => navigate('cart')}
                  className="rounded-full bg-light-secondary text-light-on-secondary py-2.5 px-4 font-label text-label-md font-bold"
                >
                  View Cart
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  No catalog item matched in {currentMart?.name ?? 'this store'}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setManualInput('');
                    setShowManualModal(true);
                  }}
                  className="rounded-full bg-light-secondary text-light-on-secondary py-2 px-4 font-label text-label-sm font-bold shrink-0"
                >
                  Try Another
                </button>
              </div>
            )}
          </section>
        ) : null}

        {/* Scanner Controls */}
        <div className="w-full flex items-center justify-center gap-7 pt-2 pb-2">
          <button
            type="button"
            onClick={() => void handleToggleTorch()}
            className="flex flex-col items-center gap-1.5"
          >
            <span
              className={`w-12 h-12 rounded-full border flex items-center justify-center shadow-sm ${
                torchOn
                  ? 'bg-discount-gold text-on-discount-gold border-discount-gold'
                  : 'bg-light-surface-container-lowest text-light-secondary border-light-outline-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                {torchOn ? 'flashlight_off' : 'flashlight_on'}
              </span>
            </span>
            <span className="font-label text-label-sm text-light-on-secondary">Flashlight</span>
          </button>

          <button
            type="button"
            disabled={decodingFile}
            onClick={() => void handleCenterScanButton()}
            aria-label={
              !cameraActive
                ? 'Retry Camera'
                : cameraPaused
                  ? 'Resume Live Scanner'
                  : decodingFile
                    ? 'Decoding snapshot'
                    : 'Capture and Scan Barcode'
            }
            className="flex flex-col items-center gap-1.5 disabled:opacity-70"
          >
            <span className="w-20 h-20 rounded-full bg-light-primary text-light-on-primary border-4 border-discount-gold shadow-lg flex items-center justify-center hover:bg-light-primary-container active:scale-95 transition-transform">
              <span className="material-symbols-outlined text-[38px]" aria-hidden="true">
                {!cameraActive
                  ? 'videocam'
                  : cameraPaused
                    ? 'play_arrow'
                    : decodingFile
                      ? 'hourglass_top'
                      : scanTab === 'barcode'
                        ? 'barcode_scanner'
                        : 'qr_code_scanner'}
              </span>
            </span>
            <span className="font-label text-label-md text-light-on-secondary font-bold">
              {!cameraActive
                ? 'Retry Camera'
                : cameraPaused
                  ? 'Resume'
                  : decodingFile
                    ? 'Decoding...'
                    : 'Tap to Scan'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center gap-1.5"
          >
            <span className="w-12 h-12 rounded-full bg-light-surface-container-lowest border border-light-outline-variant flex items-center justify-center text-light-secondary shadow-sm hover:bg-light-surface-container-low">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                photo_library
              </span>
            </span>
            <span className="font-label text-label-sm text-light-on-secondary">
              Scan Image
            </span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleGalleryUpload(e)}
            className="hidden"
            aria-label="Upload barcode or QR image to decode locally"
          />
        </div>
      </main>

      {/* Manual Barcode / Store Code Modal */}
      {showManualModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="scan-manual-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 text-light-secondary"
        >
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest p-5 shadow-xl border border-light-outline-variant flex flex-col gap-3">
            <h3 id="scan-manual-title" className="font-headline text-title-lg">
              {scanTab === 'barcode' ? 'Enter Product Barcode' : 'Enter Store QR Code'}
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleManualLookup(manualInput);
              }}
              className="flex flex-col gap-3"
            >
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={
                  scanTab === 'barcode' ? 'Enter product barcode' : 'e.g. Fresh Mart'
                }
                aria-label={scanTab === 'barcode' ? 'Barcode input' : 'Store code input'}
                className="w-full rounded-md border border-light-outline-variant px-3 py-2.5 font-mono text-body-md text-light-secondary"
                required
              />

              <div className="flex flex-wrap gap-1.5">
                {scanTab === 'barcode'
                  ? fallbackQuickProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void handleManualLookup(p.barcode)}
                        className="rounded-full bg-light-primary text-light-on-primary px-2.5 py-1 font-label text-[11px]"
                      >
                        {p.name}
                      </button>
                    ))
                  : database.marts
                      .filter((m) => m.mode === 'instore')
                      .slice(0, 3)
                      .map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void handleManualLookup(m.id)}
                          className="rounded-full bg-light-primary text-light-on-primary px-2.5 py-1 font-label text-[11px]"
                        >
                          {m.name}
                        </button>
                      ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="rounded-full px-4 py-2 font-label text-label-md text-light-on-surface-variant"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-light-secondary text-light-on-secondary px-5 py-2 font-label text-label-md"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </MobileShell>
  );
};
