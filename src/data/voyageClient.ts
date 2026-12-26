/**
 * Browser client for live sea state (`/api/v1/sea-state`) and voyage ETA (`/api/v1/voyage/eta`).
 */
import type { VoyageEtaResponse } from '../../functions/api/v1/voyage/eta';
import { estimateEta } from '../domain/voyage/eta';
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

/**
 * The endpoint measures along the coarse lane network, which can cut across a cape or an island. The
 * distance and the arrival time shown are worked out here again on the line that stays off the land,
 * the same one the route screens use. With no way over water there is no distance and no time.
 */
async function alongTheWater(answer: VoyageEtaResponse): Promise<VoyageEtaResponse> {
  const { position, destination, route } = answer;
  if (!position || !destination || !route) return answer;
  const { seaDistanceNmAsync } = await import('../routing/seaRouteWorkerBridge');
  const sea = await seaDistanceNmAsync([position.lon, position.lat], [destination.lon, destination.lat]);
  const eta = estimateEta({ distanceNm: sea?.distanceNm ?? null, speedKn: answer.speed.kn, fromUtc: answer.computedAtUtc });
  // The port's forecast was read for the endpoint's own arrival hour: keep it only while that still holds.
  const shiftH = Math.abs(Date.parse(eta.etaUtc ?? '') - Date.parse(answer.eta.etaUtc ?? '')) / 3_600_000;
  const arrival = eta.reason === answer.eta.reason && !(shiftH > 3) ? answer.arrival : { ...answer.arrival, reason: 'no_eta' as const, forecast: null };
  return {
    ...answer,
    arrival,
    route: sea && { ...route, distanceNm: sea.distanceNm, coordinates: sea.coordinates, method: 'sea-network', joinStartNm: 0, joinEndNm: 0 },
    eta,
  };
}

export async function fetchVoyageEta(url: string, signal?: AbortSignal): Promise<VoyageEtaResponse | null> {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    if (!r.ok) return null;
    const j = (await r.json()) as VoyageEtaResponse;
    return j.ok ? await alongTheWater(j) : null;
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
