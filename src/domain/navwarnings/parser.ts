/**
 * Pure navigational warning coordinate & geometry parser (WWNWS / NGA MSI / NAVAREA I–XXI).
 *
 * Strictly extracts only coordinates explicitly present in the warning text; if no valid
 * position appears, `geometry` is strictly `null` and the warning remains attached to its
 * NAVAREA. Never invents or guesses coordinates.
 */

export interface ParsedCoord {
  lat: number;
  lon: number;
  raw: string;
}

export type WarningGeometry =
  | { type: 'Point'; coordinates: [number, number] }
  | { type: 'MultiPoint'; coordinates: Array<[number, number]> }
  | { type: 'LineString'; coordinates: Array<[number, number]> }
  | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> }
  | null;

export interface NavWarningItem {
  id: string;
  issuer: string;
  navarea: string;
  number: string;
  issuedUtc: string | null;
  title: string;
  rawText: string;
  rawTextUrl: string;
  positions: ParsedCoord[];
  geometry: WarningGeometry;
  source: string;
}

function dmsToDecimal(deg: number, min: number, sec: number, hemi: string): number | null {
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;
  const abs = deg + min / 60 + sec / 3600;
  const h = hemi.toUpperCase();
  if (h === 'N' || h === 'S') {
    if (abs > 90) return null;
    return Number((h === 'S' ? -abs : abs).toFixed(5));
  }
  if (h === 'E' || h === 'W') {
    if (abs > 180) return null;
    return Number((h === 'W' ? -abs : abs).toFixed(5));
  }
  return null;
}

/**
 * Extracts all valid maritime latitude/longitude pairs from free-form NAVAREA / HYDROLANT /
 * HYDROPAC / NAVTEX warning text.
 *
 * Supported formats:
 *  - NGA hyphenated DM / DMS: `36-24.5N 005-12.8W`, `36-24-30N 005-12-45W`, `36-24N 005-12W`
 *  - Degree/minute/second symbols: `45° 36.267'N 061° 22.356'W`, `36°24'30"N 005°12'45"W`
 *  - Space-separated DMS/DM (e.g. Hellenic / NATO style): `40 28 33N – 025 26 41E`, `37 56.4N 023 38.2E`
 *  - Compact maritime notation: `3624.5N 00512.8W`, `4112N 02905E`
 */
