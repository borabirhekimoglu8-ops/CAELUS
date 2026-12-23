/**
 * Open Waters AIS Provider (`https://openwaters.io`, keyless free tier).
 *
 * Uses the public keyless GeoJSON snapshot endpoint (`https://ais.openwaters.io/v1/vessels?bbox=...`),
 * respecting documented free-tier constraints (<= 10°x10° bbox per query, per-isolate token bucket).
 * Also shares aisstream-compatible message parsing via `parseAisStreamFrame`.
 *
 * Licence / terms note: CAELUS is pre-revenue; a contributor feed (task 08) or commercial plan
 * will be required once CAELUS earns revenue.
 */

import {
  TokenBucket,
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

export const OPENWATERS_BASE_URL = 'https://ais.openwaters.io/v1/vessels';
const MAX_BOX_SPAN_DEG = 10;
const DEFAULT_AEGEAN_BBOX: BBox = { minLat: 35.0, minLon: 23.0, maxLat: 41.6, maxLon: 30.0 };

interface OpenWatersFeature {
  id?: number | string;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    mmsi?: number | string;
    imo?: number | string;
    name?: string;
    type?: number;
    sog?: number;
    cog?: number;
    heading?: number;
    nav_status?: number;
    destination?: string;
    eta?: string;
    flag?: string;
    length?: number;
    beam?: number;
    draught?: number;
    seen?: string;
  };
}

interface OpenWatersCollection {
  type?: string;
  /** Set by the source when it cut its own list. */
  truncated?: boolean;
  features?: OpenWatersFeature[];
}

export interface OpenWatersProviderOptions {
  fetchFn?: typeof fetch;
  tokenBucket?: TokenBucket;
  userAgent?: string;
  maxVessels?: number;
  /**
   * Called once when the source answered, even with no ships. A failed or refused call never calls
   * it, so a caller can tell "answered with none" from "did not answer".
   */
  onAnswer?: (answer: { truncated: boolean }) => void;
}

// Per-isolate token bucket: up to 6 bursts, refills at 1 req/s (keeps well within 2-stream / 20 msg/s budget).
const sharedOpenWatersBucket = new TokenBucket(6, 1);

/**
 * Clamps a bbox around its center to at most 10° x 10° to respect Open Waters' free-tier box limit.
 */
export function clampOpenWatersBBox(bbox: BBox): BBox {
  const latSpan = bbox.maxLat - bbox.minLat;
  const lonSpan = bbox.maxLon - bbox.minLon;
  let minLat = bbox.minLat;
  let maxLat = bbox.maxLat;
  let minLon = bbox.minLon;
  let maxLon = bbox.maxLon;
  if (latSpan > MAX_BOX_SPAN_DEG) {
    const mid = (minLat + maxLat) / 2;
    minLat = Math.max(-90, mid - MAX_BOX_SPAN_DEG / 2);
    maxLat = Math.min(90, mid + MAX_BOX_SPAN_DEG / 2);
  }
  if (lonSpan > MAX_BOX_SPAN_DEG) {
    const mid = (minLon + maxLon) / 2;
    minLon = Math.max(-180, mid - MAX_BOX_SPAN_DEG / 2);
    maxLon = Math.min(180, mid + MAX_BOX_SPAN_DEG / 2);
  }
  return {
    minLat: Number(minLat.toFixed(4)),
    minLon: Number(minLon.toFixed(4)),
    maxLat: Number(maxLat.toFixed(4)),
    maxLon: Number(maxLon.toFixed(4)),
  };
}

