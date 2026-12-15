/**
 * CAELUS — Multi-Provider Live AIS Interface, Freshness Rules & Shared Parsers.
 *
 * Replaces direct aisstream.io coupling (shutting down 2026-12-31T00:00:00Z) with a
 * priority-ordered, coverage-filtered provider router where every position carries its
 * provenance (`source`, `sourceUrl`), exact observation timestamp (`reportedAtUtc`), and
 * honest freshness classification (live <= 15 min, stale 15 min..6 h, expired > 6 h dropped).
 */

export interface BBox {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export type AisProviderId =
  | 'openwaters'
  | 'digitraffic'
  | 'kystverket'
  | 'aisstream'
  | 'caelus-network';

export interface AisPosition {
  mmsi: string;
  imo: string | null;
  name: string | null;
  lat: number;
  lon: number;
  sogKn: number | null;
  cogDeg: number | null;
  headingDeg: number | null;
  navStatus: number | null;
  shipType: number | null;
  reportedAtUtc: string;
  source: string;
  sourceUrl: string;
  /** Optional vessel/voyage metadata preserved for callers that surface rich AIS details. */
  destination?: string | null;
  eta?: string | null;
  flag?: string | null;
  lengthM?: number | null;
  beamM?: number | null;
  draughtM?: number | null;
  /** Dead-reckoned/interpolated positions must be explicitly marked true; raw AIS is always false. */
  estimated?: boolean;
}

export interface AisQuery {
  bbox?: BBox;
  mmsi?: string[];
}

export interface AisProvider {
  id: AisProviderId;
  covers(bbox: BBox): boolean;
  fetchPositions(q: AisQuery, signal: AbortSignal): Promise<AisPosition[]>;
}

export type AisFreshness = 'live' | 'stale' | 'expired';

export interface AisPositionWithFreshness extends AisPosition {
  freshness: 'live' | 'stale';
  stale: boolean;
  ageSeconds: number;
  estimated: boolean;
}

export interface AisSourceSummary {
  id: string;
  url: string;
  count: number;
  newestUtc: string | null;
}

export interface AisRouterResult {
  positions: AisPositionWithFreshness[];
  sources: AisSourceSummary[];
  droppedExpiredCount: number;
  fetchedAtUtc: string;
}

export const AIS_STALE_MS = 15 * 60 * 1000;
export const AIS_EXPIRED_MS = 6 * 60 * 60 * 1000;
export const AISSTREAM_SHUTDOWN_UTC = '2026-12-31T00:00:00Z';
export const AISSTREAM_SHUTDOWN_MS = Date.parse(AISSTREAM_SHUTDOWN_UTC);

export function bboxesIntersect(a: BBox, b: BBox): boolean {
  return (
    a.minLat <= b.maxLat &&
    a.maxLat >= b.minLat &&
    a.minLon <= b.maxLon &&
    a.maxLon >= b.minLon
  );
}

export function isPointInBBox(lat: number, lon: number, bbox: BBox): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= bbox.minLat &&
    lat <= bbox.maxLat &&
    lon >= bbox.minLon &&
    lon <= bbox.maxLon
  );
}

/**
 * Classifies an AIS timestamp against `nowMs`.
 * - <= 15 min: live
 * - > 15 min and <= 6 hours: stale (kept, rendered faded with age)
 * - > 6 hours (or unparseable): expired (never shown as current)
 */
export function classifyPositionFreshness(
  reportedAtUtc: string,
  nowMs = Date.now()
): { freshness: AisFreshness; ageMs: number; ageSeconds: number } {
  const parsed = Date.parse(reportedAtUtc);
  if (!Number.isFinite(parsed)) {
    return { freshness: 'expired', ageMs: Number.POSITIVE_INFINITY, ageSeconds: Number.POSITIVE_INFINITY };
  }
  const ageMs = Math.max(0, nowMs - parsed);
  const ageSeconds = Math.round(ageMs / 1000);
  if (ageMs > AIS_EXPIRED_MS) {
    return { freshness: 'expired', ageMs, ageSeconds };
  }
  if (ageMs > AIS_STALE_MS) {
    return { freshness: 'stale', ageMs, ageSeconds };
  }
  return { freshness: 'live', ageMs, ageSeconds };
}

