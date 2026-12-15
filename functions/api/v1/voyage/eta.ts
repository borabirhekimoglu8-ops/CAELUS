/**
 * `GET /api/v1/voyage/eta?imo=9074729[&toLat=&toLon=&unlocode=][&fromLat=&fromLon=][&sog=]`
 *
 * Where the ship is now and when it reaches the chosen port:
 *  - position, speed, course and heading from the last AIS report (Digitraffic; Aegean/Marmara open
 *    AIS), with the AIS destination and the ETA the crew reported; `fromLat/fromLon` and `sog` let the
 *    user give a position or planned speed when AIS has none (tagged `manual`);
 *  - distance along the sea-lane network (src/domain/voyage/seaRoute.ts) and ETA = distance / speed;
 *  - live sea state at the ship, and the forecast at the port for the ETA hour (Open-Meteo, 8 days).
 * Anything that cannot be known is returned as null with the reason; nothing is guessed.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { verifyImoCheckDigit } from '../fleet/imo/[imo]/harvest-and-forge';
import { SeaRouter, type MarnetGraphData } from '../../../../src/domain/voyage/seaRoute';
import { estimateEta, type EtaEstimate } from '../../../../src/domain/voyage/eta';
import { sampleAt, type SeaStateSample } from '../../../../src/domain/seaState/seaState';
import marnet from '../../../../src/domain/voyage/marnetGraph.json';
import { fetchSeaStateSeries, findLivePosition, type LivePosition } from '../_sea_state_edge';

let router: SeaRouter | null = null;
function getRouter(): SeaRouter {
  router ??= new SeaRouter(marnet as MarnetGraphData);
  return router;
}

const num = (v: string | null, min: number, max: number): number | null => {
  if (v == null || v.trim() === '') return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= min && x <= max ? x : null;
};

/** Keeps every `step`-th route point (plus the ends) so the answer stays small. */
function thin(coords: Array<[number, number]>, max = 400): Array<[number, number]> {
  if (coords.length <= max) return coords;
  const step = Math.ceil(coords.length / max);
  const out = coords.filter((_, i) => i % step === 0);
  if (out[out.length - 1] !== coords[coords.length - 1]) out.push(coords[coords.length - 1]);
  return out;
}

export type SpeedSource = 'ais-sog' | 'manual' | 'none';
export type ArrivalWeatherReason = 'ok' | 'beyond_forecast' | 'no_eta' | 'no_port' | 'upstream_unavailable';

export interface VoyageEtaResponse {
  ok: boolean;
  error?: string;
  imo: number;
  position: LivePosition | null;
  positionAgeMinutes: number | null;
  voyage: { mmsi: number | null; name: string | null; destination: string | null; reportedEtaUtc: string | null };
  destination: { lat: number; lon: number; unlocode: string | null } | null;
  route: {
    distanceNm: number;
    method: 'sea-network' | 'great-circle';
    joinStartNm: number;
    joinEndNm: number;
    coordinates: Array<[number, number]>;
    passages: string[];
  } | null;
  speed: { kn: number | null; source: SpeedSource };
  eta: EtaEstimate;
  seaAtShip: SeaStateSample | null;
  arrival: { reason: ArrivalWeatherReason; forecast: SeaStateSample | null; portNow: SeaStateSample | null };
  sources: Array<{ id: string; url: string }>;
  computedAtUtc: string;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const check = verifyImoCheckDigit(String(q.get('imo') || ''));
  if (!check.valid) return jsonResponse({ ok: false, error: 'INVALID_IMO_CHECK_DIGIT' }, 422);
  const imo = check.imo;
  const now = new Date();
  const nowIso = now.toISOString();

