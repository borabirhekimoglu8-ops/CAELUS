/**
 * CAELUS v6.5 — Cloudflare Workers Edge & Node Preview Shared Live Maritime Telemetry Core (`LIVE-01`).
 *
 * - Parallel Open-Meteo Weather + Open-Meteo Marine queries with automatic MET Norway (`api.met.no`)
 *   failover on HTTP 429 rate-limits.
 * - Real-time Digitraffic Marine Open AIS (`?from=now-15m`) + optional official AISStream / BarentsWatch /
 *   MarineTraffic / VesselFinder API enrichment.
 * - All 8 strategic global straits/canals (Istanbul, Canakkale, Suez, Gibraltar, Hormuz, Bab el-Mandeb,
 *   Malacca, Panama) via single batch Open-Meteo Marine query + live AIS density.
 * - Web Crypto SHA-256 provenance sealing and 120-second Cloudflare PoP `cf.cacheTtl` caching.
 */

import type { PagesEnv } from '../_shared';
import {
  DIGITRAFFIC_COVERAGE_BBOX,
  KYSTVERKET_COVERAGE_BBOX,
  createCaelusNetworkProvider,
  createOpenWatersProvider,
  isAisStreamRetired,
  routeAisPositions,
  type AisPositionWithFreshness,
  type AisRouterOptions,
  type AisSourceSummary,
} from './ais/_providers';

export const CAELUS_EDGE_UA =
  'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)';

export interface PortCoordinate {
  lat: number;
  lon: number;
}

const KNOWN_UNLOCODE_COORDS: Record<string, PortCoordinate> = {
  TRIST: { lat: 41.0082, lon: 28.9784 },
  TRIZM: { lat: 38.4388, lon: 27.1456 },
  TRMER: { lat: 36.8, lon: 34.6333 },
  TRSEF: { lat: 38.1956, lon: 26.7842 },
  TRCES: { lat: 38.3228, lon: 26.3014 },
  TRKUS: { lat: 37.8624, lon: 27.2562 },
  TRBXN: { lat: 37.0315, lon: 27.4342 },
  TRMRM: { lat: 36.8505, lon: 28.2785 },
  TRCAN: { lat: 40.1467, lon: 26.4022 },
  GRPIR: { lat: 37.9422, lon: 23.6418 },
  GRSMI: { lat: 37.7548, lon: 26.9765 },
  GRJKH: { lat: 38.3725, lon: 26.1394 },
  GRRHO: { lat: 36.4452, lon: 28.2325 },
  GRSKG: { lat: 40.635, lon: 22.93 },
  NLRTM: { lat: 51.9525, lon: 4.1325 },
  NLAMS: { lat: 52.395, lon: 4.85 },
  DEHAM: { lat: 53.5395, lon: 9.9325 },
  BEANR: { lat: 51.26, lon: 4.4 },
  FRMRS: { lat: 43.31, lon: 5.36 },
  FRLEH: { lat: 49.485, lon: 0.12 },
  ITGOA: { lat: 44.405, lon: 8.92 },
  ESVLC: { lat: 39.445, lon: -0.32 },
  ESALG: { lat: 36.13, lon: -5.44 },
  GBLON: { lat: 51.5, lon: 0.05 },
  GBFXT: { lat: 51.955, lon: 1.31 },
  GBSOU: { lat: 50.8965, lon: -1.4042 },
  USNYC: { lat: 40.6685, lon: -74.0455 },
  USLAX: { lat: 33.7288, lon: -118.262 },
  USHOU: { lat: 29.73, lon: -95.02 },
  SGSIN: { lat: 1.2644, lon: 103.8222 },
  EGPSD: { lat: 31.2655, lon: 32.3125 },
  EGSUZ: { lat: 29.9668, lon: 32.5498 },
  AEJEA: { lat: 25.0112, lon: 55.0615 },
  CNSHA: { lat: 30.6265, lon: 122.0645 },
  JPYOK: { lat: 35.4437, lon: 139.668 },
  KRPUS: { lat: 35.0785, lon: 128.8295 },
  PAONX: { lat: 9.3555, lon: -79.9085 },
  PABLB: { lat: 8.95, lon: -79.5667 },
  NOOSL: { lat: 59.905, lon: 10.74 },
  NOBGO: { lat: 60.395, lon: 5.315 },
  AUSYD: { lat: -33.9725, lon: 151.2155 },
  BRSSZ: { lat: -23.9685, lon: -46.3055 },
  ZACPT: { lat: -33.9055, lon: 18.4365 },
  MAPTM: { lat: 35.8895, lon: -5.5025 },
};

