/**
 * Lazy-loaded global wave & wind grid sampling along a route (`PassagePage` & `useRouteWeather` fallback).
 * Kept in its own module so the main entry bundle stays well under the 250 KB gzip budget.
 */
import { windFromUv, type WaveGridFile, type WindGridFile } from '../../domain/seaLayers/grid';
import { fetchWaveGrid, fetchWindGrid } from '../data/seaGrid';
import { windAt, windBracket } from '../layers/wind';
import { waveAt } from './shipRoute';

export interface RouteForecastSample {
  readonly ratio: number;
  readonly distanceNm: number;
  readonly lat: number;
  readonly lon: number;
  readonly etaMs: number;
  readonly waveM: number | null;
  readonly windKn: number | null;
  readonly windFromDeg: number | null;
}

const positiveFinite = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Number(v.toFixed(2)) : null;

const nonNegativeFinite = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Number(v.toFixed(1)) : null;

const validDeg = (v: number | null | undefined): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(((v % 360) + 360) % 360) : null;

export async function fetchGridPointObservation(
  lat: number,
  lon: number,
  nowMs: number,
  signal: AbortSignal
): Promise<{ windKn: number | null; windFromDeg: number | null; waveM: number | null; source: string } | null> {
  const [waveGrid, windGrid] = await Promise.all([fetchWaveGrid(signal), fetchWindGrid(signal)]);
  if (signal.aborted) return null;

  const gridWave = waveGrid.status === 'ok' ? positiveFinite(waveAt(waveGrid.file, lon, lat, nowMs)) : null;
  let gridWindKn: number | null = null;
  let gridWindDir: number | null = null;
  if (windGrid.status === 'ok') {
    const br = windBracket(
      windGrid.file.steps.map((s) => s.valid_utc),
      nowMs
    );
    const uv = br ? windAt(windGrid.file, br, lon, lat) : null;
    if (uv) {
      const parsed = windFromUv(uv.u, uv.v);
      gridWindKn = nonNegativeFinite(parsed.speedKn);
      gridWindDir = validDeg(parsed.fromDeg);
    }
  }
  if (gridWave === null && gridWindKn === null) return null;

  const source =
    (waveGrid.status === 'ok' && waveGrid.source.attribution) ||
    (windGrid.status === 'ok' && windGrid.source.attribution) ||
    'NOAA GFS / GFS-Wave';
  return { windKn: gridWindKn, windFromDeg: gridWindDir, waveM: gridWave, source };
}

/**
 * Samples real forecast wave height (`waveAt`) and wind (`windAt`) along a route's coordinates.
 * Any step outside the forecast window or over uncomputed cells stays strictly `null`.
 */
export function sampleRouteForecastProfile(params: {
  readonly pathCoords: ReadonlyArray<readonly [number, number]>;
  readonly totalDistanceNm: number;
  readonly speedKnots: number;
  readonly waveFile: WaveGridFile | null;
  readonly windFile: WindGridFile | null;
  readonly startMs: number;
  readonly samples?: number;
}): readonly RouteForecastSample[] {
  const { pathCoords, totalDistanceNm, speedKnots, waveFile, windFile, startMs, samples = 25 } = params;
  if (pathCoords.length === 0) return [];
  const safeSpeed = Math.max(4, speedKnots);
  const count = Math.max(2, samples);
  const windTimes = windFile ? windFile.steps.map((s) => s.valid_utc) : [];
  const out: RouteForecastSample[] = [];

  for (let i = 0; i < count; i++) {
    const ratio = i / (count - 1);
    const idx = Math.min(pathCoords.length - 1, Math.round(ratio * (pathCoords.length - 1)));
    const [lon, lat] = pathCoords[idx]!;
    const distanceNm = Number((ratio * totalDistanceNm).toFixed(1));
    const etaMs = startMs + Math.round((distanceNm / safeSpeed) * 3_600_000);
    const rawWave = waveFile ? waveAt(waveFile, lon, lat, etaMs) : null;
    const waveM = rawWave !== null && Number.isFinite(rawWave) && rawWave > 0 ? Number(rawWave.toFixed(2)) : null;

    let windKn: number | null = null;
    let windFromDeg: number | null = null;
    if (windFile) {
      const br = windBracket(windTimes, etaMs);
      const uv = br ? windAt(windFile, br, lon, lat) : null;
      if (uv) {
        const w = windFromUv(uv.u, uv.v);
        windKn = Number(w.speedKn.toFixed(1));
        windFromDeg = Math.round(w.fromDeg);
      }
    }
    out.push({ ratio, distanceNm, lat, lon, etaMs, waveM, windKn, windFromDeg });
  }
  return out;
}