  const toLat = num(q.get('toLat'), -90, 90);
  const toLon = num(q.get('toLon'), -180, 180);
  const unlocodeRaw = String(q.get('unlocode') || '').trim().toUpperCase();
  const destination = toLat != null && toLon != null ? { lat: toLat, lon: toLon, unlocode: /^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocodeRaw) ? unlocodeRaw : null } : null;
  const manualLat = num(q.get('fromLat'), -90, 90);
  const manualLon = num(q.get('fromLon'), -180, 180);
  const manualSog = num(q.get('sog'), 0, 60);

  const live = await findLivePosition(imo);
  let position = live.position;
  if (manualLat != null && manualLon != null) {
    position = { lat: manualLat, lon: manualLon, sogKn: null, cogDeg: null, headingDeg: null, reportedAtUtc: null, source: 'manual', sourceUrl: null };
  }
  const positionAgeMinutes =
    position?.reportedAtUtc != null ? Math.max(0, Math.round((now.getTime() - Date.parse(position.reportedAtUtc)) / 60_000)) : null;

  let route: VoyageEtaResponse['route'] = null;
  if (position && destination) {
    const r = getRouter().route(position, destination);
    if (r) route = { ...r, distanceNm: Number(r.distanceNm.toFixed(1)), joinStartNm: Number(r.joinStartNm.toFixed(1)), joinEndNm: Number(r.joinEndNm.toFixed(1)), coordinates: thin(r.coordinates) };
  }

  const speed: VoyageEtaResponse['speed'] =
    manualSog != null
      ? { kn: manualSog, source: 'manual' }
      : position?.sogKn != null
        ? { kn: position.sogKn, source: 'ais-sog' }
        : { kn: null, source: 'none' };

  const eta: EtaEstimate = !position
    ? { reason: 'no_position', etaUtc: null, hours: null }
    : estimateEta({ distanceNm: route?.distanceNm ?? null, speedKn: speed.kn, fromUtc: nowIso });

  const [shipSea, portSea] = await Promise.all([
    position ? fetchSeaStateSeries(position.lat, position.lon, { env: context.env }) : Promise.resolve(null),
    destination ? fetchSeaStateSeries(destination.lat, destination.lon, { env: context.env }) : Promise.resolve(null),
  ]);

  let arrival: VoyageEtaResponse['arrival'];
  if (!destination) arrival = { reason: 'no_port', forecast: null, portNow: null };
  else if (!portSea) arrival = { reason: 'upstream_unavailable', forecast: null, portNow: null };
  else if (!eta.etaUtc) arrival = { reason: 'no_eta', forecast: null, portNow: portSea.series.current };
  else {
    const f = sampleAt(portSea.series, eta.etaUtc);
    arrival = { reason: f ? 'ok' : 'beyond_forecast', forecast: f, portNow: portSea.series.current };
  }

  const sources: VoyageEtaResponse['sources'] = [];
  if (position?.sourceUrl) sources.push({ id: position.source, url: position.sourceUrl });
  if (live.voyage.mmsi && live.voyage.destination !== null)
    sources.push({ id: 'digitraffic-voyage', url: `https://meri.digitraffic.fi/api/ais/v1/vessels/${live.voyage.mmsi}` });
  if (route?.method === 'sea-network') sources.push({ id: 'eurostat-marnet', url: 'https://github.com/eurostat/searoute' });
  for (const s of [shipSea, portSea]) if (s) for (const u of s.sources) sources.push({ id: 'open-meteo', url: u });

  const body: VoyageEtaResponse = {
    ok: true,
    imo,
    position,
    positionAgeMinutes,
    voyage: {
      mmsi: live.voyage.mmsi,
      name: live.voyage.name,
      destination: live.voyage.destination,
      reportedEtaUtc: live.voyage.reportedEtaUtc,
    },
    destination,
    route,
    speed,
    eta,
    seaAtShip: shipSea?.series.current ?? null,
    arrival,
    sources,
    computedAtUtc: nowIso,
  };
  return jsonResponse(body, 200, { 'Cache-Control': 'public, max-age=60, s-maxage=60' });
}
