/**
 * Coarse global grid for the wave-colour and wind-flow layers (prompt 13 §2 item 2: "a coarse
 * global grid for wind flow and wave colour layers"). Built every 3 h on a GitHub runner from the
 * unmodified Open-Meteo container synced from the keyless AWS `openmeteo` bucket, published as a
 * GitHub Release asset. Values are model output (GFS-Wave and ECMWF IFS), not CAELUS predictions.
 */

export const SEA_GRID_STEP_DEG = 2.5;
export const SEA_GRID_LAT_MIN = -77.5;
export const SEA_GRID_LAT_MAX = 77.5;
export const SEA_GRID_LON_MIN = -180;
export const SEA_GRID_LON_MAX = 177.5;
/**
 * Hours ahead of the build that are published: two days, so a voyage can be followed. Never more
 * than 6 h apart, because the world shows a step for at most 3 h either side of it.
 */
export const SEA_GRID_OFFSETS_H: readonly number[] = [0, 3, 6, 9, 12, 18, 24, 30, 36, 42, 48];

/** Shared header of the published grid files (row-major, latitude ascending from lat_min). */
export interface SeaGridHeader {
  readonly version: 1;
  readonly generated_utc: string;
  readonly model: string;
  readonly step_deg: number;
  readonly lat_min: number;
  readonly lon_min: number;
  readonly nlat: number;
  readonly nlon: number;
}

/** `sea_layers_waves.json`: significant wave height in metres (1 decimal), null on land. */
export interface WaveGridFile extends SeaGridHeader {
  readonly steps: { readonly valid_utc: string; readonly wave_height_m: (number | null)[] }[];
}

/** `sea_layers_wind.json`: 10 m wind components in m/s (1 decimal), toward-direction convention. */
export interface WindGridFile extends SeaGridHeader {
  readonly steps: { readonly valid_utc: string; readonly u_ms: (number | null)[]; readonly v_ms: (number | null)[] }[];
}

/**
 * `sea_layers_grid_meta.json`: a few hundred bytes the Worker reads to judge freshness, so it can
 * pass the large grid files through without parsing them (Workers free plan: 10 ms CPU).
 */
export interface SeaGridMeta {
  readonly version: 1;
  readonly generated_utc: string;
  readonly wave_model: string;
  readonly wind_model: string;
  readonly valid_utc: string[];
  readonly wave_cells: number[];
  readonly wind_cells: number[];
}

export function isSeaGridMeta(v: unknown): v is SeaGridMeta {
  if (!v || typeof v !== 'object') return false;
  const m = v as Partial<SeaGridMeta>;
  return m.version === 1 && typeof m.generated_utc === 'string' && Number.isFinite(Date.parse(m.generated_utc)) && Array.isArray(m.valid_utc);
}

/** Converts u/v (m/s, direction the wind blows TOWARD) to speed in knots and meteorological FROM-direction. */
export function windFromUv(u: number, v: number): { speedKn: number; fromDeg: number } {
  const speedMs = Math.hypot(u, v);
  const fromDeg = (Math.atan2(-u, -v) * 180) / Math.PI;
  return { speedKn: Math.round(speedMs * 1.943844 * 10) / 10, fromDeg: Math.round(((fromDeg % 360) + 360) % 360) };
}

/** Index of the latest valid time not after `nowMs`; 0 when every step is later. */
export function pickStepIndex(validUtc: readonly string[], nowMs: number): number {
  let best = -1;
  let bestT = -Infinity;
  validUtc.forEach((v, i) => {
    const t = Date.parse(v);
    if (Number.isFinite(t) && t <= nowMs && t > bestT) {
      best = i;
      bestT = t;
    }
  });
  return best >= 0 ? best : 0;
}

export function gridAxes(): { lats: number[]; lons: number[] } {
  const lats: number[] = [];
  const lons: number[] = [];
  for (let la = SEA_GRID_LAT_MIN; la <= SEA_GRID_LAT_MAX + 1e-9; la += SEA_GRID_STEP_DEG) lats.push(Math.round(la * 100) / 100);
  for (let lo = SEA_GRID_LON_MIN; lo <= SEA_GRID_LON_MAX + 1e-9; lo += SEA_GRID_STEP_DEG) lons.push(Math.round(lo * 100) / 100);
  return { lats, lons };
}
