import { effectiveDprCap } from './renderQuality';

export const MAX_DPR_CAP = 2.0;

/**
 * Clamps canvas device pixel ratio using the existing adaptive `renderQuality` governor.
 * Kept separate from `neonGlbManager` so 2D/MapLibre views do not import Three.js.
 */
export function clampDpr(rawDpr?: number): number {
  const explicit = typeof rawDpr === 'number' && Number.isFinite(rawDpr) && rawDpr > 0;
  const val = explicit
    ? rawDpr
    : typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1;
  return Math.min(explicit ? MAX_DPR_CAP : Math.min(MAX_DPR_CAP, effectiveDprCap()), Math.max(1, val));
}
