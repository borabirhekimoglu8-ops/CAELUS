/** The wave height of the open sea nearest to a port, from CAELUS' own world grid (NOAA GFS-Wave). */
import type { WaveGridFile } from '../../domain/seaLayers/grid';
import { haversineNm } from '../../domain/math/geo';
import { fetchWaveGrid, stepNear, waveHeightAt } from '../../world/data/seaGrid';

export interface OpenSea {
  readonly heightM: number;
  /** From the port to the middle of the cell. */
  readonly nm: number;
  readonly source: string;
}

/** The cells are 2.5 degrees wide, so the nearest one with sea in it can lie this far off. */
const REACH_NM = 180;

export function nearestSea(file: WaveGridFile, at: { lat: number; lon: number }, nowMs: number): Omit<OpenSea, 'source'> | null {
  const step = stepNear(file.steps.map((s) => s.valid_utc), nowMs);
  if (step === null) return null;
  let best: Omit<OpenSea, 'source'> | null = null;
  for (let i = -1; i <= 1; i += 1) {
    for (let j = -1; j <= 1; j += 1) {
      const lat = Math.round(at.lat / file.step_deg + i) * file.step_deg;
      const lon = Math.round(at.lon / file.step_deg + j) * file.step_deg;
      const heightM = waveHeightAt(file, step, lon, lat);
      const nm = haversineNm(at.lat, at.lon, lat, lon);
      // The model writes 0 for enclosed waters it does not compute; that is no calm sea.
      if (heightM !== null && heightM > 0 && nm <= REACH_NM && (!best || nm < best.nm)) best = { heightM, nm };
    }
  }
  return best;
}

export async function fetchOpenSea(at: { lat: number; lon: number }): Promise<OpenSea | null> {
  const grid = await fetchWaveGrid();
  const sea = grid.status === 'ok' ? nearestSea(grid.file, at, Date.now()) : null;
  return sea && grid.status === 'ok' ? { ...sea, source: grid.source.attribution } : null;
}
