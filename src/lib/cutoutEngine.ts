import type { AiBackgroundAnalysis } from '../types';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface CutoutParams {
  tolerance: number; // 0..100
  feather: number; // 0..10
  despill: number; // 0..100
  useGlobalColorKey?: boolean;
}

export interface WorkingImageBuffer {
  width: number;
  height: number;
  /** Original RGBA pixel buffer (never mutated) */
  original: Uint8ClampedArray;
  /**
   * Manual override mask per pixel:
   *  0 = follow automatic AI/seed mask
   *  1 = force keep (restore brush)
   * -1 = force erase (erase brush or magic wand)
   */
  manualMask: Int8Array;
  /** Additional click-seeded magic wand masks (-1 erased pixels) */
  wandMask: Uint8Array;
  /** Auto-detected background color palette */
  seedColors: RGB[];
}

function hexToRgb(hex: string): RGB | null {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return null;
  return {
    r: parseInt(m[1], 16),
    g: parseInt(m[2], 16),
    b: parseInt(m[3], 16),
  };
}

/** Perceptual weighted RGB color distance (0..~441) */
function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rmean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(
    (((512 + rmean) * dr * dr) >> 8) +
      4 * dg * dg +
      (((767 - rmean) * db * db) >> 8),
  );
}

/** Sample background colors evenly from all 4 image edges and cluster similar colors */
export function sampleBorderColors(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  aiColors: string[] = [],
): RGB[] {
  const samples: RGB[] = [];

  for (const hex of aiColors) {
    const parsed = hexToRgb(hex);
    if (parsed) samples.push(parsed);
  }

  const pushAt = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(height - 1, Math.round(y)));
    const idx = (cy * width + cx) * 4;
    if (pixels[idx + 3] > 200) {
      samples.push({ r: pixels[idx], g: pixels[idx + 1], b: pixels[idx + 2] });
    }
  };

  // Sample perimeter densely enough to capture gentle studio gradients
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pushAt(t * (width - 1), 2);
    pushAt(t * (width - 1), height - 3);
    pushAt(2, t * (height - 1));
    pushAt(width - 3, t * (height - 1));
  }

  // Deduplicate into tight representative clusters (max 14 clusters)
  const clusters: { r: number; g: number; b: number; count: number }[] = [];
  for (const s of samples) {
    let matched = false;
    for (const c of clusters) {
      if (colorDistance(s.r, s.g, s.b, c.r, c.g, c.b) < 28) {
        const n = c.count + 1;
        c.r = (c.r * c.count + s.r) / n;
        c.g = (c.g * c.count + s.g) / n;
        c.b = (c.b * c.count + s.b) / n;
        c.count = n;
        matched = true;
        break;
      }
    }
    if (!matched && clusters.length < 18) {
      clusters.push({ r: s.r, g: s.g, b: s.b, count: 1 });
    }
  }

  // Keep dominant border clusters (at least 2 samples or AI-provided first entries)
  clusters.sort((a, b) => b.count - a.count);
  const top = clusters.slice(0, 10).map((c) => ({
    r: Math.round(c.r),
    g: Math.round(c.g),
    b: Math.round(c.b),
  }));
  return top.length > 0 ? top : [{ r: 245, g: 245, b: 245 }];
}

function minSeedDistance(r: number, g: number, b: number, seeds: RGB[]): number {
  let best = 9999;
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const d = colorDistance(r, g, b, s.r, s.g, s.b);
    if (d < best) best = d;
  }
  return best;
}

export function createWorkingBuffer(
  img: HTMLImageElement,
  maxDimension = 1000,
): WorkingImageBuffer {
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  const original = new Uint8ClampedArray(imageData.data);
  const total = width * height;

  return {
    width,
    height,
    original,
    manualMask: new Int8Array(total),
    wandMask: new Uint8Array(total),
    seedColors: sampleBorderColors(original, width, height),
  };
}

/**
 * Flood-fill from a single clicked pixel (Magic Wand) and mark connected similar pixels
 * in wandMask so the user can remove enclosed gaps (like headphone arches or handle holes).
 */
