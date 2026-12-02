/**
 * CAELUS NEON — Lightweight Zero-Dependency VRAM / FPS Telemetry Bus
 * Shared safely by initial entry HUD (TopTelemetryBar) and lazy Three.js/MapLibre 3D chunks
 * without pulling Three.js into the initial JS bundle.
 */
export const WDDM_VRAM_BUDGET_MIB = 371;

export interface VramTelemetrySnapshot {
  readonly estimatedGpuMiB: number;
  readonly wddmBudgetMiB: number;
  readonly withinBudget: boolean;
  readonly lruEntries: number;
  readonly lruEvictions: number;
  readonly disposedResources: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly texturesCount: number;
  readonly geometriesCount: number;
  readonly activeLodCounts: { tier0: number; tier1: number; tier2: number };
  readonly fps: number;
  readonly idleThrottled: boolean;
  readonly dpr: number;
}

type Listener = (snap: VramTelemetrySnapshot) => void;

const listeners = new Set<Listener>();

let latestSnapshot: VramTelemetrySnapshot = {
  estimatedGpuMiB: 18.0,
  wddmBudgetMiB: WDDM_VRAM_BUDGET_MIB,
  withinBudget: true,
  lruEntries: 0,
  lruEvictions: 0,
  disposedResources: 0,
  drawCalls: 0,
  triangles: 0,
  texturesCount: 0,
  geometriesCount: 0,
  activeLodCounts: { tier0: 0, tier1: 0, tier2: 0 },
  fps: 60,
  idleThrottled: false,
  dpr: typeof window !== 'undefined' ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1,
};

export function publishVramTelemetry(next: VramTelemetrySnapshot): void {
  latestSnapshot = next;
  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__CAELUS_NEON_VRAM__ = next;
  }
  for (const fn of listeners) fn(next);
}

export function getLatestVramTelemetry(): VramTelemetrySnapshot {
  return latestSnapshot;
}

export function subscribeVramTelemetry(fn: Listener): () => void {
  listeners.add(fn);
  fn(latestSnapshot);
  return () => {
    listeners.delete(fn);
  };
}
