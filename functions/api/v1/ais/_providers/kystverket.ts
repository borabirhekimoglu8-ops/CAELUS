/**
 * Norwegian Coastal Administration (Kystverket) Open AIS Provider via Kystdatahuset.
 *
 * Endpoint: `https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson`
 * Authentication: Keyless (anonymous open-data GeoJSON endpoint; excludes fishing < 15 m and
 * recreational < 45 m per Kystverket open-data rules).
 * Licence: Norwegian Licence for Open Government Data (NLOD).
 */

import {
  bboxesIntersect,
  cleanCogDeg,
  cleanHeadingDeg,
  cleanImo,
  cleanMmsi,
  cleanSogKn,
  isPointInBBox,
  normalizeUtcTimestamp,
  type AisPosition,
  type AisProvider,
  type AisQuery,
  type BBox,
} from './types';

export const KYSTVERKET_REALTIME_URL = 'https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson';

export const KYSTVERKET_COVERAGE_BBOX: BBox = {
  minLat: 56.0,
  maxLat: 82.0,
  minLon: -10.0,
  maxLon: 36.0,
};

interface KystverketFeature {
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
  properties?: {
    mmsi?: number | string;
    imo?: number | string;
    ship_name?: string;
    speed?: number;
    cog?: number;
    true_heading?: number;
    status?: number;
    ship_type?: number;
    destination?: string;
    length?: number;
    breadth?: number;
    draught?: number;
    date_time_utc?: string;
  };
}

interface KystverketCollection {
  features?: KystverketFeature[];
}

export interface KystverketProviderOptions {
  fetchFn?: typeof fetch;
  maxVessels?: number;
}

function extractLatestLonLat(geom: KystverketFeature['geometry']): [number, number] | null {
  if (!geom || !Array.isArray(geom.coordinates)) return null;
  if (geom.type === 'Point' && geom.coordinates.length >= 2) {
    const lon = Number(geom.coordinates[0]);
    const lat = Number(geom.coordinates[1]);
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lon, lat] : null;
  }
  if (geom.type === 'LineString' && geom.coordinates.length >= 1) {
    const last = geom.coordinates[geom.coordinates.length - 1];
    if (Array.isArray(last) && last.length >= 2) {
      const lon = Number(last[0]);
      const lat = Number(last[1]);
      return Number.isFinite(lat) && Number.isFinite(lon) ? [lon, lat] : null;
    }
  }
  return null;
}

export function createKystverketProvider(options: KystverketProviderOptions = {}): AisProvider {
  const fetchFn = options.fetchFn ?? fetch;
  const maxVessels = options.maxVessels ?? 300;

  return {
    id: 'kystverket',
    covers(bbox: BBox): boolean {
      return bboxesIntersect(bbox, KYSTVERKET_COVERAGE_BBOX);
    },
    async fetchPositions(q: AisQuery, signal: AbortSignal): Promise<AisPosition[]> {
      const resp = await fetchFn(KYSTVERKET_REALTIME_URL, {
        method: 'GET',
        signal,
        headers: {
          'User-Agent': 'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) return [];

      const fc = (await resp.json()) as KystverketCollection | null;
      if (!Array.isArray(fc?.features) || fc.features.length === 0) return [];

      const mmsiFilter = q.mmsi && q.mmsi.length > 0 ? new Set(q.mmsi.map((m) => m.replace(/\D/g, ''))) : null;
      const out: AisPosition[] = [];

      for (const f of fc.features) {
        if (out.length >= maxVessels) break;
        const p = f.properties ?? {};
        const mmsi = cleanMmsi(p.mmsi);
        if (!mmsi) continue;
        if (mmsiFilter && !mmsiFilter.has(mmsi)) continue;

        const pt = extractLatestLonLat(f.geometry);
        if (!pt) continue;
        const [lon, lat] = pt;
        if (q.bbox && !isPointInBBox(lat, lon, q.bbox)) continue;

        const reportedAtUtc = normalizeUtcTimestamp(p.date_time_utc);
        if (!reportedAtUtc) continue;

        const navRaw = Number(p.status);
        const shipTypeRaw = Number(p.ship_type);
        const rawName = String(p.ship_name ?? '').trim();
        const dest = String(p.destination ?? '').trim();

        out.push({
          mmsi,
          imo: cleanImo(p.imo),
          name: rawName || null,
          lat,
          lon,
          sogKn: cleanSogKn(p.speed),
          cogDeg: cleanCogDeg(p.cog),
          headingDeg: cleanHeadingDeg(p.true_heading),
          navStatus: Number.isFinite(navRaw) && navRaw >= 0 && navRaw <= 15 ? Math.round(navRaw) : null,
          shipType: Number.isFinite(shipTypeRaw) && shipTypeRaw > 0 ? Math.round(shipTypeRaw) : null,
          reportedAtUtc,
          source: 'kystverket',
          sourceUrl: KYSTVERKET_REALTIME_URL,
          destination: dest || null,
          lengthM: Number(p.length) > 0 ? Number(p.length) : null,
          beamM: Number(p.breadth) > 0 ? Number(p.breadth) : null,
          draughtM: Number(p.draught) > 0 ? Number(p.draught) : null,
          estimated: false,
        });
      }
      return out;
    },
  };
}