export function parseNavWarningCoordinates(rawText: string): ParsedCoord[] {
  if (!rawText || typeof rawText !== 'string') return [];

  const text = rawText
    .replace(/[′’`]/g, "'")
    .replace(/[″”]/g, '"')
    .replace(/[–—]/g, ' ');

  const found: Array<{ index: number; coord: ParsedCoord }> = [];

  const pushIfValid = (
    index: number,
    raw: string,
    latDeg: number,
    latMin: number,
    latSec: number,
    latH: string,
    lonDeg: number,
    lonMin: number,
    lonSec: number,
    lonH: string
  ) => {
    const lat = dmsToDecimal(latDeg, latMin, latSec, latH);
    const lon = dmsToDecimal(lonDeg, lonMin, lonSec, lonH);
    if (lat === null || lon === null) return;
    found.push({ index, coord: { lat, lon, raw: raw.trim() } });
  };

  // Pattern 1: Delimited DMS (deg-min-sec or deg°min'sec" or deg min sec)
  const dmsPairRe =
    /\b(\d{1,2})\s*(?:°|-|\s)\s*(\d{1,2})\s*(?:'|-|\s)\s*(\d{1,2}(?:\.\d+)?)\s*"?\s*([NS])\s*[,;/\s]+\s*(\d{1,3})\s*(?:°|-|\s)\s*(\d{1,2})\s*(?:'|-|\s)\s*(\d{1,2}(?:\.\d+)?)\s*"?\s*([EW])\b/gi;
  for (const m of text.matchAll(dmsPairRe)) {
    pushIfValid(
      m.index ?? 0,
      m[0],
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      m[4],
      Number(m[5]),
      Number(m[6]),
      Number(m[7]),
      m[8]
    );
  }

  // Pattern 2: Delimited DM (deg-min.dec or deg° min.dec' or deg min.dec)
  const dmPairRe =
    /\b(\d{1,2})\s*(?:°|-|\s)\s*(\d{1,2}(?:\.\d+)?)\s*'?\s*([NS])\s*[,;/\s]+\s*(\d{1,3})\s*(?:°|-|\s)\s*(\d{1,2}(?:\.\d+)?)\s*'?\s*([EW])\b/gi;
  for (const m of text.matchAll(dmPairRe)) {
    const idx = m.index ?? 0;
    // Skip if already matched inside a DMS span
    if (found.some((f) => idx >= f.index && idx < f.index + f.coord.raw.length)) continue;
    pushIfValid(idx, m[0], Number(m[1]), Number(m[2]), 0, m[3], Number(m[4]), Number(m[5]), 0, m[6]);
  }

  // Pattern 3: Compact maritime DM (DDMM(.d)N DDDMM(.d)E)
  const compactRe = /\b(\d{2})(\d{2}(?:\.\d+)?)\s*([NS])\s*[,;/\s]+\s*(\d{3})(\d{2}(?:\.\d+)?)\s*([EW])\b/gi;
  for (const m of text.matchAll(compactRe)) {
    const idx = m.index ?? 0;
    if (found.some((f) => idx >= f.index && idx < f.index + f.coord.raw.length)) continue;
    pushIfValid(idx, m[0], Number(m[1]), Number(m[2]), 0, m[3], Number(m[4]), Number(m[5]), 0, m[6]);
  }

  found.sort((a, b) => a.index - b.index);

  // Deduplicate identical consecutive points while preserving polygon vertex order
  const out: ParsedCoord[] = [];
  for (const item of found) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.lat - item.coord.lat) < 1e-5 && Math.abs(prev.lon - item.coord.lon) < 1e-5) {
      continue;
    }
    out.push(item.coord);
  }
  return out;
}

/**
 * Builds an honest GeoJSON geometry from parsed warning coordinates and text semantics.
 * Returns `null` when no coordinates are present — never synthesizes coordinates.
 */
export function buildWarningGeometry(rawText: string, coords: ParsedCoord[]): WarningGeometry {
  if (coords.length === 0) return null;
  if (coords.length === 1) {
    return { type: 'Point', coordinates: [coords[0].lon, coords[0].lat] };
  }

  const upper = rawText.toUpperCase();
  const isArea = /\b(AREA\s+BOUND(?:ED)?\s+BY|BOUND(?:ED)?\s+BY|ENCLOSED\s+BY|POLYGON|SECTOR\s+BOUNDED)\b/.test(
    upper
  );
  if (isArea && coords.length >= 3) {
    const ring: Array<[number, number]> = coords.map((c) => [c.lon, c.lat]);
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    return { type: 'Polygon', coordinates: [ring] };
  }

  const isLine = /\b(TRACKLINE|LINE\s+JOINING|CABLE\s+OPERATIONS\s+ALONG|PIPELINE\s+BETWEEN|ALONG\s+LINE)\b/.test(
    upper
  );
  if (isLine && coords.length >= 2) {
    return { type: 'LineString', coordinates: coords.map((c) => [c.lon, c.lat]) };
  }

  return { type: 'MultiPoint', coordinates: coords.map((c) => [c.lon, c.lat]) };
}

export function inferNavareaFromText(text: string, fallback = 'UNKNOWN'): string {
  const m = /\b(HYDROLANT|HYDROPAC|HYDROARC|NAVAREA\s+[IVX]{1,4})\b/i.exec(text);
  if (m) return m[1].toUpperCase().replace(/\s+/g, ' ');
  return fallback;
}

export function parseNgaBroadcastWarningsJson(payload: unknown): NavWarningItem[] {
  const root = payload as { 'broadcast-warn'?: unknown[] } | null;
  const list = Array.isArray(root?.['broadcast-warn']) ? root['broadcast-warn'] : [];
  const out: NavWarningItem[] = [];

  for (const raw of list) {
    const item = raw as Record<string, unknown>;
    const navArea = String(item.navArea ?? '').trim() || 'NGA';
    const msgYear = String(item.msgYear ?? '').trim();
    const msgNumber = String(item.msgNumber ?? '').trim();
    const text = String(item.text ?? '').trim();
    if (!text) continue;

    const numLabel = msgNumber && msgYear ? `${msgNumber}/${msgYear}` : msgNumber || 'UNNUMBERED';
    const positions = parseNavWarningCoordinates(text);
    const geometry = buildWarningGeometry(text, positions);
    const navUpper = navArea.toUpperCase();
    const areaLabel =
      navUpper === 'A' || navUpper === 'HYDROLANT'
        ? 'HYDROLANT'
        : navUpper === 'P' || navUpper === 'HYDROPAC'
          ? 'HYDROPAC'
          : navUpper === 'C' || navUpper === 'HYDROARC'
            ? 'HYDROARC'
            : navUpper === '4'
              ? 'NAVAREA IV'
              : navUpper === '12'
                ? 'NAVAREA XII'
                : navUpper.startsWith('NAVAREA ')
                  ? navUpper
                  : inferNavareaFromText(text, `NAVAREA ${navUpper}`);

    const issuedUtc = parseNavWarningIssueUtc(item.issueDate);

    out.push({
      id: `nga-${navArea}-${msgYear}-${msgNumber}`,
      issuer: 'NGA Maritime Safety Information (US)',
      navarea: areaLabel,
      number: `${areaLabel} ${numLabel}`,
      issuedUtc,
      title: `${areaLabel} ${numLabel}`,
      rawText: text,
      rawTextUrl: `https://msi.nga.mil/NavWarnings`,
      positions,
      geometry,
      source: 'nga-msi',
    });
  }
  return out;
}

