/**
 * Fintraffic Digitraffic Marine Open AIS Provider (Baltic / Northern Europe, keyless, CC 4.0 BY).
 * Docs: https://www.digitraffic.fi/en/marine-traffic/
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

export const DIGITRAFFIC_LOCATIONS_URL = 'https://meri.digitraffic.fi/api/ais/v1/locations';
export const DIGITRAFFIC_VESSELS_URL = 'https://meri.digitraffic.fi/api/ais/v1/vessels';

export const DIGITRAFFIC_COVERAGE_BBOX: BBox = {
  minLat: 53.0,
  maxLat: 67.0,
  minLon: 8.0,
  maxLon: 32.0,
};

interface DigitrafficFeature {
  mmsi?: number;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mmsi?: number;
    sog?: number;
    cog?: number;
    heading?: number;
    navStat?: number;
    timestampExternal?: number;
  };
}

interface DigitrafficFeatureCollection {
  dataUpdatedTime?: string;
  features?: DigitrafficFeature[];
}

interface DigitrafficVesselMeta {
  mmsi?: number;
  imo?: number;
  name?: string;
  shipType?: number;
  destination?: string;
  draught?: number;
}

export interface DigitrafficProviderOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  maxVessels?: number;
}

export function createDigitrafficProvider(options: DigitrafficProviderOptions = {}): AisProvider {
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const maxVessels = options.maxVessels ?? 250;

  return {
    id: 'digitraffic',
    covers(bbox: BBox): boolean {
      return bboxesIntersect(bbox, DIGITRAFFIC_COVERAGE_BBOX);
    },
    async fetchPositions(q: AisQuery, signal: AbortSignal): Promise<AisPosition[]> {
      const nowMs = nowFn();
      const mmsiList = (q.mmsi ?? []).map((m) => m.replace(/\D/g, '')).filter(Boolean);
      const headers = {
        'Digitraffic-User': 'CAELUS-Maritime-OS/6.5',
        Accept: 'application/json',
      };

      const locUrl =
        mmsiList.length === 1
          ? `${DIGITRAFFIC_LOCATIONS_URL}?mmsi=${encodeURIComponent(mmsiList[0])}`
          : `${DIGITRAFFIC_LOCATIONS_URL}?from=${nowMs - 15 * 60 * 1000}`;

      const metaUrl = `${DIGITRAFFIC_VESSELS_URL}?from=${nowMs - 60 * 60 * 1000}`;

      const [locResp, metaResp] = await Promise.all([
        fetchFn(locUrl, { method: 'GET', signal, headers }),
        fetchFn(metaUrl, { method: 'GET', signal, headers }).catch(() => null),
      ]);

      if (!locResp.ok) return [];
      const fc = (await locResp.json()) as DigitrafficFeatureCollection | null;
      if (!Array.isArray(fc?.features) || fc.features.length === 0) return [];

      const metaByMmsi = new Map<string, DigitrafficVesselMeta>();
      if (metaResp && metaResp.ok) {
        const metaArr = (await metaResp.json().catch(() => null)) as DigitrafficVesselMeta[] | null;
        if (Array.isArray(metaArr)) {
          for (const m of metaArr) {
            const key = cleanMmsi(m.mmsi);
            if (key) metaByMmsi.set(key, m);
          }
        }
      }

      const fallbackTs = normalizeUtcTimestamp(fc.dataUpdatedTime);
      const mmsiFilter = mmsiList.length > 0 ? new Set(mmsiList) : null;
      const out: AisPosition[] = [];

      for (const f of fc.features) {
        if (out.length >= maxVessels) break;
        const mmsi = cleanMmsi(f.mmsi ?? f.properties?.mmsi);
        if (!mmsi) continue;
        if (mmsiFilter && !mmsiFilter.has(mmsi)) continue;

        const coords = f.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (q.bbox && !isPointInBBox(lat, lon, q.bbox)) continue;

        const p = f.properties ?? {};
        const reportedAtUtc = normalizeUtcTimestamp(p.timestampExternal) ?? fallbackTs;
        if (!reportedAtUtc) continue;

        const meta = metaByMmsi.get(mmsi);
        const navRaw = Number(p.navStat);
        const shipTypeRaw = Number(meta?.shipType);

        out.push({
          mmsi,
          imo: cleanImo(meta?.imo),
          name: meta?.name?.trim() || null,
          lat,
          lon,
          sogKn: cleanSogKn(p.sog),
          cogDeg: cleanCogDeg(p.cog),
          headingDeg: cleanHeadingDeg(p.heading),
          navStatus: Number.isFinite(navRaw) && navRaw >= 0 && navRaw <= 15 ? Math.round(navRaw) : null,
          shipType: Number.isFinite(shipTypeRaw) && shipTypeRaw > 0 ? Math.round(shipTypeRaw) : null,
          reportedAtUtc,
          source: 'digitraffic',
          sourceUrl: locUrl,
          destination: meta?.destination?.trim() || null,
          draughtM: typeof meta?.draught === 'number' && meta.draught > 0 ? meta.draught / 10 : null,
          estimated: false,
        });
      }
      return out;
    },
  };
}