export function createOpenWatersProvider(options: OpenWatersProviderOptions = {}): AisProvider {
  const fetchFn = options.fetchFn ?? fetch;
  const bucket = options.tokenBucket ?? sharedOpenWatersBucket;
  const userAgent =
    options.userAgent ?? 'CAELUS-Maritime-OS/6.5 (+https://caelusmaritime.dev; compliant-maritime-telemetry)';
  const maxVessels = options.maxVessels ?? 400;

  return {
    id: 'openwaters',
    covers(bbox: BBox): boolean {
      return (
        Number.isFinite(bbox.minLat) &&
        Number.isFinite(bbox.maxLat) &&
        Number.isFinite(bbox.minLon) &&
        Number.isFinite(bbox.maxLon) &&
        bbox.minLat <= bbox.maxLat &&
        bbox.minLon <= bbox.maxLon
      );
    },
    async fetchPositions(q: AisQuery, signal: AbortSignal): Promise<AisPosition[]> {
      if (!bucket.tryConsume(1)) {
        return [];
      }
      const targetBox = clampOpenWatersBBox(q.bbox ?? DEFAULT_AEGEAN_BBOX);
      const url = `${OPENWATERS_BASE_URL}?bbox=${targetBox.minLat},${targetBox.minLon},${targetBox.maxLat},${targetBox.maxLon}`;

      const resp = await fetchFn(url, {
        method: 'GET',
        signal,
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json',
        },
      });
      if (!resp.ok) return [];

      const fc = (await resp.json()) as OpenWatersCollection | null;
      if (!Array.isArray(fc?.features)) return [];
      let truncated = fc.truncated === true;
      if (fc.features.length === 0) {
        options.onAnswer?.({ truncated });
        return [];
      }

      const mmsiFilter = q.mmsi && q.mmsi.length > 0 ? new Set(q.mmsi.map((m) => m.replace(/\D/g, ''))) : null;

      // Prioritize IMO-identified underway vessels when truncating large areas
      const ranked = [...fc.features].sort((a, b) => {
        const aScore =
          (Number(a.properties?.imo || 0) >= 1_000_000 ? 4 : 0) + (Number(a.properties?.sog || 0) > 0.5 ? 2 : 0);
        const bScore =
          (Number(b.properties?.imo || 0) >= 1_000_000 ? 4 : 0) + (Number(b.properties?.sog || 0) > 0.5 ? 2 : 0);
        return bScore - aScore;
      });

      const out: AisPosition[] = [];
      for (const f of ranked) {
        if (out.length >= maxVessels) {
          truncated = true;
          break;
        }
        const coords = f.geometry?.coordinates;
        const p = f.properties ?? {};
        const mmsi = cleanMmsi(p.mmsi ?? f.id);
        if (!mmsi || !Array.isArray(coords) || coords.length < 2) continue;
        if (mmsiFilter && !mmsiFilter.has(mmsi)) continue;

        const lon = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (q.bbox && !isPointInBBox(lat, lon, q.bbox)) continue;

        const reportedAtUtc = normalizeUtcTimestamp(p.seen);
        if (!reportedAtUtc) continue;

        const navRaw = Number(p.nav_status);
        const shipTypeRaw = Number(p.type);
        const rawName = String(p.name ?? '').trim();
        const dest = String(p.destination ?? '').trim();
        const eta = String(p.eta ?? '').trim();
        const flag = String(p.flag ?? '').trim();

        out.push({
          mmsi,
          imo: cleanImo(p.imo),
          name: rawName || null,
          lat,
          lon,
          sogKn: cleanSogKn(p.sog),
          cogDeg: cleanCogDeg(p.cog),
          headingDeg: cleanHeadingDeg(p.heading),
          navStatus: Number.isFinite(navRaw) && navRaw >= 0 && navRaw <= 15 ? Math.round(navRaw) : null,
          shipType: Number.isFinite(shipTypeRaw) && shipTypeRaw > 0 ? Math.round(shipTypeRaw) : null,
          reportedAtUtc,
          source: 'openwaters',
          sourceUrl: url,
          destination: dest || null,
          eta: eta || null,
          flag: flag || null,
          lengthM: Number(p.length) > 0 ? Number(p.length) : null,
          beamM: Number(p.beam) > 0 ? Number(p.beam) : null,
          draughtM: Number(p.draught) > 0 ? Number(p.draught) : null,
          estimated: false,
        });
      }
      options.onAnswer?.({ truncated });
      return out;
    },
  };
}
