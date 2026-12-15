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

    const issueRaw = typeof item.issueDate === 'string' ? item.issueDate.trim() : '';
    const parsedDate = issueRaw ? Date.parse(issueRaw) : Number.NaN;
    const issuedUtc = Number.isFinite(parsedDate) ? new Date(parsedDate).toISOString() : null;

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

    const datePub = typeof item.date_published === 'string' ? item.date_published : null;
    const ms = datePub ? Date.parse(datePub) : Number.NaN;
    const issuedUtc = Number.isFinite(ms) ? new Date(ms).toISOString() : null;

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