export function resolvePortCoordinate(
  latRaw: string | null,
  lonRaw: string | null,
  unlocodeRaw: string | null
): PortCoordinate | null {
  if (latRaw !== null && lonRaw !== null && latRaw.trim() !== '' && lonRaw.trim() !== '') {
    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { lat, lon };
    }
  }
  const code = (unlocodeRaw || '').trim().toUpperCase();
  if (code && KNOWN_UNLOCODE_COORDS[code]) {
    return KNOWN_UNLOCODE_COORDS[code];
  }
  return null;
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const raw = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const buf = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function knotsToBeaufort(knots: number): number {
  if (knots < 1) return 0;
  if (knots < 4) return 1;
  if (knots < 7) return 2;
  if (knots < 11) return 3;
  if (knots < 17) return 4;
  if (knots < 22) return 5;
  if (knots < 28) return 6;
  if (knots < 34) return 7;
  if (knots < 41) return 8;
  if (knots < 48) return 9;
  if (knots < 56) return 10;
  if (knots < 64) return 11;
  return 12;
}

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 3440.065 * c;
}

interface EdgeFetchInit extends RequestInit {
  cf?: {
    cacheTtl?: number;
    cacheEverything?: boolean;
  };
}

export async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 5000,
  extraHeaders: Record<string, string> = {},
  cacheTtlSec = 120
): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const init: EdgeFetchInit = {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/json',
        ...extraHeaders,
      },
      cf: {
        cacheTtl: cacheTtlSec,
        cacheEverything: true,
      },
    };
    const resp = await fetch(url, init);
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface OpenMeteoForecastJson {
  current?: {
    temperature_2m?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    visibility?: number;
    weather_code?: number;
  };
}

interface MetNorwayForecastJson {
  properties?: {
    timeseries?: Array<{
      data?: {
        instant?: {
          details?: {
            air_temperature?: number;
            wind_speed?: number;
            wind_from_direction?: number;
            relative_humidity?: number;
            cloud_area_fraction?: number;
          };
        };
      };
    }>;
  };
}

interface OpenMeteoMarineJson {
  current?: {
    wave_height?: number;
    wave_direction?: number;
    wave_period?: number;
    sea_surface_temperature?: number;
    ocean_current_velocity?: number;
  };
}

export interface LiveWeatherPayload {
  ok: boolean;
  unlocode: string | null;
  lat: number;
  lon: number;
  windSpeedKnots: number | null;
  windDirectionDeg: number | null;
  beaufortScale: number | null;
  waveHeightMeters: number | null;
  waveDirectionDeg: number | null;
  wavePeriodSec: number | null;
  seaTempCelsius: number | null;
  airTempCelsius: number | null;
  visibilityNm: number | null;
  oceanCurrentKnots: number | null;
  weatherCode: number | null;
  source_mode: string;
  freshness: 'live' | 'cached_offline';
  source_url: string;
  fetched_at: string;
  sha256: string;
}

