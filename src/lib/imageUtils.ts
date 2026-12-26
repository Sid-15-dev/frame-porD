/**
 * Utility helpers for image loading, resizing, chunking, clipboard copying, and downloads.
 */

export const MAX_CHUNK_LENGTH = 200_000; // <= 240,000 rule cap
export const MAX_CHUNKS = 8; // <= 8 chunks (~1.2MB raw image)
export const MAX_PREVIEW_LENGTH = 48_000; // <= 60,000 rule cap
export const MAX_IMAGE_DIMENSION = 1400;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeDate(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestampMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image file.'));
    img.src = src;
  });
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function dataUrlToBase64(dataUrl: string): { base64: string; mimeType: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  return { mimeType: match[1], base64: match[2] };
}

export async function urlToDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not fetch image data.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Unable to convert image to data URL.'));
    };
    reader.onerror = () => reject(new Error('Unable to read image blob.'));
    reader.readAsDataURL(blob);
  });
}

export interface PreparedImagePayload {
  fullDataUrl: string;
  previewDataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  fileSize: number;
  chunks: string[];
}

export async function prepareImageForUpload(
  sourceDataUrl: string,
  preferredMime: 'image/png' | 'image/webp' | 'image/jpeg',
): Promise<PreparedImagePayload> {
  const img = await loadImageElement(sourceDataUrl);
  const preserveAlpha = preferredMime === 'image/png';

  const makeScaledCanvas = (maxDim: number) => {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    return { canvas, width, height };
  };

  // Generate compact thumbnail preview <= 48KB for fast gallery grid loading
  let previewDataUrl = '';
  for (const dim of [420, 320, 240, 180]) {
    const { canvas } = makeScaledCanvas(dim);
    const candidate = canvas.toDataURL(
      preserveAlpha ? 'image/webp' : 'image/jpeg',
      preserveAlpha ? 0.72 : 0.72,
    );
    if (candidate.length <= MAX_PREVIEW_LENGTH) {
      previewDataUrl = candidate;
      break;
    }
    if (dim === 180) {
      previewDataUrl = canvas.toDataURL('image/jpeg', 0.55).slice(0, MAX_PREVIEW_LENGTH);
    }
  }

  // Generate full-resolution upload fitting within chunk ceiling
  const maxBytesAllowed = MAX_CHUNK_LENGTH * MAX_CHUNKS;
  let fullDataUrl = '';
  let outWidth = img.naturalWidth;
  let outHeight = img.naturalHeight;
  let outMime: string = preserveAlpha ? 'image/png' : 'image/webp';

  const dimensionSteps = preserveAlpha
    ? [1200, 1000, 820, 680, 560]
    : [1400, 1200, 1000, 800];
  const qualitySteps = preserveAlpha ? [1] : [0.86, 0.78, 0.68, 0.58];

  outer: for (const dim of dimensionSteps) {
    const { canvas, width, height } = makeScaledCanvas(dim);
    for (const q of qualitySteps) {
      const candidate = preserveAlpha
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/webp', q);
      const { base64 } = dataUrlToBase64(candidate);
      if (base64.length <= maxBytesAllowed) {
        fullDataUrl = candidate;
        outWidth = width;
        outHeight = height;
        outMime = preserveAlpha ? 'image/png' : 'image/webp';
        break outer;
      }
    }
  }

  // Fallback for very complex large cutouts: use high-quality WebP with alpha
  if (!fullDataUrl && preserveAlpha) {
    for (const dim of [1100, 900, 720, 560]) {
      const { canvas, width, height } = makeScaledCanvas(dim);
      const candidate = canvas.toDataURL('image/webp', 0.85);
      const { base64 } = dataUrlToBase64(candidate);
      if (base64.length <= maxBytesAllowed) {
        fullDataUrl = candidate;
        outWidth = width;
        outHeight = height;
        outMime = 'image/webp';
        break;
      }
    }
  }

  if (!fullDataUrl) {
    throw new Error('Image is too complex to store in the public board. Try resizing it smaller first.');
  }

  const { base64 } = dataUrlToBase64(fullDataUrl);
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += MAX_CHUNK_LENGTH) {
    chunks.push(base64.slice(i, i + MAX_CHUNK_LENGTH));
  }

  if (chunks.length > MAX_CHUNKS) {
    throw new Error('Prepared image exceeds allowed chunk count.');
  }

  const fileSize = Math.round((base64.length * 3) / 4);

  return {
    fullDataUrl,
    previewDataUrl,
    mimeType: outMime,
    width: outWidth,
    height: outHeight,
    fileSize,
    chunks,
  };
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Clipboard copy is blocked by the browser.');
  }
}

export async function imageSourceToPngBlob(sourceUrl: string): Promise<Blob> {
  const img = await loadImageElement(sourceUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas.');
  ctx.drawImage(img, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode PNG image.'));
    }, 'image/png');
  });
}

export async function copyImageToClipboard(sourceUrl: string): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Your browser does not support copying images directly. Use Download instead.');
  }
  const pngBlob = await imageSourceToPngBlob(sourceUrl);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}

export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadTextFile(text: string, filename: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadImageAsPng(sourceUrl: string, filename: string): Promise<void> {
  const blob = await imageSourceToPngBlob(sourceUrl);
  const url = URL.createObjectURL(blob);
  const safeName = filename.toLowerCase().endsWith('.png') ? filename : `${filename}.png`;
  triggerDownload(url, safeName);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeSlugFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'dropframe-item';
}

export function generateDropId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let rand = '';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < bytes.length; i++) {
    rand += chars[bytes[i] % chars.length];
  }
  return `drop_${Date.now()}_${rand}`;
}

export function parseTagInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim().slice(0, 30);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}
