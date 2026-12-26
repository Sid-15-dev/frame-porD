import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Download,
  Eraser,
  Paintbrush,
  RotateCcw,
  Scissors,
  Sparkles,
  Undo2,
  Upload,
  Wand2,
  AlertCircle,
  Globe,
} from 'lucide-react';
import type { AiBackgroundAnalysis, BackdropStyle, DropRecord } from '../types';
import {
  applyBrushStroke,
  applyMagicWand,
  createWorkingBuffer,
  renderCutoutToCanvas,
  type WorkingImageBuffer,
} from '../lib/cutoutEngine';
import {
  copyImageToClipboard,
  dataUrlToBase64,
  fileToDataUrl,
  loadImageElement,
  sanitizeSlugFilename,
  triggerDownload,
  urlToDataUrl,
} from '../lib/imageUtils';
import { createImageDrop } from '../lib/dropsService';

type StudioTool = 'wand' | 'erase' | 'restore';
type ViewMode = 'result' | 'split' | 'original';

interface CutoutStudioProps {
  initialImageUrl: string;
  initialTitle: string;
  galleryPhotos: DropRecord[];
  user: User | null;
  onSignIn: () => Promise<void>;
  onPublished: (drop: DropRecord) => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

const BACKDROP_STYLES: Array<{ id: BackdropStyle; label: string; className: string; swatch: string }> = [
  { id: 'checker', label: 'Checkerboard', className: 'checkerboard-bg-lg', swatch: 'checkerboard-bg' },
  { id: 'white', label: 'White', className: 'bg-white', swatch: 'bg-white border border-[#d6d6d0]' },
  { id: 'ink', label: 'Ink', className: 'bg-[#141413]', swatch: 'bg-[#141413]' },
  { id: 'cobalt', label: 'Cobalt', className: 'bg-[#1d4ed8]', swatch: 'bg-[#1d4ed8]' },
  { id: 'sand', label: 'Sand', className: 'bg-[#e7e2d5]', swatch: 'bg-[#e7e2d5]' },
];

export function CutoutStudio({
  initialImageUrl,
  initialTitle,
  galleryPhotos,
  user,
  onSignIn,
  onPublished,
  onNotify,
}: CutoutStudioProps) {
  const [sourceUrl, setSourceUrl] = useState(initialImageUrl);
  const [title, setTitle] = useState(initialTitle || 'Studio cutout');
  const [loadedSize, setLoadedSize] = useState<{ w: number; h: number } | null>(null);

  const [tolerance, setTolerance] = useState(24);
  const [feather, setFeather] = useState(2);
  const [despill, setDespill] = useState(40);
  const [brushSize, setBrushSize] = useState(26);
  const [useGlobalColorKey, setUseGlobalColorKey] = useState(false);

  const [autoEnabled, setAutoEnabled] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AiBackgroundAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [tool, setTool] = useState<StudioTool>('wand');
  const [viewMode, setViewMode] = useState<ViewMode>('result');
  const [splitPos, setSplitPos] = useState(50);
  const [backdrop, setBackdrop] = useState<BackdropStyle>('checker');

  const [copiedPng, setCopiedPng] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [historyDepth, setHistoryDepth] = useState(0);
  const [hoverCursor, setHoverCursor] = useState<{ x: number; y: number } | null>(null);

  const bufferRef = useRef<WorkingImageBuffer | null>(null);
  const undoStackRef = useRef<Array<{ manual: Int8Array; wand: Uint8Array }>>([]);
  const resultCanvasRef = useRef<HTMLCanvasElement>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (initialImageUrl) {
      setSourceUrl(initialImageUrl);
      setTitle(initialTitle || 'Studio cutout');
    }
  }, [initialImageUrl, initialTitle]);

  const redraw = useCallback(
    (
      overrideAuto?: boolean,
      overrideAnalysis?: AiBackgroundAnalysis | null,
      overrideTol?: number,
      overrideFeather?: number,
      overrideDespill?: number,
      overrideGlobal?: boolean,
    ) => {
      const buf = bufferRef.current;
      const canvas = resultCanvasRef.current;
      if (!buf || !canvas) return;
      renderCutoutToCanvas(
        buf,
        canvas,
        {
          tolerance: overrideTol ?? tolerance,
          feather: overrideFeather ?? feather,
          despill: overrideDespill ?? despill,
          useGlobalColorKey: overrideGlobal ?? useGlobalColorKey,
        },
        overrideAnalysis === undefined ? aiAnalysis : overrideAnalysis,
        overrideAuto ?? autoEnabled,
      );
    },
    [aiAnalysis, autoEnabled, despill, feather, tolerance, useGlobalColorKey],
  );

  // Load selected image into working buffer & original preview canvas
  useEffect(() => {
    if (!sourceUrl) return;
    let cancelled = false;
    setAnalysisError(null);
    setAiAnalysis(null);
    setAutoEnabled(false);
    setViewMode('result');
    undoStackRef.current = [];
    setHistoryDepth(0);

    loadImageElement(sourceUrl)
      .then((img) => {
        if (cancelled) return;
        const buf = createWorkingBuffer(img, 1000);
        bufferRef.current = buf;
        setLoadedSize({ w: buf.width, h: buf.height });

        if (originalCanvasRef.current) {
          originalCanvasRef.current.width = buf.width;
          originalCanvasRef.current.height = buf.height;
          const octx = originalCanvasRef.current.getContext('2d');
          octx?.putImageData(new ImageData(new Uint8ClampedArray(buf.original), buf.width, buf.height), 0, 0);
        }

        if (resultCanvasRef.current) {
          renderCutoutToCanvas(
            buf,
            resultCanvasRef.current,
            { tolerance, feather, despill, useGlobalColorKey },
            null,
            false,
          );
        }
      })
      .catch(() => {
        if (!cancelled) onNotify('error', 'Could not load image into Cutout Studio.');
      });

    return () => {
      cancelled = true;
    };
    // Intentionally reset buffer only when sourceUrl changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceUrl]);

  // Re-render live when sliders or toggles change
  useEffect(() => {
    if (!bufferRef.current) return;
    const handle = window.requestAnimationFrame(() => redraw());
    return () => window.cancelAnimationFrame(handle);
  }, [tolerance, feather, despill, useGlobalColorKey, autoEnabled, aiAnalysis, redraw]);

  const pushUndoSnapshot = () => {
    const buf = bufferRef.current;
    if (!buf) return;
    undoStackRef.current.push({
      manual: new Int8Array(buf.manualMask),
      wand: new Uint8Array(buf.wandMask),
    });
    if (undoStackRef.current.length > 15) {
      undoStackRef.current.shift();
    }
    setHistoryDepth(undoStackRef.current.length);
  };

  const handleUndo = () => {
    const buf = bufferRef.current;
    const prev = undoStackRef.current.pop();
    if (!buf || !prev) return;
    buf.manualMask.set(prev.manual);
    buf.wandMask.set(prev.wand);
    setHistoryDepth(undoStackRef.current.length);
    redraw();
  };

  const handleReset = () => {
    const buf = bufferRef.current;
    if (!buf) return;
    pushUndoSnapshot();
    buf.manualMask.fill(0);
    buf.wandMask.fill(0);
    setAutoEnabled(false);
    setAiAnalysis(null);
    setAnalysisError(null);
    setUseGlobalColorKey(false);
    setViewMode('result');
    redraw(false, null, tolerance, feather, despill, false);
  };

  const handleRunAiRemove = async () => {
    if (!bufferRef.current) return;
    setAnalyzing(true);
    setAnalysisError(null);

    try {
      // Encode a compact JPEG snapshot from original buffer for fast Gemini Vision analysis
      const buf = bufferRef.current;
      const sendScale = Math.min(1, 768 / Math.max(buf.width, buf.height));
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.round(buf.width * sendScale));
      tmp.height = Math.max(1, Math.round(buf.height * sendScale));
      const tctx = tmp.getContext('2d');
      if (!tctx) throw new Error('Canvas unavailable.');

      const fullTmp = document.createElement('canvas');
      fullTmp.width = buf.width;
      fullTmp.height = buf.height;
      fullTmp.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(buf.original), buf.width, buf.height), 0, 0);
      tctx.drawImage(fullTmp, 0, 0, tmp.width, tmp.height);

      const dataUrl = tmp.toDataURL('image/jpeg', 0.86);
      const { base64, mimeType } = dataUrlToBase64(dataUrl);

      const response = await fetch('/api/ai/analyze-background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64, mimeType }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || `AI analysis failed (HTTP ${response.status}).`);
      }

      const analysis = payload as AiBackgroundAnalysis;
      setAiAnalysis(analysis);
      setTolerance(analysis.recommendedTolerance);
      setFeather(analysis.recommendedFeather);
      setAutoEnabled(true);
      setViewMode('split');
      setSplitPos(50);

      redraw(
        true,
        analysis,
        analysis.recommendedTolerance,
        analysis.recommendedFeather,
        despill,
        useGlobalColorKey,
      );
      onNotify('success', `Removed background around "${analysis.subjectName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI analysis failed.';
      setAnalysisError(msg);
      onNotify('error', msg);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRunLocalAuto = () => {
    setAnalysisError(null);
    setAutoEnabled(true);
    setViewMode('split');
    setSplitPos(50);
    redraw(true, aiAnalysis, tolerance, feather, despill, useGlobalColorKey);
    onNotify('success', 'Applied edge-sampled background removal. Refine with sliders or Magic Wand.');
  };

  const getCanvasCoordinates = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = resultCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return { x, y, viewX: e.clientX - rect.left, viewY: e.clientY - rect.top };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (viewMode === 'original' || viewMode === 'split' || !bufferRef.current) return;
    const coords = getCanvasCoordinates(e);
    if (!coords) return;

    pushUndoSnapshot();

    if (tool === 'wand') {
      const removed = applyMagicWand(bufferRef.current, coords.x, coords.y, tolerance);
      redraw();
      if (removed > 0) {
        onNotify('success', `Cleared region (${removed.toLocaleString()} pixels).`);
      }
      return;
    }

    drawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    applyBrushStroke(bufferRef.current, coords.x, coords.y, brushSize, tool);
    redraw();
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = getCanvasCoordinates(e);
    if (coords && viewMode === 'result') {
      setHoverCursor({ x: coords.viewX, y: coords.viewY });
    } else {
      setHoverCursor(null);
    }

    if (!drawingRef.current || !coords || !bufferRef.current || tool === 'wand') return;
    applyBrushStroke(bufferRef.current, coords.x, coords.y, brushSize, tool);
    redraw();
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (drawingRef.current) {
      drawingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  const handlePickFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onNotify('error', 'Please select a valid image file.');
      return;
    }
    try {
      const url = await fileToDataUrl(file);
      setSourceUrl(url);
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Studio cutout');
    } catch {
      onNotify('error', 'Could not read image file.');
    }
  };

  const handleSelectGalleryPhoto = async (drop: DropRecord) => {
    try {
      const src = drop.starterAssetUrl || drop.previewDataUrl;
      if (!src) return;
      const dataUrl = await urlToDataUrl(src);
      setSourceUrl(dataUrl);
      setTitle(`${drop.title} cutout`);
    } catch {
      onNotify('error', 'Could not load that gallery photo.');
    }
  };

  const exportCanvasDataUrl = (): string => {
    const canvas = resultCanvasRef.current;
    if (!canvas) throw new Error('No image loaded.');
    return canvas.toDataURL('image/png');
  };

  const handleCopyCutout = async () => {
    try {
      const pngUrl = exportCanvasDataUrl();
      await copyImageToClipboard(pngUrl);
      setCopiedPng(true);
      onNotify('success', 'Transparent PNG copied to clipboard.');
      setTimeout(() => setCopiedPng(false), 1800);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Could not copy PNG to clipboard.',
      );
    }
  };

  const handleDownloadCutout = () => {
    try {
      const pngUrl = exportCanvasDataUrl();
      triggerDownload(pngUrl, `${sanitizeSlugFilename(title)}-cutout.png`);
    } catch {
      onNotify('error', 'Could not export PNG.');
    }
  };

  const handlePublishCutout = async () => {
    if (!user) {
      onNotify('error', 'Please sign in with Google to publish cutouts to the public board.');
      await onSignIn();
      return;
    }
    setPublishing(true);
    try {
      const pngUrl = exportCanvasDataUrl();
      const created = await createImageDrop({
        title: title.trim() || 'Studio cutout',
        caption: aiAnalysis
          ? `Transparent PNG cutout of ${aiAnalysis.subjectName}. Background removed in Dropframe Cutout Studio.`
          : 'Transparent PNG cutout created in Dropframe Cutout Studio.',
        tags: ['cutout', 'png'],
        sourceDataUrl: pngUrl,
        type: 'cutout',
      });
      onPublished(created);
      onNotify('success', 'Cutout published to the public gallery.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not publish cutout.');
    } finally {
      setPublishing(false);
    }
  };

  const currentBackdropClass =
    BACKDROP_STYLES.find((b) => b.id === backdrop)?.className || 'checkerboard-bg-lg';

  const scaledBrushPx = (() => {
    const canvas = resultCanvasRef.current;
    if (!canvas) return brushSize * 2;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return brushSize * 2;
    return Math.max(10, (brushSize * 2 * rect.width) / canvas.width);
  })();

  return (
    <section className="max-w-[1360px] mx-auto px-5 md:px-8 py-8">
      {/* Studio Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#e5e5e0]">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141413]">
            Cutout Studio
          </h1>
          <p className="mt-1.5 text-sm text-[#5c5c57]">
            Remove backgrounds with built-in AI detection, refine edges with the Magic Wand or brush, then copy or publish a transparent PNG.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#fafaf8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Load image</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handlePickFile(file);
            }}
          />
        </div>
      </div>

      {/* Main Studio Split Layout */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        {/* Left Interactive Canvas Stage */}
        <div className="space-y-4">
          <div className="bg-white border border-[#e5e5e0] rounded-2xl overflow-hidden">
            {/* Stage toolbar */}
            <div className="px-4 py-3 border-b border-[#efefe9] flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center p-1 bg-[#f1f1ec] rounded-lg">
                {(
                  [
                    { id: 'result', label: 'Edit / Cutout' },
                    { id: 'split', label: 'Before / After' },
                    { id: 'original', label: 'Original' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewMode(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewMode === tab.id
                        ? 'bg-white text-[#141413] shadow-sm'
                        : 'text-[#5c5c57] hover:text-[#141413]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#6e6e68] hidden sm:inline">Backdrop</span>
                  {BACKDROP_STYLES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      aria-label={`Set backdrop to ${opt.label}`}
                      onClick={() => setBackdrop(opt.id)}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${opt.swatch} ${
                        backdrop === opt.id
                          ? 'ring-2 ring-[#1d4ed8] ring-offset-1 scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-1 border-l border-[#e5e5e0] pl-3">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={historyDepth === 0}
                    title="Undo last stroke"
                    className="p-1.5 rounded-md text-[#5c5c57] hover:bg-[#f2f2ed] hover:text-[#141413] disabled:opacity-35 transition-colors cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    title="Reset cutout"
                    className="p-1.5 rounded-md text-[#5c5c57] hover:bg-[#f2f2ed] hover:text-[#141413] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Canvas container */}
            <div
              ref={stageRef}
              className={`relative min-h-[380px] md:min-h-[540px] flex items-center justify-center p-6 select-none overflow-hidden ${currentBackdropClass}`}
            >
              <div className="relative inline-block max-w-full">
                {/* Result canvas (interactive when viewMode === 'result') */}
                <canvas
                  ref={resultCanvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={() => setHoverCursor(null)}
                  className={`block max-h-[62vh] max-w-full w-auto h-auto rounded-sm ${
                    viewMode === 'original' ? 'opacity-0 pointer-events-none' : 'opacity-100'
                  } ${
                    viewMode === 'result'
                      ? tool === 'wand'
                        ? 'cursor-crosshair'
                        : 'cursor-none'
                      : 'cursor-default'
                  }`}
                />

                {/* Original image canvas overlay for 'original' and draggable 'split' views */}
                <canvas
                  ref={originalCanvasRef}
                  style={
                    viewMode === 'split'
                      ? { clipPath: `inset(0 ${100 - splitPos}% 0 0)` }
                      : undefined
                  }
                  className={`absolute inset-0 w-full h-full object-contain pointer-events-none rounded-sm ${
                    viewMode === 'result' ? 'opacity-0' : 'opacity-100'
                  }`}
                />

                {/* Interactive brush cursor ring */}
                {viewMode === 'result' && hoverCursor && tool !== 'wand' && (
                  <div
                    aria-hidden="true"
                    style={{
                      width: scaledBrushPx,
                      height: scaledBrushPx,
                      left: hoverCursor.x - scaledBrushPx / 2,
                      top: hoverCursor.y - scaledBrushPx / 2,
                    }}
                    className={`pointer-events-none absolute rounded-full border-2 ${
                      tool === 'erase' ? 'border-[#dc2626] bg-[#dc2626]/10' : 'border-[#1d4ed8] bg-[#1d4ed8]/10'
                    }`}
                  />
                )}

                {/* Draggable split comparison handle */}
                {viewMode === 'split' && (
                  <>
                    <div
                      aria-hidden="true"
                      style={{ left: `${splitPos}%` }}
                      className="pointer-events-none absolute inset-y-0 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.4)]"
                    />
                    <input
                      type="range"
                      aria-label="Before and after comparison position"
                      min={0}
                      max={100}
                      value={splitPos}
                      onChange={(e) => setSplitPos(Number(e.target.value))}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                    />
                    <span className="pointer-events-none absolute top-3 left-3 px-2 py-0.5 text-[11px] font-medium bg-black/65 text-white rounded">
                      Original
                    </span>
                    <span className="pointer-events-none absolute top-3 right-3 px-2 py-0.5 text-[11px] font-medium bg-black/65 text-white rounded">
                      Cutout
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Quiet bottom caption strip */}
            <div className="px-4 py-2.5 border-t border-[#efefe9] bg-[#fcfcfa] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6e6e68] tabular-nums">
              <span>
                {loadedSize ? `${loadedSize.w} × ${loadedSize.h} px` : 'Loading image…'}
                {autoEnabled ? ' · Background mask active' : ' · Original intact'}
              </span>
              <span>
                {viewMode === 'result'
                  ? tool === 'wand'
                    ? 'Click any enclosed background area to remove it'
                    : tool === 'erase'
                    ? 'Drag on the image to erase pixels'
                    : 'Drag on the image to restore original pixels'
                  : viewMode === 'split'
                  ? 'Drag left or right to compare before and after'
                  : 'Viewing original image'}
              </span>
            </div>
          </div>

          {/* Quick-pick strip from gallery photos */}
          {galleryPhotos.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-medium text-[#5c5c57] mb-2.5">
                Or switch to a gallery photo
              </p>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {galleryPhotos.slice(0, 8).map((item) => {
                  const thumb = item.previewDataUrl || item.starterAssetUrl || '';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleSelectGalleryPhoto(item)}
                      className="shrink-0 w-24 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1d4ed8] rounded-lg"
                    >
                      <div className="aspect-[4/3] w-24 rounded-lg overflow-hidden border border-[#e5e5e0] bg-[#ecece7] group-hover:border-[#141413] transition-colors">
                        {thumb && (
                          <img
                            src={thumb}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[#5c5c57] truncate group-hover:text-[#141413]">
                        {item.title}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Inspector Sidebar */}
        <aside className="bg-white border border-[#e5e5e0] rounded-2xl p-6 space-y-6">
          {/* Primary AI action */}
          <div>
            <button
              type="button"
              onClick={handleRunAiRemove}
              disabled={analyzing || !loadedSize}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium text-white bg-[#1d4ed8] rounded-xl hover:bg-[#1e40af] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{analyzing ? 'Analyzing subject…' : 'Remove background with AI'}</span>
            </button>

            <button
              type="button"
              onClick={handleRunLocalAuto}
              disabled={!loadedSize}
              className="mt-2.5 w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#141413] bg-[#f3f3ef] rounded-lg hover:bg-[#e7e7e0] transition-colors cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Quick edge cutout (instant)</span>
            </button>

            {analysisError && (
              <div className="mt-3 p-3 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-xs text-[#991b1b] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#dc2626]" />
                <p className="leading-relaxed">{analysisError}</p>
              </div>
            )}

            {aiAnalysis && (
              <div className="mt-4 pt-4 border-t border-[#efefe9] space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6e6e68]">Detected subject</span>
                  <span className="font-medium text-[#141413] text-right truncate max-w-[180px]">
                    {aiAnalysis.subjectName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#6e6e68]">Background</span>
                  <div className="flex items-center gap-1">
                    {aiAnalysis.backgroundHexColors.slice(0, 5).map((hex) => (
                      <span
                        key={hex}
                        title={hex}
                        style={{ backgroundColor: hex }}
                        className="w-3.5 h-3.5 rounded-full border border-black/15"
                      />
                    ))}
                  </div>
                </div>
                <p className="text-[#5c5c57] leading-relaxed pt-1">{aiAnalysis.edgeTip}</p>
              </div>
            )}
          </div>

          {/* Refinement tool picker */}
          <div className="pt-5 border-t border-[#efefe9]">
            <p className="text-xs font-medium text-[#5c5c57] mb-2.5">Refine tool</p>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#f3f3ef] rounded-lg">
              {(
                [
                  { id: 'wand', label: 'Wand', icon: Wand2 },
                  { id: 'erase', label: 'Erase', icon: Eraser },
                  { id: 'restore', label: 'Restore', icon: Paintbrush },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTool(item.id);
                      setViewMode('result');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-[#141413] shadow-sm'
                        : 'text-[#5c5c57] hover:text-[#141413]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sliders */}
          <div className="pt-5 border-t border-[#efefe9] space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cutout-tolerance" className="font-medium text-[#141413]">
                  Edge tolerance
                </label>
                <span className="font-mono tabular-nums text-[#5c5c57]">{tolerance}</span>
              </div>
              <input
                id="cutout-tolerance"
                type="range"
                min={6}
                max={75}
                value={tolerance}
                onChange={(e) => setTolerance(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cutout-feather" className="font-medium text-[#141413]">
                  Edge feather
                </label>
                <span className="font-mono tabular-nums text-[#5c5c57]">{feather} px</span>
              </div>
              <input
                id="cutout-feather"
                type="range"
                min={0}
                max={6}
                value={feather}
                onChange={(e) => setFeather(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="cutout-despill" className="font-medium text-[#141413]">
                  Halo cleanup
                </label>
                <span className="font-mono tabular-nums text-[#5c5c57]">{despill}%</span>
              </div>
              <input
                id="cutout-despill"
                type="range"
                min={0}
                max={100}
                value={despill}
                onChange={(e) => setDespill(Number(e.target.value))}
                className="w-full studio-slider"
              />
            </div>

            {tool !== 'wand' && (
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="cutout-brush" className="font-medium text-[#141413]">
                    Brush size
                  </label>
                  <span className="font-mono tabular-nums text-[#5c5c57]">{brushSize} px</span>
                </div>
                <input
                  id="cutout-brush"
                  type="range"
                  min={6}
                  max={72}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-full studio-slider"
                />
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-[#3b3b37] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={useGlobalColorKey}
                onChange={(e) => setUseGlobalColorKey(e.target.checked)}
                className="rounded border-[#c8c8c0]"
              />
              <span>Also remove matching interior gaps</span>
            </label>
          </div>

          {/* Export / publish */}
          <div className="pt-5 border-t border-[#efefe9] space-y-2.5">
            <div>
              <label htmlFor="cutout-title" className="block text-xs font-medium text-[#5c5c57] mb-1">
                Output name
              </label>
              <input
                id="cutout-title"
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#fafaf8] border border-[#dcdcd6] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1d4ed8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyCutout}
                disabled={!loadedSize}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-white bg-[#141413] rounded-lg hover:bg-[#2a2a28] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedPng ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedPng ? 'Copied' : 'Copy PNG'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCutout}
                disabled={!loadedSize}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-[#141413] bg-white border border-[#dcdcd6] rounded-lg hover:bg-[#f6f6f3] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePublishCutout}
              disabled={publishing || !loadedSize}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#1d4ed8] bg-[#eff6ff] rounded-lg hover:bg-[#dbeafe] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-4 h-4" />
              <span>{publishing ? 'Publishing…' : 'Publish cutout to board'}</span>
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