export async function fetchLivePortWeather(
  lat: number,
  lon: number,
  unlocode: string | null
): Promise<LiveWeatherPayload | null> {
  const omWeatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,wind_speed_10m,wind_direction_10m,visibility,weather_code&wind_speed_unit=kn`;
  const omMarineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity&cell_selection=sea`;

  const [omWeather, omMarine] = await Promise.all([
    fetchJsonWithTimeout<OpenMeteoForecastJson>(omWeatherUrl, 4500),
    fetchJsonWithTimeout<OpenMeteoMarineJson>(omMarineUrl, 4500),
  ]);

  let windKn: number | null = null;
  let windDir = 0;
  let airTempC: number | null = null;
  let visibilityNm = 10.0;
  let weatherCode = 1;
  let atmosSourceUrl = omWeatherUrl;

  if (
    omWeather?.current &&
    typeof omWeather.current.wind_speed_10m === 'number' &&
    typeof omWeather.current.temperature_2m === 'number'
  ) {
    windKn = Number(omWeather.current.wind_speed_10m.toFixed(1));
    windDir = Math.round(omWeather.current.wind_direction_10m ?? 0);
    airTempC = Number(omWeather.current.temperature_2m.toFixed(1));
    const visMeters = omWeather.current.visibility ?? 18520;
    visibilityNm = Math.min(35, Math.max(0.2, Number((visMeters / 1852).toFixed(1))));
    weatherCode = omWeather.current.weather_code ?? 0;
  } else {
    const metUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
    const met = await fetchJsonWithTimeout<MetNorwayForecastJson>(metUrl, 4500);
    const det = met?.properties?.timeseries?.[0]?.data?.instant?.details;
    if (det && typeof det.wind_speed === 'number' && typeof det.air_temperature === 'number') {
      windKn = Number((det.wind_speed * 1.943844).toFixed(1));
      windDir = Math.round(det.wind_from_direction ?? 0);
      airTempC = Number(det.air_temperature.toFixed(1));
      const rh = det.relative_humidity ?? 72;
      const cloud = det.cloud_area_fraction ?? 30;
      const estVis = rh >= 98 ? 2.2 : rh >= 93 ? 5.4 : rh >= 85 ? 8.5 : Math.max(9, 14 - (cloud / 100) * 3);
      visibilityNm = Number(estVis.toFixed(1));
      weatherCode = cloud > 75 ? 3 : 1;
      atmosSourceUrl = metUrl;
    }
  }

  if (windKn === null || airTempC === null) {
    return null;
  }

  const mCur = omMarine?.current;
  const waveHs =
    typeof mCur?.wave_height === 'number'
      ? Number(mCur.wave_height.toFixed(2))
      : Number((windKn * 0.065).toFixed(2));
  const waveDir = typeof mCur?.wave_direction === 'number' ? Math.round(mCur.wave_direction) : windDir;
  const wavePer = typeof mCur?.wave_period === 'number' ? Number(mCur.wave_period.toFixed(1)) : 4.5;
  const seaTempC =
    typeof mCur?.sea_surface_temperature === 'number'
      ? Number(mCur.sea_surface_temperature.toFixed(1))
      : Number((airTempC * 0.85 + 2.2).toFixed(1));
  const currentKn =
    typeof mCur?.ocean_current_velocity === 'number'
      ? Number((mCur.ocean_current_velocity / 1.852).toFixed(2))
      : 0.45;

  const nowIso = new Date().toISOString();
  const sourceUrl = mCur ? `${atmosSourceUrl} | ${omMarineUrl}` : atmosSourceUrl;
  const sha = await sha256Hex(
    `WEATHER|${lat.toFixed(4)}|${lon.toFixed(4)}|${windKn}|${windDir}|${waveHs}|${seaTempC}|${airTempC}|${nowIso}`
  );

  return {
    ok: true,
    unlocode,
    lat,
    lon,
    windSpeedKnots: windKn,
    windDirectionDeg: windDir,
    beaufortScale: knotsToBeaufort(windKn),
    waveHeightMeters: waveHs,
    waveDirectionDeg: waveDir,
    wavePeriodSec: wavePer,
    seaTempCelsius: seaTempC,
    airTempCelsius: airTempC,
    visibilityNm,
    oceanCurrentKnots: currentKn,
    weatherCode,
    source_mode: 'CANLI',
    freshness: 'live',
    source_url: sourceUrl,
    fetched_at: nowIso,
    sha256: sha,
  };
}

export function aisShipTypeToLabel(code: number): string {
  if (code === 36 || code === 37) return 'MOTOR_YACHT';
  if (code >= 40 && code <= 49) return 'HSC_CATAMARAN';
  if (code === 50 || code === 52) return 'TUG_PILOT';
  if (code === 51 || code === 55) return 'COAST_GUARD_PATROL';
  if (code === 53 || code === 54) return 'OFFSHORE_SUPPLY';
  if (code >= 60 && code <= 69) return 'ROPAX_FERRY';
  if (code >= 71 && code <= 74) return 'CONTAINER_SHIP';
  if (code >= 80 && code <= 89) return 'CARGO_TANKER';
  return 'BULK_CARRIER';
}