export function applyMagicWand(
  buffer: WorkingImageBuffer,
  clickX: number,
  clickY: number,
  tolerance: number,
): number {
  const { width, height, original, wandMask } = buffer;
  const sx = Math.max(0, Math.min(width - 1, Math.round(clickX)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(clickY)));
  const startPos = sy * width + sx;
  const sIdx = startPos * 4;
  const sr = original[sIdx];
  const sg = original[sIdx + 1];
  const sb = original[sIdx + 2];

  const threshold = Math.max(12, tolerance * 3.1);
  const localThreshold = Math.max(10, tolerance * 1.45);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  let removedCount = 0;

  visited[startPos] = 1;
  queue[tail++] = startPos;

  while (head < tail) {
    const pos = queue[head++];
    if (wandMask[pos] === 0) {
      wandMask[pos] = 1;
      removedCount++;
    }
    const pIdx = pos * 4;
    const pr = original[pIdx];
    const pg = original[pIdx + 1];
    const pb = original[pIdx + 2];

    const x = pos % width;
    const y = (pos - x) / width;

    const tryNeighbor = (nx: number, ny: number) => {
      const npos = ny * width + nx;
      if (visited[npos]) return;
      const nIdx = npos * 4;
      const nr = original[nIdx];
      const ng = original[nIdx + 1];
      const nb = original[nIdx + 2];
      const distStart = colorDistance(nr, ng, nb, sr, sg, sb);
      const distPrev = colorDistance(nr, ng, nb, pr, pg, pb);
      if (distStart <= threshold && distPrev <= localThreshold) {
        visited[npos] = 1;
        queue[tail++] = npos;
      }
    };

    if (x > 0) tryNeighbor(x - 1, y);
    if (x + 1 < width) tryNeighbor(x + 1, y);
    if (y > 0) tryNeighbor(x, y - 1);
    if (y + 1 < height) tryNeighbor(x, y + 1);
  }

  return removedCount;
}

/**
 * Paint a soft-edged circular stroke on manualMask to manually erase (-1) or restore (+1).
 */
export function applyBrushStroke(
  buffer: WorkingImageBuffer,
  cx: number,
  cy: number,
  radius: number,
  mode: 'erase' | 'restore',
): void {
  const { width, height, manualMask } = buffer;
  const val = mode === 'erase' ? -1 : 1;
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(height - 1, Math.ceil(cy + radius));

  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const row = y * width;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy2 <= r2) {
        manualMask[row + x] = val;
      }
    }
  }
}

/**
 * Compute full RGBA cutout pixels using connected edge flood-fill + AI guidance
 * (subject bounding box, dominant background hex colors, interior hole seeds),
 * soft edge feathering, and background halo despill.
 */
