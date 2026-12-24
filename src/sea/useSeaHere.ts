// Where the sea on screen is: the place the caller names, or else the roughest sea in the model's world
// grid at this hour. Without the grid the height stays unknown; nothing stands in for it.
import { useEffect, useState } from 'react';
import type { WaveGridFile } from '../domain/seaLayers/grid';
import { loadSameSea, nearestSea, type SameSea } from '../screens/port/openSea';
import { fetchWaveGrid, stepNear } from '../world/data/seaGrid';

export interface SeaPlace {
  lat: number;
  lon: number;
  name: string;
}

export interface SeaHere {
  /** The caller's place, or where the roughest sea is; null when neither is known. */
  place: { lat: number; lon: number } | null;
  /** Null for the roughest sea, which has no name. */
  name: string | null;
  roughest: boolean;
  waveM: number | null;
  /** Who computed the grid and for which time; null without a grid. */
  source: string | null;
  validUtc: string | null;
}

/** Folds any longitude into (-180, 180], so 0..360 model axes and dateline wraps read as chart longitudes. */
export function wrapLon(lon: number): number {
  const folded = ((((lon + 180) % 360) + 360) % 360) - 180;
  return folded <= -180 ? 180 : folded === 0 ? 0 : folded;
}

/** The highest wave of the whole grid at the model step nearest `nowMs`. */
export function roughestSea(file: WaveGridFile, nowMs: number): { lat: number; lon: number; waveM: number; validUtc: string } | null {
  const step = stepNear(file.steps.map((s) => s.valid_utc), nowMs);
  if (step === null) return null;
  const heights = file.steps[step]?.wave_height_m;
  if (!heights) return null;
  let at = -1;
  let waveM = 0;
  heights.forEach((h, i) => {
    if (h !== null && Number.isFinite(h) && h > waveM) {
      at = i;
      waveM = h;
    }
  });
  if (at < 0) return null;
  return {
    lat: file.lat_min + Math.floor(at / file.nlon) * file.step_deg,
    lon: wrapLon(file.lon_min + (at % file.nlon) * file.step_deg),
    waveM,
    validUtc: file.steps[step]!.valid_utc,
  };
}

/** A position as a chart writes it, such as 42.5°N 30°W. */
export function positionLabel(lat: number, lon: number): string {
  const part = (v: number, plus: string, minus: string) => {
    const rounded = Math.round(v * 10) / 10;
    return `${Math.abs(rounded)}°${rounded < 0 ? minus : plus}`;
  };
  return `${part(lat, 'N', 'S')} ${part(wrapLon(lon), 'E', 'W')}`;
}

export function seaHere(place: SeaPlace | null, file: WaveGridFile | null, source: string | null, nowMs: number, sameSea: SameSea | null): SeaHere {
  if (place && Number.isFinite(place.lat) && Number.isFinite(place.lon)) {
    const normalized = { lat: place.lat, lon: wrapLon(place.lon) };
    const cleanName = place.name.trim() || null;
    const sea = file && sameSea ? nearestSea(file, normalized, nowMs, sameSea) : null;
    const step = sea && file ? stepNear(file.steps.map((s) => s.valid_utc), nowMs) : null;
    const trimmedSource = source?.trim() || null;
    return {
      place: normalized,
      name: cleanName,
      roughest: false,
      waveM: sea?.heightM ?? null,
      source: sea ? trimmedSource : null,
      validUtc: step === null ? null : file!.steps[step]!.valid_utc,
    };
  }
  const rough = file ? roughestSea(file, nowMs) : null;
  const trimmedSource = source?.trim() || null;
  return {
    place: rough ? { lat: rough.lat, lon: rough.lon } : null,
    name: null,
    roughest: rough !== null,
    waveM: rough?.waveM ?? null,
    source: rough ? trimmedSource : null,
    validUtc: rough?.validUtc ?? null,
  };
}

export function useSeaHere(place: SeaPlace | null, timeMs?: number | null): SeaHere & { atMs: number | null } {
  const [grid, setGrid] = useState<{ file: WaveGridFile; source: string; atMs: number } | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void fetchWaveGrid(abort.signal).then((next) => {
      if (next.status === 'ok' && !abort.signal.aborted) setGrid({ file: next.file, source: next.source.attribution, atMs: Date.now() });
    });
    return () => abort.abort();
  }, []);
  const [sameSea, setSameSea] = useState<{ rule: SameSea } | null>(null);
  const named = place !== null;
  useEffect(() => {
    if (!named) return;
    let left = false;
    // Without the table the sea of the place cannot be told, so its wave stays unknown.
    loadSameSea().then(
      (rule) => {
        if (!left) setSameSea({ rule });
      },
      () => undefined
    );
    return () => {
      left = true;
    };
  }, [named]);
  const [openedMs] = useState(() => Date.now());
  const atMs = timeMs != null && Number.isFinite(timeMs) ? timeMs : (grid?.atMs ?? openedMs);
  const here = seaHere(place, grid?.file ?? null, grid?.source ?? null, atMs, sameSea?.rule ?? null);
  return { ...here, atMs: here.place ? atMs : null };
}