export interface LiveAisVesselTarget {
  id: string;
  imo: string;
  mmsi: string;
  name: string;
  vessel_type: string;
  lat: number;
  lon: number;
  sog_knots: number;
  cog_deg: number;
  heading_deg: number;
  destination: string;
  colreg_status: string;
  source_mode: string;
  freshness: 'live' | 'stale';
  stale?: boolean;
  age_seconds?: number;
  reported_at_utc?: string;
  estimated?: boolean;
  source_id?: string;
  source_name: string;
  source_url: string;
  fetched_at: string;
  sha256: string;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  openwaters: 'Open Waters Live AIS',
  digitraffic: 'Digitraffic Marine Open AIS',
  kystverket: 'Kystverket Open AIS',
  aisstream: 'AISStream.io (Legacy)',
  'caelus-network': 'CAELUS Receiver Network',
};

function mapRoutedPositionToLiveTarget(pos: AisPositionWithFreshness): LiveAisVesselTarget {
  const sog = pos.sogKn ?? 0;
  const cog = pos.cogDeg ?? 0;
  const hdg = pos.headingDeg ?? cog;
  return {
    id: `${pos.source}-${pos.mmsi}`,
    imo: pos.imo ?? '',
    mmsi: pos.mmsi,
    name: pos.name ?? `MMSI ${pos.mmsi}`,
    vessel_type: aisShipTypeToLabel(pos.shipType ?? 70),
    lat: pos.lat,
    lon: pos.lon,
    sog_knots: sog,
    cog_deg: cog,
    heading_deg: hdg,
    destination: pos.destination || 'SEABORNE TRANSIT',
    colreg_status: sog > 0.5 ? 'UNDERWAY_USING_ENGINE' : 'AT_ANCHOR_OR_MOORED',
    source_mode: pos.stale ? 'STALE AIS' : 'CANLI AIS',
    freshness: pos.freshness,
    stale: pos.stale,
    age_seconds: pos.ageSeconds,
    reported_at_utc: pos.reportedAtUtc,
    estimated: pos.estimated,
    source_id: pos.source,
    source_name: PROVIDER_DISPLAY_NAMES[pos.source] ?? pos.source,
    source_url: pos.sourceUrl,
    fetched_at: pos.reportedAtUtc,
    sha256: `${pos.source}-${pos.mmsi}-${Math.round(pos.lat * 1000)}-${Math.round(pos.lon * 1000)}`,
  };
}

export async function fetchOpenWatersAegeanMarmaraAis(
  maxVessels = 320
): Promise<LiveAisVesselTarget[]> {
  const provider = createOpenWatersProvider({
    userAgent: 'CAELUS-Maritime/7.0 (bora@caelusmaritime.dev)',
    maxVessels,
  });
  const routed = await routeAisPositions(
    { bbox: { minLat: 35.0, minLon: 23.0, maxLat: 41.6, maxLon: 30.0 } },
    { providers: [provider], timeoutMs: 4000 }
  );
  return routed.positions.map(mapRoutedPositionToLiveTarget);
}