export function renderCutoutToCanvas(
  buffer: WorkingImageBuffer,
  targetCanvas: HTMLCanvasElement,
  params: CutoutParams,
  aiAnalysis: AiBackgroundAnalysis | null,
  autoEnabled: boolean,
): void {
  const { width, height, original, manualMask, wandMask } = buffer;
  if (targetCanvas.width !== width) targetCanvas.width = width;
  if (targetCanvas.height !== height) targetCanvas.height = height;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const total = width * height;
  const out = new Uint8ClampedArray(original);

  // Alpha working mask: 0 = fully transparent background, 255 = opaque foreground
  const alpha = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i++) {
    alpha[i] = original[i * 4 + 3];
  }

  const seeds = sampleBorderColors(
    original,
    width,
    height,
    aiAnalysis?.backgroundHexColors ?? [],
  );
  buffer.seedColors = seeds;

  if (autoEnabled) {
    const threshold = Math.max(12, params.tolerance * 3.15);
    const localStepMax = Math.max(12, params.tolerance * 1.55);

    const visited = new Uint8Array(total);
    const isBg = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const pushSeed = (x: number, y: number) => {
      const cx = Math.max(0, Math.min(width - 1, x));
      const cy = Math.max(0, Math.min(height - 1, y));
      const pos = cy * width + cx;
      if (visited[pos]) return;
      visited[pos] = 1;
      isBg[pos] = 1;
      queue[tail++] = pos;
    };

    // Seed from full perimeter border where pixels match background palette
    for (let x = 0; x < width; x++) {
      const topIdx = x * 4;
      if (minSeedDistance(original[topIdx], original[topIdx + 1], original[topIdx + 2], seeds) <= threshold * 1.15) {
        pushSeed(x, 0);
      }
      const botPos = (height - 1) * width + x;
      const botIdx = botPos * 4;
      if (minSeedDistance(original[botIdx], original[botIdx + 1], original[botIdx + 2], seeds) <= threshold * 1.15) {
        pushSeed(x, height - 1);
      }
    }
    for (let y = 0; y < height; y++) {
      const leftPos = y * width;
      const leftIdx = leftPos * 4;
      if (minSeedDistance(original[leftIdx], original[leftIdx + 1], original[leftIdx + 2], seeds) <= threshold * 1.15) {
        pushSeed(0, y);
      }
      const rightPos = y * width + (width - 1);
      const rightIdx = rightPos * 4;
      if (minSeedDistance(original[rightIdx], original[rightIdx + 1], original[rightIdx + 2], seeds) <= threshold * 1.15) {
        pushSeed(width - 1, y);
      }
    }

    // Seed from Gemini Vision detected interior holes (e.g., inside arches / handles / branches)
    if (aiAnalysis?.interiorHoles?.length) {
      for (const hole of aiAnalysis.interiorHoles) {
        const hx = Math.round((hole.x / 1000) * (width - 1));
        const hy = Math.round((hole.y / 1000) * (height - 1));
        const hIdx = (hy * width + hx) * 4;
        // Only seed if point reasonably resembles background palette so we don't punch into subject
        if (minSeedDistance(original[hIdx], original[hIdx + 1], original[hIdx + 2], seeds) <= threshold * 1.25) {
          pushSeed(hx, hy);
        }
      }
    }

    // Optional AI bounding box padding for complex/busy scenes
    const useBoxBoost = aiAnalysis?.strategy === 'color-and-box' && !aiAnalysis.isUniformBackground;
    const boxPad = 18;
    const minX = useBoxBoost ? Math.max(0, Math.floor((aiAnalysis.subjectBox.xmin / 1000) * width) - boxPad) : 0;
    const maxX = useBoxBoost ? Math.min(width - 1, Math.ceil((aiAnalysis.subjectBox.xmax / 1000) * width) + boxPad) : width - 1;
    const minY = useBoxBoost ? Math.max(0, Math.floor((aiAnalysis.subjectBox.ymin / 1000) * height) - boxPad) : 0;
    const maxY = useBoxBoost ? Math.min(height - 1, Math.ceil((aiAnalysis.subjectBox.ymax / 1000) * height) + boxPad) : height - 1;

    // Fast BFS flood-fill tracking both global seed similarity and smooth neighbor continuity
    while (head < tail) {
      const pos = queue[head++];
      const pIdx = pos * 4;
      const pr = original[pIdx];
      const pg = original[pIdx + 1];
      const pb = original[pIdx + 2];

      const x = pos % width;
      const y = (pos - x) / width;

      const check = (nx: number, ny: number) => {
        const npos = ny * width + nx;
        if (visited[npos]) return;
        const nIdx = npos * 4;
        const nr = original[nIdx];
        const ng = original[nIdx + 1];
        const nb = original[nIdx + 2];

        const dSeed = minSeedDistance(nr, ng, nb, seeds);
        const dPrev = colorDistance(nr, ng, nb, pr, pg, pb);
        const outsideBox = useBoxBoost && (nx < minX || nx > maxX || ny < minY || ny > maxY);

        if (
          (outsideBox && (dSeed <= threshold * 1.55 || dPrev <= localStepMax * 1.4)) ||
          (dSeed <= threshold && dPrev <= localStepMax)
        ) {
          visited[npos] = 1;
          isBg[npos] = 1;
          queue[tail++] = npos;
        }
      };

      if (x > 0) check(x - 1, y);
      if (x + 1 < width) check(x + 1, y);
      if (y > 0) check(x, y - 1);
      if (y + 1 < height) check(x, y + 1);
    }

    // Apply soft alpha transition for pixels right along the boundary vs hard clear
    for (let i = 0; i < total; i++) {
      if (isBg[i]) {
        alpha[i] = 0;
      } else if (params.useGlobalColorKey) {
        const idx = i * 4;
        const d = minSeedDistance(original[idx], original[idx + 1], original[idx + 2], seeds);
        if (d < threshold * 0.72) {
          alpha[i] = 0;
        }
      }
    }
  }

  // Apply Magic Wand removals
  for (let i = 0; i < total; i++) {
    if (wandMask[i]) alpha[i] = 0;
  }

  // Apply manual brush overrides (-1 erase, +1 restore)
  for (let i = 0; i < total; i++) {
    if (manualMask[i] === -1) {
      alpha[i] = 0;
    } else if (manualMask[i] === 1) {
      alpha[i] = original[i * 4 + 3];
    }
  }

  // Edge feathering: smooth only boundary band pixels so subject interior stays crisp
  const featherRadius = Math.max(0, Math.min(8, Math.round(params.feather)));
  if (featherRadius > 0) {
    const temp = new Uint8ClampedArray(alpha);
    // Horizontal pass
    const horiz = new Float32Array(total);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const cur = temp[row + x];
        // Skip deeply solid or deeply transparent pixels for speed & crispness
        let edge = false;
        const checkMin = Math.max(0, x - featherRadius);
        const checkMax = Math.min(width - 1, x + featherRadius);
        for (let k = checkMin; k <= checkMax; k++) {
          if (temp[row + k] !== cur) {
            edge = true;
            break;
          }
        }
        if (!edge) {
          horiz[row + x] = cur;
          continue;
        }
        let sum = 0;
        let cnt = 0;
        for (let k = checkMin; k <= checkMax; k++) {
          sum += temp[row + k];
          cnt++;
        }
        horiz[row + x] = sum / cnt;
      }
    }
    // Vertical pass
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const cur = horiz[y * width + x];
        const y0 = Math.max(0, y - featherRadius);
        const y1 = Math.min(height - 1, y + featherRadius);
        let sum = 0;
        let cnt = 0;
        for (let k = y0; k <= y1; k++) {
          sum += horiz[k * width + x];
          cnt++;
        }
        const smoothed = sum / cnt;
        // Slight contrast curve keeps edges crisp without ugly jagged stair-stepping
        alpha[y * width + x] = smoothed < 18 ? 0 : smoothed > 240 ? 255 : Math.round(smoothed);
      }
    }
  }

  // Halo / Background spill decontamination on semi-transparent boundary pixels
  const despillStrength = Math.max(0, Math.min(1, params.despill / 100));
  const primaryBg = seeds[0] ?? { r: 240, g: 240, b: 240 };

  for (let i = 0; i < total; i++) {
    const a = alpha[i];
    const pIdx = i * 4;
    out[pIdx + 3] = a;

    if (a > 0 && a < 235 && despillStrength > 0) {
      const af = a / 255;
      const blend = (1 - af) * despillStrength * 0.72;
      if (af > 0.12 && blend > 0) {
        // Recover true foreground color by un-mixing background tint
        const inv = 1 / Math.max(0.35, 1 - blend * 0.55);
        out[pIdx] = Math.max(0, Math.min(255, Math.round((original[pIdx] - primaryBg.r * blend * 0.55) * inv)));
        out[pIdx + 1] = Math.max(0, Math.min(255, Math.round((original[pIdx + 1] - primaryBg.g * blend * 0.55) * inv)));
        out[pIdx + 2] = Math.max(0, Math.min(255, Math.round((original[pIdx + 2] - primaryBg.b * blend * 0.55) * inv)));
      }
    }
  }

  const resultImageData = new ImageData(out, width, height);
  ctx.putImageData(resultImageData, 0, 0);
}
