/**
 * The global model grids of `/api/v1/sea-layers/*` for the world (tek dünya Phase 2.1). A layer
 * that is switched off, unreachable or without values is `unknown`; nothing is filled in.
 */
import type { SeaGridHeader, WaveGridFile, WindGridFile } from '../../domain/seaLayers/grid';

export interface GridSource {
  readonly model: string;
  readonly attribution: string;
  readonly stale: boolean;
}

export type SeaGrid<T> =
  | { readonly status: 'ok'; readonly file: T; readonly source: GridSource }
  | { readonly status: 'unknown' };

const isHeader = (f: unknown): f is SeaGridHeader & { steps: unknown[] } => {
  const g = f as Partial<SeaGridHeader & { steps: unknown[] }> | null;
  return !!g && Array.isArray(g.steps) && typeof g.step_deg === 'number' && g.step_deg > 0 && typeof g.nlat === 'number' && typeof g.nlon === 'number';
};

export function parseSeaGrid<T extends SeaGridHeader>(body: unknown): SeaGrid<T> {
  const env = body as { status?: unknown; data?: unknown; attribution?: unknown; stale?: unknown } | null;
  if (env?.status !== 'ok' || !isHeader(env.data)) return { status: 'unknown' };
  return {
    status: 'ok',
    file: env.data as unknown as T,
    source: { model: env.data.model, attribution: String(env.attribution ?? ''), stale: env.stale === true },
  };
}

async function fetchGrid<T extends SeaGridHeader>(layer: 'waves' | 'wind', signal?: AbortSignal): Promise<SeaGrid<T>> {
  try {
    const r = await fetch(`/api/v1/sea-layers/${layer}?view=world`, { headers: { Accept: 'application/json' }, signal });
    return r.ok ? parseSeaGrid<T>(await r.json()) : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}

export const fetchWaveGrid = (signal?: AbortSignal) => fetchGrid<WaveGridFile>('waves', signal);
export const fetchWindGrid = (signal?: AbortSignal) => fetchGrid<WindGridFile>('wind', signal);

/** How far from a model step the grid may still be shown: the steps are three hours apart. */
export const STEP_REACH_MS = 3 * 3_600_000;

/** The step nearest `atMs`, or `null` when the model does not reach that time. No extrapolation. */
export function stepNear(validUtc: readonly string[], atMs: number): number | null {
  let best: number | null = null;
  let distance = STEP_REACH_MS;
  validUtc.forEach((v, i) => {
    const d = Math.abs(Date.parse(v) - atMs);
    if (d <= distance) {
      best = i;
      distance = d;
    }
  });
  return best;
}

/** Wave height of the grid cell holding a point, or `null` on land, outside the grid or unsent. */
export function waveHeightAt(file: WaveGridFile, step: number, lon: number, lat: number): number | null {
  const r = Math.round((lat - file.lat_min) / file.step_deg);
  const wrapped = ((((lon - file.lon_min) % 360) + 360) % 360) / file.step_deg;
  const c = Math.round(wrapped) % Math.round(360 / file.step_deg);
  if (r < 0 || r >= file.nlat || c >= file.nlon) return null;
  return file.steps[step]?.wave_height_m[r * file.nlon + c] ?? null;
}
