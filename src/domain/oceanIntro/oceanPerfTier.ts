/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Adaptive Ocean Motion Tier (60 fps on Intel UHD 620)
 *
 * Detects `prefers-reduced-motion` and integrated GPU class (`detectGpuClass()`) up front,
 * and downgrades gracefully (`full` -> `balanced` -> `static`) if frame times spike.
 */
import { detectGpuClass } from '../../webgl/renderQuality';

export type OceanPerfTier = 'full' | 'balanced' | 'static';

export interface OceanPerfBudget {
  readonly tier: OceanPerfTier;
  readonly snowParticles: number;
  readonly waterLines: number;
  readonly coverTwinkles: number;
  readonly bridgeReflections: number;
  readonly animated: boolean;
}

export const OCEAN_PERF_BUDGETS: Readonly<Record<OceanPerfTier, OceanPerfBudget>> = {
  full: {
    tier: 'full',
    snowParticles: 72,
    waterLines: 22,
    coverTwinkles: 90,
    bridgeReflections: 14,
    animated: true,
  },
  balanced: {
    tier: 'balanced',
    snowParticles: 32,
    waterLines: 11,
    coverTwinkles: 42,
    bridgeReflections: 8,
    animated: true,
  },
  static: {
    tier: 'static',
    snowParticles: 24,
    waterLines: 8,
    coverTwinkles: 0,
    bridgeReflections: 0,
    animated: false,
  },
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function resolveInitialOceanPerfTier(overrideReducedMotion?: boolean): OceanPerfTier {
  const reduced = overrideReducedMotion ?? prefersReducedMotion();
  if (reduced) return 'static';
  try {
    if (detectGpuClass() === 'integrated') return 'balanced';
  } catch {
    return 'balanced';
  }
  return 'full';
}

export function getOceanPerfBudget(tier: OceanPerfTier): OceanPerfBudget {
  return OCEAN_PERF_BUDGETS[tier];
}

export function nextDegradedTier(tier: OceanPerfTier): OceanPerfTier {
  if (tier === 'full') return 'balanced';
  return 'static';
}

export interface FpsWatchdog {
  sampleFrame: (nowMs: number) => void;
  reset: () => void;
}

/**
 * Monitors frame pacing over rolling 24-frame windows and triggers a single-step
 * graceful downgrade whenever average frame time exceeds `thresholdMs` (default 28 ms / ~35 fps).
 */
export function createFpsDegradationWatchdog(
  initialTier: OceanPerfTier,
  onDowngrade: (next: OceanPerfTier) => void,
  thresholdMs = 28
): FpsWatchdog {
  let currentTier: OceanPerfTier = initialTier;
  let prevMs = 0;
  let frameCount = 0;
  let accumMs = 0;

  return {
    sampleFrame(nowMs: number) {
      if (currentTier === 'static') return;
      if (prevMs === 0) {
        prevMs = nowMs;
        return;
      }
      const dt = nowMs - prevMs;
      prevMs = nowMs;
      if (dt <= 0 || dt > 500) return;
      accumMs += dt;
      frameCount += 1;
      if (frameCount >= 24) {
        const avg = accumMs / frameCount;
        accumMs = 0;
        frameCount = 0;
        if (avg > thresholdMs) {
          const downgraded = nextDegradedTier(currentTier);
          if (downgraded !== currentTier) {
            currentTier = downgraded;
            onDowngrade(downgraded);
          }
        }
      }
    },
    reset() {
      prevMs = 0;
      frameCount = 0;
      accumMs = 0;
    },
  };
}