export function parseSeaLagomJsonFeed(payload: unknown): NavWarningItem[] {
  const root = payload as { items?: Array<Record<string, unknown>> } | null;
  const items = Array.isArray(root?.items) ? root.items : [];
  const out: NavWarningItem[] = [];

  for (const item of items) {
    const text = String(item.content_text ?? '').trim();
    const title = String(item.title ?? '').trim();
    const url = String(item.url ?? '').trim() || 'https://www.sealagom.com/feeds/warnings.json';
    if (!text && !title) continue;

    const tags = Array.isArray(item.tags) ? item.tags.map(String) : [];
    const issuer = tags[0] || 'Official NAVAREA Coordinator (via SeaLagom)';
    const navarea = inferNavareaFromText(`${title} ${text} ${tags.join(' ')}`, issuer);
    const positions = parseNavWarningCoordinates(text || title);
    const geometry = buildWarningGeometry(text || title, positions);

    const issuedUtc = parseNavWarningIssueUtc(item.date_published);

    out.push({
      id: String(item.id ?? url),
      issuer,
      navarea,
      number: title || 'NAVWARN',
      issuedUtc,
      title: title || navarea,
      rawText: text || title,
      rawTextUrl: url,
      positions,
      geometry,
      source: 'sealagom-wwnws',
    });
  }
  return out;
}

export const NAVWARNINGS_PACK_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/world-data-latest/navwarnings.json';
/** 3-hour scheduled job with 2x cadence margin before a preserved pack is marked stale. */
export const NAVWARNINGS_PACK_STALE_MS = 6 * 3_600_000;

export type NavWarningSourceErrorClass =
  | 'HTTP_ERROR'
  | 'WAF_CHALLENGE'
  | 'MAINTENANCE'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'PARSE_ERROR'
  | 'INVALID_SHAPE'
  | null;

export type NavWarningCompleteness = 'complete' | 'partial' | 'unknown';

export interface NavWarningSourceStatus {
  id: string;
  label: string;
  url: string;
  licence: string;
  count: number | null;
  ok: boolean;
  status: 'ok' | 'stale' | 'unknown';
  stale: boolean;
  observed_utc: string | null;
  fetched_utc: string | null;
  http_status: number | null;
  duration_ms: number | null;
  error_class: NavWarningSourceErrorClass;
  reason: string | null;
}

/** Matches `WorldSourceSchema` in `src/contracts/worldData.ts` field-for-field. */
export interface NavWarningWorldSource {
  id: string;
  label: string;
  url: string;
  licence: string;
  observed_utc: string | null;
  fetched_utc: string | null;
  stale: boolean;
  status: 'ok' | 'stale' | 'unknown';
  reason: string | null;
}

export interface NavWarningsPack {
  schema_version: 1;
  fetched_utc: string;
  observed_utc: string | null;
  completeness: NavWarningCompleteness;
  sources: NavWarningSourceStatus[];
  warnings: NavWarningItem[];
}

const MONTH_INDEX: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

/**
 * Parses standard ISO/RFC dates AND NGA DTG timestamps (`141000Z DEC 2026` / `141000Z DEC 26`).
 * Returns `null` when unparseable — never invents a timestamp.
 */
