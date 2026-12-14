/**
 * Adaptive render quality.
 *
 * Integrated GPUs (Intel UHD / Iris, AMD Vega iGPU) driving a 2x display have to fill four times the
 * pixels of a 1x display, which is the main reason a map or 3D scene stalls on a laptop. This module
 * does two things:
 *   1. picks a pixel-ratio ceiling from the GPU class once, and
 *   2. watches real frame times while the user interacts and steps the quality down when frames
 *      stay slow, so a weak machine settles on a smooth picture instead of a stuttering sharp one.
 */

export type GpuClass = 'integrated' | 'discrete' | 'unknown';
export type QualityLevel = 0 | 1 | 2;

const INTEGRATED_RE = /intel|uhd|iris|hd graphics|radeon\(tm\) graphics|vega \d|apple m\d|llvmpipe|swiftshader|software/i;
const DPR_BY_LEVEL: Record<QualityLevel, number> = { 0: 2, 1: 1.25, 2: 1 };
const INTEGRATED_DPR_CAP = 1.25;

let gpuClass: GpuClass | null = null;
let level: QualityLevel = 0;
const listeners = new Set<(l: QualityLevel) => void>();

export function detectGpuClass(): GpuClass {
  if (gpuClass) return gpuClass;
  if (typeof document === 'undefined' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))) {
    gpuClass = 'unknown';
    return gpuClass;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || '') : '';
    gpuClass = !name ? 'unknown' : INTEGRATED_RE.test(name) ? 'integrated' : 'discrete';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    gpuClass = 'unknown';
  }
  return gpuClass;
}

export function getQualityLevel(): QualityLevel {
  return level;
}

/** The highest device pixel ratio the scene may render at right now. */
export function effectiveDprCap(): number {
  const byLevel = DPR_BY_LEVEL[level];
  return detectGpuClass() === 'integrated' ? Math.min(byLevel, INTEGRATED_DPR_CAP) : byLevel;
}

export function subscribeQuality(fn: (l: QualityLevel) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setQualityLevel(next: QualityLevel): void {
  if (next === level) return;
  level = next;
  listeners.forEach((fn) => {
    try {
      fn(level);
    } catch {
      // a failing listener must not stop the others
    }
  });
}

const WINDOW = 40;
const SLOW_MEDIAN_MS = 42; // about 24 fps
const CONTINUOUS_GAP_MS = 250; // a gap longer than this is idle time, not a slow frame

/**
 * Feed it the timestamp of every rendered frame. Idle gaps are ignored; when the median gap between
 * back-to-back frames is slow for a full window the quality drops one level.
 */
export function createFrameGovernor(): { frame: (nowMs: number) => void; reset: () => void } {
  let last = 0;
  let samples: number[] = [];
  return {
    frame(nowMs: number) {
      const gap = nowMs - last;
      last = nowMs;
      if (gap <= 0 || gap > CONTINUOUS_GAP_MS) {
        samples = [];
        return;
      }
      samples.push(gap);
      if (samples.length < WINDOW) return;
      const sorted = [...samples].sort((a, b) => a - b);
      const median = sorted[sorted.length >> 1];
      samples = [];
      if (median > SLOW_MEDIAN_MS && level < 2) setQualityLevel((level + 1) as QualityLevel);
    },
    reset() {
      last = 0;
      samples = [];
    },
  };
}

/** Test hook. */
export function resetRenderQualityForTests(): void {
  gpuClass = null;
  level = 0;
  listeners.clear();
}