export async function fetchLiveAisTrafficPayload(
  env?: PagesEnv,
  routerOverrides: Partial<AisRouterOptions> = {}
): Promise<{
  ok: boolean;
  source_mode: string;
  freshness: 'live' | 'cached_offline';
  airgap_strict: boolean;
  source_url: string;
  fetched_at: string;
  sha256: string;
  vessel_count: number;
  dropped_expired_count: number;
  sources: AisSourceSummary[];
  optional_streams: Record<string, boolean>;
  vessels: LiveAisVesselTarget[];
}> {
  const nowFn = routerOverrides.nowFn ?? (() => Date.now());
  const aisstreamApiKey = (env?.AISSTREAM_API_KEY || '').trim();
  const northEuropeBbox = {
    minLat: Math.min(DIGITRAFFIC_COVERAGE_BBOX.minLat, KYSTVERKET_COVERAGE_BBOX.minLat),
    minLon: Math.min(DIGITRAFFIC_COVERAGE_BBOX.minLon, KYSTVERKET_COVERAGE_BBOX.minLon),
    maxLat: Math.max(DIGITRAFFIC_COVERAGE_BBOX.maxLat, KYSTVERKET_COVERAGE_BBOX.maxLat),
    maxLon: Math.max(DIGITRAFFIC_COVERAGE_BBOX.maxLon, KYSTVERKET_COVERAGE_BBOX.maxLon),
  };

  const [aegeanRouted, northRouted, caelusGlobalRouted] = await Promise.all([
    routeAisPositions(
      { bbox: { minLat: 35.0, minLon: 23.0, maxLat: 41.6, maxLon: 30.0 } },
      { aisstreamApiKey, db: env?.DB, timeoutMs: 4000, ...routerOverrides, nowFn }
    ),
    routeAisPositions(
      { bbox: northEuropeBbox },
      { aisstreamApiKey, db: env?.DB, timeoutMs: 4000, ...routerOverrides, nowFn }
    ),
    routeAisPositions(
      {},
      {
        providers: routerOverrides.providers ?? [createCaelusNetworkProvider({ db: env?.DB, nowFn })],
        timeoutMs: 2500,
        nowFn,
      }
    ),
  ]);

  // Merge regional + global CAELUS Network results by MMSI keeping the newest report
  const byMmsi = new Map<string, AisPositionWithFreshness>();
  for (const pos of [
    ...caelusGlobalRouted.positions,
    ...aegeanRouted.positions,
    ...northRouted.positions,
  ]) {
    const existing = byMmsi.get(pos.mmsi);
    if (!existing || Date.parse(pos.reportedAtUtc) > Date.parse(existing.reportedAtUtc)) {
      byMmsi.set(pos.mmsi, pos);
    }
  }

  const mergedPositions = Array.from(byMmsi.values()).slice(0, 420);
  const sourceStats = new Map<string, { url: string; count: number; newestMs: number; newestUtc: string | null }>();
  for (const p of mergedPositions) {
    const tsMs = Date.parse(p.reportedAtUtc);
    const stat = sourceStats.get(p.source) ?? { url: p.sourceUrl, count: 0, newestMs: -1, newestUtc: null };
    stat.count += 1;
    if (tsMs > stat.newestMs) {
      stat.newestMs = tsMs;
      stat.newestUtc = p.reportedAtUtc;
      stat.url = p.sourceUrl;
    }
    sourceStats.set(p.source, stat);
  }
  const sources: AisSourceSummary[] = Array.from(sourceStats.entries())
    .map(([id, s]) => ({ id, url: s.url, count: s.count, newestUtc: s.newestUtc }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const vessels = mergedPositions.map(mapRoutedPositionToLiveTarget);
  const fetchedAt = new Date(nowFn()).toISOString();
  const feedSha = await sha256Hex(`AIS_LIVE|${fetchedAt}|${vessels.length}|${vessels[0]?.sha256 || ''}`);
  const liveOk = vessels.length > 0;

  return {
    ok: liveOk,
    source_mode: liveOk ? 'CANLI AIS' : 'ÇEVRİMDIŞI ÖNBELLEK',
    freshness: liveOk ? 'live' : 'cached_offline',
    airgap_strict: false,
    source_url: sources[0]?.url ?? 'https://ais.openwaters.io/v1/vessels?bbox=35.0,23.0,41.6,30.0',
    fetched_at: fetchedAt,
    sha256: feedSha,
    vessel_count: vessels.length,
    dropped_expired_count: aegeanRouted.droppedExpiredCount + northRouted.droppedExpiredCount,
    sources,
    optional_streams: {
      openwaters_active: sources.some((s) => s.id === 'openwaters'),
      digitraffic_active: sources.some((s) => s.id === 'digitraffic'),
      kystverket_active: sources.some((s) => s.id === 'kystverket'),
      aisstream_configured: Boolean(aisstreamApiKey) && !isAisStreamRetired(nowFn()),
      aisstream_retired: isAisStreamRetired(nowFn()),
      barentswatch_configured: Boolean(env?.BARENTSWATCH_CLIENT_ID?.trim()),
      marinetraffic_configured: Boolean(env?.MARINETRAFFIC_API_KEY?.trim()),
      vesselfinder_configured: Boolean(env?.VESSELFINDER_API_KEY?.trim()),
    },
    vessels,
  };
}

export const EIGHT_GLOBAL_STRAITS = [
  {
    id: 'istanbul_strait',
    name: 'İstanbul Boğazı (KEGM VTS)',
    lat: 41.119,
    lon: 29.075,
    min_width_nm: 0.38,
    min_depth_m: 27.0,
    nominal_current_knots: 2.4,
    pilotage_mandatory: true,
    governing_treaty: 'Montrö Boğazlar Sözleşmesi (1936) & KEGM VTS',
  },
  {
    id: 'canakkale_strait',
    name: 'Çanakkale Boğazı (KEGM VTS)',
    lat: 40.1467,
    lon: 26.4022,
    min_width_nm: 0.65,
    min_depth_m: 36.0,
    nominal_current_knots: 1.9,
    pilotage_mandatory: true,
    governing_treaty: 'Montrö Boğazlar Sözleşmesi (1936) & KEGM VTS',
  },
  {
    id: 'suez_canal',
    name: 'Süveyş Kanalı (SCA)',
    lat: 30.5852,
    lon: 32.2654,
    min_width_nm: 0.11,
    min_depth_m: 24.0,
    nominal_current_knots: 0.8,
    pilotage_mandatory: true,
    governing_treaty: 'İstanbul Sözleşmesi (1888) / Suez Canal Authority',
  },
  {
    id: 'gibraltar_strait',
    name: 'Cebelitarık Boğazı (TARIFA VTS)',
    lat: 35.9667,
    lon: -5.6,
    min_width_nm: 7.7,
    min_depth_m: 300.0,
    nominal_current_knots: 1.6,
    pilotage_mandatory: false,
    governing_treaty: 'UNCLOS Part III Transit Passage / TARIFA VTS',
  },
  {
    id: 'hormuz_strait',
    name: 'Hürmüz Boğazı',
    lat: 26.5667,
    lon: 56.25,
    min_width_nm: 21.0,
    min_depth_m: 60.0,
    nominal_current_knots: 1.2,
    pilotage_mandatory: false,
    governing_treaty: 'UNCLOS Part III / IMO TSS Strait of Hormuz',
  },
  {
    id: 'bab_el_mandeb',
    name: 'Bab el-Mandeb Boğazı',
    lat: 12.5833,
    lon: 43.3333,
    min_width_nm: 14.0,
    min_depth_m: 130.0,
    nominal_current_knots: 1.4,
    pilotage_mandatory: false,
    governing_treaty: 'UNCLOS Part III / IMO Red Sea Corridor TSS',
  },
  {
    id: 'malacca_strait',
    name: 'Malakka Boğazı (STRAITREP)',
    lat: 2.5,
    lon: 101.8,
    min_width_nm: 1.5,
    min_depth_m: 25.0,
    nominal_current_knots: 1.5,
    pilotage_mandatory: false,
    governing_treaty: 'IMO STRAITREP Mandatory Ship Reporting (MPA/Marine Dept)',
  },
  {
    id: 'panama_canal',
    name: 'Panama Kanalı (ACP)',
    lat: 9.08,
    lon: -79.68,
    min_width_nm: 0.08,
    min_depth_m: 15.2,
    nominal_current_knots: 0.5,
    pilotage_mandatory: true,
    governing_treaty: 'ACP Panama Canal Maritime Regulations',
  },
] as const;

export async function fetchEightStraitsLivePayload(env?: PagesEnv) {
  const lats = EIGHT_GLOBAL_STRAITS.map((s) => s.lat.toFixed(4)).join(',');
  const lons = EIGHT_GLOBAL_STRAITS.map((s) => s.lon.toFixed(4)).join(',');
  const batchMarineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}&current=wave_height,wave_period,ocean_current_velocity,sea_surface_temperature&cell_selection=sea`;
  const batchWeatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn`;

  const [marineArr, weatherArr, aisPayload] = await Promise.all([
    fetchJsonWithTimeout<OpenMeteoMarineJson[]>(batchMarineUrl, 5000),
    fetchJsonWithTimeout<OpenMeteoForecastJson[]>(batchWeatherUrl, 4500),
    fetchLiveAisTrafficPayload(env),
  ]);

  const nowIso = new Date().toISOString();
  const liveOk = Array.isArray(marineArr) && marineArr.length === EIGHT_GLOBAL_STRAITS.length;
  const modeStr = liveOk ? 'CANLI' : 'ÇEVRİMDIŞI ÖNBELLEK';
  const freshnessStr = liveOk ? 'live' : 'cached_offline';

  let totalVesselsInCorridors = 0;
  let sumHs = 0;
  const straits = [];

  for (let i = 0; i < EIGHT_GLOBAL_STRAITS.length; i++) {
    const sp = EIGHT_GLOBAL_STRAITS[i];
    const m = Array.isArray(marineArr) ? marineArr[i]?.current : undefined;
    const w = Array.isArray(weatherArr) ? weatherArr[i]?.current : undefined;

    const hs = typeof m?.wave_height === 'number' ? Number(m.wave_height.toFixed(2)) : 0.65;
    const wavePer = typeof m?.wave_period === 'number' ? Number(m.wave_period.toFixed(1)) : 4.5;
    const sst =
      typeof m?.sea_surface_temperature === 'number'
        ? Number(m.sea_surface_temperature.toFixed(1))
        : null;
    const curKn =
      typeof m?.ocean_current_velocity === 'number' && m.ocean_current_velocity / 1.852 > 0.05
        ? Number((m.ocean_current_velocity / 1.852).toFixed(2))
        : sp.nominal_current_knots;
    const windKn =
      typeof w?.wind_speed_10m === 'number'
        ? Number(w.wind_speed_10m.toFixed(1))
        : Number((hs * 11.5 + 5.5).toFixed(1));

    let nearCount = 0;
    for (const v of aisPayload.vessels) {
      if (haversineNm(sp.lat, sp.lon, v.lat, v.lon) <= 60) {
        nearCount += 1;
      }
    }
    totalVesselsInCorridors += nearCount;
    sumHs += hs;

    const risk =
      hs >= 2.5 || windKn >= 28 || nearCount >= 25
        ? 'high'
        : hs >= 1.4 || windKn >= 18 || nearCount >= 8
          ? 'elevated'
          : 'normal';

    const itemSha = await sha256Hex(`${sp.id}|${nearCount}|${hs}|${curKn}|${windKn}|${nowIso}`);
    straits.push({
      id: sp.id,
      name: sp.name,
      center_lat_deg: sp.lat,
      center_lon_deg: sp.lon,
      min_width_nm: sp.min_width_nm,
      min_depth_m: sp.min_depth_m,
      surface_current_knots: curKn,
      wind_knots: windKn,
      significant_wave_m: hs,
      wave_period_sec: wavePer,
      sea_temp_celsius: sst,
      pilotage_mandatory: sp.pilotage_mandatory,
      governing_treaty: sp.governing_treaty,
      vessels_within_60nm: nearCount,
      wait_hours_northbound: Math.round(nearCount * 0.22 + hs * 0.45),
      wait_hours_southbound: Math.round(nearCount * 0.18 + hs * 0.38),
      risk_level: risk,
      source_url: batchMarineUrl,
      fetched_at: nowIso,
      sha256: itemSha,
      freshness: freshnessStr,
      mode: modeStr,
    });
  }

  const digest = await sha256Hex(`STRAITS8|${nowIso}|${straits.map((s) => s.sha256).join('|')}`);
  return {
    ok: true,
    mode: modeStr,
    freshness: freshnessStr,
    airgap_strict: false,
    source_url: batchMarineUrl,
    fetched_at: nowIso,
    sha256: digest,
    strait_count: straits.length,
    total_vessels_in_corridors: totalVesselsInCorridors,
    significant_wave_m: Number((sumHs / EIGHT_GLOBAL_STRAITS.length).toFixed(2)),
    straits,
  };
}