export function normalizeUtcTimestamp(raw: unknown): string | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Normalize timestamps without explicit timezone (e.g. Kystdatahuset "2026-12-14T23:14:42" or aisstream "2026-12-14 23:14:42 +0000 UTC")
  const aisStreamMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s*(?:\+0000\s*UTC|UTC|Z)?$/i.exec(
    trimmed
  );
  const candidate = aisStreamMatch ? `${aisStreamMatch[1]}T${aisStreamMatch[2]}Z` : trimmed;
  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function cleanHeadingDeg(raw: unknown): number | null {
  const n = Number(raw);
  // Per ITU-R M.1371, 511 means "heading not available"
  if (!Number.isFinite(n) || n < 0 || n >= 360 || n === 511) return null;
  return Number(n.toFixed(1));
}

export function cleanCogDeg(raw: unknown): number | null {
  const n = Number(raw);
  // Per ITU-R M.1371, 360.0 means "COG not available"
  if (!Number.isFinite(n) || n < 0 || n >= 360) return null;
  return Number(n.toFixed(1));
}

export function cleanSogKn(raw: unknown): number | null {
  const n = Number(raw);
  // Per ITU-R M.1371, 102.3 means "speed not available"
  if (!Number.isFinite(n) || n < 0 || n >= 102.3) return null;
  return Number(n.toFixed(1));
}

export function cleanImo(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length !== 7) return null;
  return Number(digits) >= 1_000_000 ? digits : null;
}

export function cleanMmsi(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 9 ? digits : null;
}

/**
 * Simple per-isolate token bucket to stay politely within keyless provider limits
 * (e.g. Open Waters documented free tier: 2 streams, ~20 msg/s, 10°x10° bbox).
 */
export class TokenBucket {
  private tokens: number;
  private lastRefillMs: number;
  private readonly capacity: number;
  private readonly refillPerSec: number;
  private readonly nowFn: () => number;

  constructor(capacity: number, refillPerSec: number, nowFn: () => number = () => Date.now()) {
    this.capacity = Math.max(1, capacity);
    this.refillPerSec = Math.max(0.01, refillPerSec);
    this.nowFn = nowFn;
    this.tokens = this.capacity;
    this.lastRefillMs = nowFn();
  }

  tryConsume(cost = 1): boolean {
    const now = this.nowFn();
    const elapsedSec = Math.max(0, (now - this.lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSec);
      this.lastRefillMs = now;
    }
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }

  available(): number {
    return this.tokens;
  }
}

/**
 * Shared parser for aisstream.io / Open Waters WebSocket PositionReport JSON frames.
 */
export function parseAisStreamFrame(
  raw: string,
  source: 'aisstream' | 'openwaters',
  sourceUrl: string
): AisPosition | null {
  if (!raw) return null;
  try {
    const msg = JSON.parse(raw) as {
      MetaData?: {
        MMSI?: number | string;
        ShipName?: string;
        latitude?: number;
        longitude?: number;
        time_utc?: string;
      };
      Message?: {
        PositionReport?: {
          Sog?: number;
          Cog?: number;
          TrueHeading?: number;
          NavigationalStatus?: number;
          Latitude?: number;
          Longitude?: number;
        };
      };
    };
    const mmsi = cleanMmsi(msg.MetaData?.MMSI);
    const pos = msg.Message?.PositionReport;
    const lat = Number(pos?.Latitude ?? msg.MetaData?.latitude);
    const lon = Number(pos?.Longitude ?? msg.MetaData?.longitude);
    if (!mmsi || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    const reportedAtUtc = normalizeUtcTimestamp(msg.MetaData?.time_utc);
    if (!reportedAtUtc) return null;
    const rawName = String(msg.MetaData?.ShipName ?? '').trim();
    const navRaw = Number(pos?.NavigationalStatus);
    return {
      mmsi,
      imo: null,
      name: rawName || null,
      lat,
      lon,
      sogKn: cleanSogKn(pos?.Sog),
      cogDeg: cleanCogDeg(pos?.Cog),
      headingDeg: cleanHeadingDeg(pos?.TrueHeading),
      navStatus: Number.isFinite(navRaw) && navRaw >= 0 && navRaw <= 15 ? Math.round(navRaw) : null,
      shipType: null,
      reportedAtUtc,
      source,
      sourceUrl,
      estimated: false,
    };
  } catch {
    return null;
  }
}
