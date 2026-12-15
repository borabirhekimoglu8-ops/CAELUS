/**
 * `GET /api/v1/navwarnings[?navarea=HYDROLANT][&lat=36.8&lon=34.63&radiusNm=250]`
 *
 * Aggregates keyless official navigational safety broadcasts:
 *  1. NGA Maritime Safety Information (MSI) Broadcast Warnings (NAVAREA IV, NAVAREA XII,
 *     HYDROLANT, HYDROPAC, HYDROARC — public domain US government data).
 *  2. SeaLagom WWNWS JSON Feed 1.1 (`https://www.sealagom.com/feeds/warnings.json` — keyless
 *     multi-NAVAREA & national hydrographic coordinator mirror covering NAVAREA I–XXI).
 *
 * Parses explicit coordinate pairs from warning text into GeoJSON Point/MultiPoint/LineString/Polygon
 * when present; otherwise returns `geometry: null` attached to `navarea`. Never invents coordinates.
 */

import { jsonResponse, type PagesContext } from '../_shared';
import {
  parseNgaBroadcastWarningsJson,
  parseSeaLagomJsonFeed,
  type NavWarningItem,
} from '../../../src/domain/navwarnings/parser';
import { CAELUS_EDGE_UA, haversineNm, sha256Hex } from './_live_maritime_edge';

export const NGA_BROADCAST_WARN_URL =
  'https://msi.nga.mil/api/publications/broadcast-warn?output=json&status=A';
export const SEALAGOM_WARNINGS_JSON_URL = 'https://www.sealagom.com/feeds/warnings.json';

export interface NavWarningsFetchOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  navarea?: string | null;
  lat?: number | null;
  lon?: number | null;
  radiusNm?: number | null;
  limit?: number;
}

async function fetchJsonSafe(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs = 5000
): Promise<unknown | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/json',
      },
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function buildNavWarningsPayload(options: NavWarningsFetchOptions = {}) {
  const fetchFn = options.fetchFn ?? fetch;
  const nowIso = new Date((options.nowFn ?? (() => Date.now()))()).toISOString();
  const limit = Math.max(1, Math.min(200, options.limit ?? 80));

  const [ngaJson, seaLagomJson] = await Promise.all([
    fetchJsonSafe(NGA_BROADCAST_WARN_URL, fetchFn, 5000),
    fetchJsonSafe(SEALAGOM_WARNINGS_JSON_URL, fetchFn, 5000),
  ]);

  const ngaItems = parseNgaBroadcastWarningsJson(ngaJson);
  const seaLagomItems = parseSeaLagomJsonFeed(seaLagomJson);

  // Deduplicate by warning number + navarea, preferring official NGA MSI directly when both carry it
  const mergedMap = new Map<string, NavWarningItem>();
  for (const item of [...ngaItems, ...seaLagomItems]) {
    const key = `${item.navarea}:${item.number}`.toUpperCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, item);
    }
  }

  let warnings = Array.from(mergedMap.values());

  const navareaFilter = (options.navarea || '').trim().toUpperCase();
  if (navareaFilter) {
    warnings = warnings.filter(
      (w) =>
        w.navarea.toUpperCase().includes(navareaFilter) ||
        w.issuer.toUpperCase().includes(navareaFilter)
    );
  }

  const lat = options.lat;
  const lon = options.lon;
  const radiusNm = options.radiusNm ?? 250;
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
    warnings = warnings.filter((w) => {
      if (w.positions.length === 0) return false;
      return w.positions.some((p) => haversineNm(lat, lon, p.lat, p.lon) <= radiusNm);
    });
  }

  warnings.sort((a, b) => {
    const ta = a.issuedUtc ? Date.parse(a.issuedUtc) : 0;
    const tb = b.issuedUtc ? Date.parse(b.issuedUtc) : 0;
    return tb - ta || a.number.localeCompare(b.number);
  });

  const sliced = warnings.slice(0, limit);
  const withGeometryCount = sliced.filter((w) => w.geometry !== null).length;

  const sources = [
    { id: 'nga-msi', url: NGA_BROADCAST_WARN_URL, count: ngaItems.length, ok: ngaJson !== null },
    {
      id: 'sealagom-wwnws',
      url: SEALAGOM_WARNINGS_JSON_URL,
      count: seaLagomItems.length,
      ok: seaLagomJson !== null,
    },
  ];

  const sha = await sha256Hex(`NAVWARN|${nowIso}|${sliced.length}|${sliced[0]?.id ?? ''}`);
  return {
    ok: sources.some((s) => s.ok),
    fetched_at: nowIso,
    sha256: sha,
    total_count: warnings.length,
    returned_count: sliced.length,
    count: sliced.length,
    with_geometry_count: withGeometryCount,
    sources,
    warnings: sliced,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const parseNum = (v: string | null) => {
    if (!v || !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const payload = await buildNavWarningsPayload({
    navarea: q.get('navarea'),
    lat: parseNum(q.get('lat')),
    lon: parseNum(q.get('lon')),
    radiusNm: parseNum(q.get('radiusNm')) ?? 250,
    limit: parseNum(q.get('limit')) ?? 80,
  });
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=600, s-maxage=900',
  });
}
