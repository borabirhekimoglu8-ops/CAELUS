/**
 * Track D (prompt 13 §5) — keyless sea map layers behind the `sea_layers` flag.
 *
 * Every layer answers with the same envelope: where the data came from, under which licence,
 * when it was observed, how often the source is expected to refresh, and whether it is stale.
 * Staleness follows the same rule as the TrustDot (prompt 11 PR 3): data older than the source's
 * expected cadence is stale. A feed that fails degrades to `status: 'bilinmiyor'` with no data,
 * never to invented values.
 */

export type SeaLayerId = 'waves' | 'wind' | 'cyclones' | 'wrecks' | 'sentinel2' | 'stations';

export const SEA_LAYER_IDS: readonly SeaLayerId[] = ['waves', 'wind', 'cyclones', 'wrecks', 'sentinel2', 'stations'];

export interface SeaLayerSource {
  readonly id: SeaLayerId;
  readonly sourceLabel: string;
  readonly sourceUrl: string;
  readonly licence: string;
  /** Credit line the UI must show next to the layer. */
  readonly attribution: string;
  /** How often the upstream source refreshes; data older than this is stale. */
  readonly expectedCadenceS: number;
  /** True when the publisher is an official body (hydrographic office, agency, space programme). */
  readonly officialSource: boolean;
}

const HOUR = 3600;
const DAY = 24 * HOUR;

export const SEA_LAYER_SOURCES: Record<SeaLayerId, SeaLayerSource> = {
  waves: {
    id: 'waves',
    sourceLabel: 'NOAA WaveWatch III (GFS-Wave 0.25°) via Open-Meteo open data on AWS',
    sourceUrl: 'https://registry.opendata.aws/open-meteo/',
    licence: 'CC BY 4.0 (Open-Meteo data); NOAA model output is public domain',
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0), NOAA GFS-Wave',
    // GFS-Wave runs every 6 h; the grid build adds up to 3 h of delay.
    expectedCadenceS: 9 * HOUR,
    officialSource: true,
  },
  wind: {
    id: 'wind',
    sourceLabel: 'ECMWF IFS 0.25° open data via Open-Meteo open data on AWS',
    sourceUrl: 'https://registry.opendata.aws/open-meteo/',
    licence: 'CC BY 4.0 (ECMWF open data and Open-Meteo data)',
    attribution: 'Weather data by Open-Meteo.com (CC BY 4.0), ECMWF IFS open data (CC BY 4.0)',
    expectedCadenceS: 9 * HOUR,
    officialSource: true,
  },
  cyclones: {
    id: 'cyclones',
    sourceLabel: 'GDACS tropical cyclone alerts (European Commission JRC / UN OCHA)',
    sourceUrl: 'https://www.gdacs.org/',
    licence: 'GDACS terms of use; reuse under the European Commission copyright notice',
    attribution: 'Source: GDACS (European Commission, UN). Automated alerts, not for navigation decisions.',
    // GDACS refreshes a tropical cyclone on every advisory (about every 6 h).
    expectedCadenceS: 12 * HOUR,
    officialSource: true,
  },
  wrecks: {
    id: 'wrecks',
    sourceLabel: 'EMODnet Human Activities — worldwide shipwrecks (UKHO wrecks and obstructions)',
    sourceUrl: 'https://emodnet.ec.europa.eu/geonetwork/srv/api/records/108ef240-fa6e-4b83-8569-09b509e2959d',
    licence: 'CC BY 4.0 (EMODnet); UKHO source data under Open Government Licence v3',
    attribution: 'EMODnet Human Activities (CC BY 4.0); contains UKHO data © Crown copyright (OGL v3)',
    // The UKHO source is refreshed quarterly.
    expectedCadenceS: 100 * DAY,
    officialSource: true,
  },
  sentinel2: {
    id: 'sentinel2',
    sourceLabel: 'Copernicus Sentinel-2 L2A via Element 84 Earth Search STAC (AWS open data)',
    sourceUrl: 'https://earth-search.aws.element84.com/v1',
    licence: 'Copernicus Sentinel data, free and open (Sentinel data legal notice)',
    attribution: 'Contains modified Copernicus Sentinel data',
    // Sentinel-2 revisits a point every ~5 days with two satellites.
    expectedCadenceS: 6 * DAY,
    officialSource: true,
  },
  stations: {
    id: 'stations',
    sourceLabel: 'CAELUS Ağı receiving stations (public coverage map)',
    sourceUrl: '/api/v1/network/coverage',
    licence: 'CAELUS (station positions rounded to 0.1°, no operator identity)',
    attribution: 'CAELUS Ağı',
    expectedCadenceS: HOUR,
    officialSource: false,
  },
};

export type SeaLayerStatus = 'ok' | 'bilinmiyor';

export interface SeaLayerEnvelope<T> {
  readonly layer: SeaLayerId;
  readonly status: SeaLayerStatus;
  readonly source_label: string;
  readonly source_url: string;
  readonly licence: string;
  readonly attribution: string;
  readonly fetched_at_utc: string;
  /** When the source says the data was produced/observed; null when unknown. */
  readonly observed_utc: string | null;
  readonly expected_cadence_s: number;
  readonly stale: boolean;
  /** Why the layer is `bilinmiyor`, in plain words (never a stack trace). */
  readonly reason: string | null;
  readonly data: T | null;
}

/** Same rule as the TrustDot: older than the expected cadence (or unknown time) is stale. */
export function isOlderThanCadence(observedUtc: string | null, cadenceS: number, nowMs: number): boolean {
  if (!observedUtc) return true;
  const t = Date.parse(observedUtc);
  if (!Number.isFinite(t)) return true;
  return (nowMs - t) / 1000 > cadenceS;
}

export function okEnvelope<T>(layer: SeaLayerId, data: T, observedUtc: string | null, nowMs: number): SeaLayerEnvelope<T> {
  const src = SEA_LAYER_SOURCES[layer];
  return {
    layer,
    status: 'ok',
    source_label: src.sourceLabel,
    source_url: src.sourceUrl,
    licence: src.licence,
    attribution: src.attribution,
    fetched_at_utc: new Date(nowMs).toISOString(),
    observed_utc: observedUtc,
    expected_cadence_s: src.expectedCadenceS,
    stale: isOlderThanCadence(observedUtc, src.expectedCadenceS, nowMs),
    reason: null,
    data,
  };
}

export function unknownEnvelope(layer: SeaLayerId, reason: string, nowMs: number): SeaLayerEnvelope<never> {
  const src = SEA_LAYER_SOURCES[layer];
  return {
    layer,
    status: 'bilinmiyor',
    source_label: src.sourceLabel,
    source_url: src.sourceUrl,
    licence: src.licence,
    attribution: src.attribution,
    fetched_at_utc: new Date(nowMs).toISOString(),
    observed_utc: null,
    expected_cadence_s: src.expectedCadenceS,
    stale: true,
    reason,
    data: null,
  };
}

export interface Bbox {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}

/** Parses `bbox=south,west,north,east` and rejects boxes larger than `maxSpanDeg` on either side. */
export function parseBbox(raw: string | null, maxSpanDeg: number): Bbox | null {
  if (!raw) return null;
  const parts = raw.split(',').map((x) => Number(x.trim()));
  if (parts.length !== 4 || parts.some((x) => !Number.isFinite(x))) return null;
  const [south, west, north, east] = parts as [number, number, number, number];
  if (south < -90 || north > 90 || south >= north) return null;
  if (west < -180 || east > 180 || west >= east) return null;
  if (north - south > maxSpanDeg || east - west > maxSpanDeg) return null;
  return { south, west, north, east };
}