export function parseNavWarningIssueUtc(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dtg = /^(\d{2})(\d{2})(\d{2})Z\s+([A-Za-z]{3})\s+(\d{2,4})$/.exec(trimmed);
  if (dtg) {
    const day = Number(dtg[1]);
    const hour = Number(dtg[2]);
    const min = Number(dtg[3]);
    const monthIdx = MONTH_INDEX[dtg[4].toUpperCase()];
    const rawYear = Number(dtg[5]);
    const year = dtg[5].length === 2 ? 2000 + rawYear : rawYear;
    if (
      monthIdx !== undefined &&
      day >= 1 &&
      day <= 31 &&
      hour >= 0 &&
      hour <= 23 &&
      min >= 0 &&
      min <= 59
    ) {
      const ms = Date.UTC(year, monthIdx, day, hour, min, 0);
      if (Number.isFinite(ms)) return new Date(ms).toISOString();
    }
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Classifies non-2xx HTTP responses so maintenance pages and WAF/bot challenges are reported
 * honestly rather than flattened into opaque nulls.
 */
export function classifyNavWarningHttpFailure(
  status: number,
  bodyText: string,
  contentType: string | null
): { errorClass: NavWarningSourceErrorClass; reason: string } {
  const sample = bodyText.slice(0, 32_768);
  const lower = sample.toLowerCase();
  const isHtml = (contentType ?? '').toLowerCase().includes('text/html') || lower.includes('<html');

  if (
    status === 403 &&
    (lower.includes('just a moment') ||
      lower.includes('challenge-platform') ||
      lower.includes('cf-browser-verification') ||
      lower.includes('attention required'))
  ) {
    return { errorClass: 'WAF_CHALLENGE', reason: 'BLOCKED_WAF_CHALLENGE' };
  }

  if (
    status === 503 &&
    isHtml &&
    (lower.includes('under maintenance') || lower.includes('currently unavailable'))
  ) {
    return { errorClass: 'MAINTENANCE', reason: 'UPSTREAM_MAINTENANCE' };
  }

  return { errorClass: 'HTTP_ERROR', reason: `HTTP_${status}` };
}

export function computeNavWarningsCompleteness(
  sources: readonly NavWarningSourceStatus[]
): NavWarningCompleteness {
  if (sources.length === 0) return 'unknown';
  const okCount = sources.filter((s) => s.ok).length;
  if (okCount === 0) return 'unknown';
  if (okCount === sources.length) return 'complete';
  return 'partial';
}

export function computeNavWarningsObservedUtc(warnings: readonly NavWarningItem[]): string | null {
  let newestMs = Number.NEGATIVE_INFINITY;
  let newestIso: string | null = null;
  for (const w of warnings) {
    if (!w.issuedUtc) continue;
    const ms = Date.parse(w.issuedUtc);
    if (Number.isFinite(ms) && ms > newestMs) {
      newestMs = ms;
      newestIso = new Date(ms).toISOString();
    }
  }
  return newestIso;
}

export function computeNavWarningsAggregateSource(
  sources: readonly NavWarningSourceStatus[],
  fetchedUtc: string | null,
  observedUtc: string | null,
  stale: boolean,
  staleReason: string | null = null
): NavWarningWorldSource {
  const completeness = computeNavWarningsCompleteness(sources);
  const base = {
    id: 'navwarnings',
    label: 'Navigational Warnings (NGA MSI & WWNWS)',
    url: 'https://msi.nga.mil/NavWarnings',
    licence: 'NGA MSI: US Government Public Domain; SeaLagom WWNWS: public feed',
  };

  if (completeness === 'unknown') {
    const reasons = sources.map((s) => `${s.id}:${s.reason ?? 'UNKNOWN'}`).join(',');
    return {
      ...base,
      observed_utc: null,
      fetched_utc: null,
      stale: false,
      status: 'unknown',
      reason: reasons || 'ALL_SOURCES_UNAVAILABLE',
    };
  }

  if (stale) {
    return {
      ...base,
      observed_utc: observedUtc,
      fetched_utc: fetchedUtc,
      stale: true,
      status: 'stale',
      reason: staleReason ?? 'PACK_STALE',
    };
  }

  return {
    ...base,
    observed_utc: observedUtc,
    fetched_utc: fetchedUtc,
    stale: false,
    status: 'ok',
    reason: completeness === 'partial' ? 'PARTIAL_SOURCES' : null,
  };
}

export function isNavWarningsPack(value: unknown): value is NavWarningsPack {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.schema_version === 1 &&
    typeof v.fetched_utc === 'string' &&
    v.fetched_utc.length >= 10 &&
    (v.observed_utc === null || typeof v.observed_utc === 'string') &&
    Array.isArray(v.sources) &&
    Array.isArray(v.warnings)
  );
}
