/**
 * Browser client for live sea state (`/api/v1/sea-state`) and voyage ETA (`/api/v1/voyage/eta`).
 */
import type { VoyageEtaResponse } from '../../functions/api/v1/voyage/eta';
import type { SeaStateSample, WeatherEvidenceMeta } from '../domain/seaState/seaState';

export type { VoyageEtaResponse };

export interface SeaStateResponse {
  ok: boolean;
  lat: number;
  lon: number;
  current: SeaStateSample | null;
  hourly: SeaStateSample[];
  sources: string[];
  attribution?: string;
  evidence?: WeatherEvidenceMeta;
  fetchedAtUtc: string;
}

export function buildVoyageEtaUrl(p: {
  imo: string;
  toLat?: number | null;
  toLon?: number | null;
  unlocode?: string | null;
  fromLat?: string;
  fromLon?: string;
  sog?: string;
}): string {
  const q = new URLSearchParams({ imo: p.imo });
  if (p.toLat != null && p.toLon != null) {
    q.set('toLat', String(p.toLat));
    q.set('toLon', String(p.toLon));
  }
  if (p.unlocode) q.set('unlocode', p.unlocode);
  if (p.fromLat?.trim() && p.fromLon?.trim()) {
    q.set('fromLat', p.fromLat.trim());
    q.set('fromLon', p.fromLon.trim());
  }
  if (p.sog?.trim()) q.set('sog', p.sog.trim());
  return `/api/v1/voyage/eta?${q.toString()}`;
}

export async function fetchVoyageEta(url: string, signal?: AbortSignal): Promise<VoyageEtaResponse | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    if (!r.ok) return null;
    const j = (await r.json()) as VoyageEtaResponse;
    return j.ok ? j : null;
  } catch {
    return null;
  }
}

/** Sea state at a position; positions are rounded to 0.05° so nearby requests share the edge cache. */
export async function fetchSeaState(lat: number, lon: number, signal?: AbortSignal): Promise<SeaStateResponse | null> {
  const la = (Math.round(lat * 20) / 20).toFixed(2);
  const lo = (Math.round(lon * 20) / 20).toFixed(2);
  try {
    const r = await fetch(`/api/v1/sea-state?lat=${la}&lon=${lo}&hours=0`, { headers: { Accept: 'application/json' }, signal });
    if (!r.ok) return null;
    const j = (await r.json()) as SeaStateResponse;
    return j.ok ? j : null;
  } catch {
    return null;
  }
}

/** Sea state that drives a digital twin's motion, and where it was measured. */
export interface TwinSeaContext {
  sample: SeaStateSample;
  where: 'ship' | 'port';
  placeLabel: string;
  headingDeg: number | null;
  speedKn: number | null;
}
