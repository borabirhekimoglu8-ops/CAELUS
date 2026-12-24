/**
 * Samples CAELUS's own global NOAA GFS-Wave 2.5° grid (`sea_layers_waves.json`, built every 3 h
 * from keyless AWS Open Data `s3://openmeteo` CC BY 4.0 / NOAA NCEP Public Domain) into the
 * `OpenMeteoMarineJson` shape used by `/api/v1/sea-state`.
 *
 * Honesty rules:
 *  - Only `wave_height` is populated; swell, wave period, direction, SST, and current remain unset
 *    so the parser returns `null` (unknown) rather than inventing them.
 *  - Grid cells with `null` (land) or `<= 0` (enclosed waters that GFS-Wave does not model, such
 *    as the Black Sea) are skipped; unknown stays unknown.
 *  - A cell counts only when it lies in the same sea as the point (`sameSea.ts`): the Aegean says
 *    nothing about Marmara, however near it is across the land.
 *  - Grids with no forecast step within `WAVE_GRID_STEP_REACH_MS` (3 h) of `nowMs` return `null`.
 */
import { haversineNm } from '../math/geo';
import type { WaveGridFile } from '../seaLayers/grid';
import { isSameSea } from './sameSea';
import type { OpenMeteoMarineJson } from './seaState';

/** A 2.5° cell is ~150 nm wide, so the nearest open-sea cell for a coastal port can lie up to 180 nm off. */
export const WAVE_GRID_REACH_NM = 180;

/** Maximum temporal distance from a published model step (matching `src/world/data/seaGrid.ts`). */
export const WAVE_GRID_STEP_REACH_MS = 3 * 3_600_000;

export interface WaveGridMarineSample {
  readonly marine: OpenMeteoMarineJson;
  readonly cellLat: number;
  readonly cellLon: number;
  readonly distanceNm: number;
  readonly validUtc: string;
  readonly generatedUtc: string;
  readonly model: string;
}

export function isWaveGridFile(value: unknown): value is WaveGridFile {
  if (!value || typeof value !== 'object') return false;
  const g = value as Partial<WaveGridFile>;
  return (
    g.version === 1 &&
    typeof g.generated_utc === 'string' &&
    Number.isFinite(Date.parse(g.generated_utc)) &&
    typeof g.model === 'string' &&
    g.model.length > 0 &&
    typeof g.step_deg === 'number' &&
    Number.isFinite(g.step_deg) &&
    g.step_deg > 0 &&
    typeof g.lat_min === 'number' &&
    Number.isFinite(g.lat_min) &&
    typeof g.lon_min === 'number' &&
    Number.isFinite(g.lon_min) &&
    typeof g.nlat === 'number' &&
    Number.isInteger(g.nlat) &&
    g.nlat > 0 &&
    typeof g.nlon === 'number' &&
    Number.isInteger(g.nlon) &&
    g.nlon > 0 &&
    Array.isArray(g.steps) &&
    g.steps.length > 0
  );
}

function findNearestStepIndex(steps: WaveGridFile['steps'], nowMs: number, maxReachMs: number): number | null {
  let bestIdx: number | null = null;
  let bestDelta = maxReachMs;
  for (let i = 0; i < steps.length; i += 1) {
    const t = Date.parse(steps[i]?.valid_utc ?? '');
    if (!Number.isFinite(t)) continue;
    const delta = Math.abs(t - nowMs);
    if (delta <= bestDelta) {
      bestDelta = delta;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function normalizeLon180(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function readPositiveWaveHeight(file: WaveGridFile, stepIdx: number, row: number, col: number): number | null {
  if (row < 0 || row >= file.nlat || col < 0 || col >= file.nlon) return null;
  const val = file.steps[stepIdx]?.wave_height_m?.[row * file.nlon + col];
  // GFS-Wave writes 0 for enclosed waters it does not model (Black Sea, Caspian).
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

export function sampleWaveGridAsOpenMeteoMarine(
  file: WaveGridFile | null | undefined,
  lat: number,
  lon: number,
  nowMs: number,
  maxReachNm = WAVE_GRID_REACH_NM,
  maxStepReachMs = WAVE_GRID_STEP_REACH_MS
): WaveGridMarineSample | null {
  if (!isWaveGridFile(file)) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (!Number.isFinite(nowMs)) return null;

  const currentStepIdx = findNearestStepIndex(file.steps, nowMs, maxStepReachMs);
  if (currentStepIdx === null) return null;

  const wrapsLon = Math.abs(file.nlon * file.step_deg - 360) < 1e-6;
  const r0 = Math.round((lat - file.lat_min) / file.step_deg);
  const c0 = wrapsLon
    ? Math.round(((((lon - file.lon_min) % 360) + 360) % 360) / file.step_deg) % file.nlon
    : Math.round((lon - file.lon_min) / file.step_deg);

  let best: { row: number; col: number; cellLat: number; cellLon: number; distanceNm: number; heightM: number } | null = null;
  for (let dr = -1; dr <= 1; dr += 1) {
    const row = r0 + dr;
    if (row < 0 || row >= file.nlat) continue;
    const cellLat = Number((file.lat_min + row * file.step_deg).toFixed(4));
    for (let dc = -1; dc <= 1; dc += 1) {
      const col = wrapsLon ? (((c0 + dc) % file.nlon) + file.nlon) % file.nlon : c0 + dc;
      if (col < 0 || col >= file.nlon) continue;
      const heightM = readPositiveWaveHeight(file, currentStepIdx, row, col);
      if (heightM === null) continue;
      const cellLon = Number(normalizeLon180(file.lon_min + col * file.step_deg).toFixed(4));
      const distanceNm = haversineNm(lat, lon, cellLat, cellLon);
      if (distanceNm > maxReachNm || !isSameSea({ lat, lon }, { lat: cellLat, lon: cellLon })) continue;
      if (!best || distanceNm < best.distanceNm) {
        best = { row, col, cellLat, cellLon, distanceNm, heightM };
      }
    }
  }

  if (!best) return null;

  const currentValidUtc = file.steps[currentStepIdx]!.valid_utc;
  const hourlyTimes: string[] = [];
  const hourlyHeights: number[] = [];
  for (let si = 0; si < file.steps.length; si += 1) {
    const step = file.steps[si];
    if (!step || typeof step.valid_utc !== 'string' || !Number.isFinite(Date.parse(step.valid_utc))) continue;
    const h = readPositiveWaveHeight(file, si, best.row, best.col);
    if (h === null) continue;
    hourlyTimes.push(step.valid_utc);
    hourlyHeights.push(Number(h.toFixed(2)));
  }

  const marine: OpenMeteoMarineJson = {
    latitude: best.cellLat,
    longitude: best.cellLon,
    current: {
      time: currentValidUtc,
      wave_height: Number(best.heightM.toFixed(2)),
    },
    hourly: {
      time: hourlyTimes,
      wave_height: hourlyHeights,
    },
  };

  return {
    marine,
    cellLat: best.cellLat,
    cellLon: best.cellLon,
    distanceNm: Number(best.distanceNm.toFixed(1)),
    validUtc: currentValidUtc,
    generatedUtc: file.generated_utc,
    model: file.model,
  };
}
