/**
 * `GET /api/v1/navwarnings[?navarea=HYDROLANT][&lat=36.8&lon=34.63&radiusNm=250]`
 *
 * Serves navigational safety warnings from the 3-hour scheduled pack
 * (`world-data-latest/navwarnings.json`, via KV mirror when available) or falls back to live
 * structured probes against the configured official keyless sources:
 *  1. NGA Maritime Safety Information (MSI) Broadcast Warnings (US Public Domain)
 *  2. SeaLagom WWNWS JSON Feed 1.1
 *
 * Records per-source HTTP status, duration, error class, and reason. One working source reports
 * `completeness: 'partial'`, never `'complete'`. Warnings whose coordinates cannot be parsed are
 * always kept with `geometry: null`. When all sources fail, the endpoint returns `warnings: null`
 * and `status: 'unknown'` — an empty list appears only when a working source genuinely returned 0.
 */

import { jsonResponse, type PagesContext, type PagesEnv } from '../_shared';
import {
  NAVWARNINGS_PACK_STALE_MS,
  NAVWARNINGS_PACK_URL,
  classifyNavWarningHttpFailure,
  computeNavWarningsAggregateSource,
  computeNavWarningsCompleteness,
  computeNavWarningsObservedUtc,
  isNavWarningsPack,
  parseNgaBroadcastWarningsJson,
  parseSeaLagomJsonFeed,
  type NavWarningCompleteness,
  type NavWarningItem,
  type NavWarningSourceStatus,
  type NavWarningWorldSource,
  type NavWarningsPack,
} from '../../../src/domain/navwarnings/parser';
import { CAELUS_EDGE_UA, haversineNm, sha256Hex } from './_live_maritime_edge';
import { withReleaseMirror } from './_release_mirror';

export const NGA_BROADCAST_WARN_URL =
  'https://msi.nga.mil/api/publications/broadcast-warn?output=json&status=A';
export const SEALAGOM_WARNINGS_JSON_URL = 'https://www.sealagom.com/feeds/warnings.json';
export const NAVWARNINGS_LIVE_TIMEOUT_MS = 12_000;

export interface NavWarningSourceDescriptor {
  id: 'nga-msi' | 'sealagom-wwnws';
  label: string;
  url: string;
  licence: string;
  validateShape: (parsed: unknown) => boolean;
  parseItems: (parsed: unknown) => NavWarningItem[];
}

export const NAVWARNING_SOURCES: readonly NavWarningSourceDescriptor[] = [
  {
    id: 'nga-msi',
    label: 'NGA Maritime Safety Information (MSI)',
    url: NGA_BROADCAST_WARN_URL,
    licence: 'US Government Public Domain',
    validateShape: (parsed) =>
      Boolean(parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>)['broadcast-warn'])),
    parseItems: parseNgaBroadcastWarningsJson,
  },
  {
    id: 'sealagom-wwnws',
    label: 'SeaLagom WWNWS JSON Feed',
    url: SEALAGOM_WARNINGS_JSON_URL,
    licence: 'Public WWNWS aggregator feed',
    validateShape: (parsed) =>
      Boolean(parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)),
    parseItems: parseSeaLagomJsonFeed,
  },
];

export interface NavWarningProbeResult {
  status: NavWarningSourceStatus;
  items: NavWarningItem[];
}

export interface NavWarningsFetchOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  timeoutMs?: number;
  navarea?: string | null;
  lat?: number | null;
  lon?: number | null;
  radiusNm?: number | null;
  limit?: number;
}

export interface NavWarningsLoadOptions extends NavWarningsFetchOptions {
  env?: Pick<PagesEnv, 'CAELUS_FLAGS'>;
  preferPack?: boolean;
}

export interface NavWarningsEndpointPayload {
  ok: boolean;
  completeness: NavWarningCompleteness;
  partial: boolean;
  stale: boolean;
  fetched_at: string;
  observed_at: string | null;
  sha256: string;
  total_count: number | null;
  returned_count: number | null;
  count: number | null;
  with_geometry_count: number | null;
  without_geometry_count: number | null;
  source: NavWarningWorldSource;
  sources: NavWarningSourceStatus[];
  warnings: NavWarningItem[] | null;
}

/**
 * Probes one navigational warning source without swallowing HTTP status, WAF challenges,
 * maintenance pages, timeouts, or parse errors.
 */
export async function probeNavWarningSource(
  descriptor: NavWarningSourceDescriptor,
  fetchFn: typeof fetch = fetch,
  timeoutMs = NAVWARNINGS_LIVE_TIMEOUT_MS,
  nowFn: () => number = () => Date.now()
): Promise<NavWarningProbeResult> {
  const startMs = nowFn();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  let resp: Response;
  try {
    resp = await fetchFn(descriptor.url, {
      method: 'GET',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'application/json',
      },
    });
  } catch (err) {
    clearTimeout(timer);
    const durationMs = Math.max(0, nowFn() - startMs);
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      String(err).toLowerCase().includes('abort');
    return {
      items: [],
      status: {
        id: descriptor.id,
        label: descriptor.label,
        url: descriptor.url,
        licence: descriptor.licence,
        count: null,
        ok: false,
        status: 'unknown',
        stale: false,
        observed_utc: null,
        fetched_utc: null,
        http_status: null,
        duration_ms: durationMs,
        error_class: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        reason: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      },
    };
  }

  let bodyText = '';
  try {
    bodyText = await resp.text();
  } catch (err) {
    clearTimeout(timer);
    const durationMs = Math.max(0, nowFn() - startMs);
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      String(err).toLowerCase().includes('abort');
    return {
      items: [],
      status: {
        id: descriptor.id,
        label: descriptor.label,
        url: descriptor.url,
        licence: descriptor.licence,
        count: null,
        ok: false,
        status: 'unknown',
        stale: false,
        observed_utc: null,
        fetched_utc: null,
        http_status: resp.status,
        duration_ms: durationMs,
        error_class: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        reason: isAbort ? 'TIMEOUT' : 'BODY_READ_ERROR',
      },
    };
  } finally {
    clearTimeout(timer);
  }

  const endMs = nowFn();
  const durationMs = Math.max(0, endMs - startMs);
  const contentType = resp.headers.get('content-type');

  if (!resp.ok) {
    const classified = classifyNavWarningHttpFailure(resp.status, bodyText, contentType);
    return {
      items: [],
      status: {
        id: descriptor.id,
        label: descriptor.label,
        url: descriptor.url,
        licence: descriptor.licence,
        count: null,
        ok: false,
        status: 'unknown',
        stale: false,
        observed_utc: null,
        fetched_utc: null,
        http_status: resp.status,
        duration_ms: durationMs,
        error_class: classified.errorClass,
        reason: classified.reason,
      },
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return {
      items: [],
      status: {
        id: descriptor.id,
        label: descriptor.label,
        url: descriptor.url,
        licence: descriptor.licence,
        count: null,
        ok: false,
        status: 'unknown',
        stale: false,
        observed_utc: null,
        fetched_utc: null,
        http_status: resp.status,
        duration_ms: durationMs,
        error_class: 'PARSE_ERROR',
        reason: 'INVALID_JSON',
      },
    };
  }

  if (!descriptor.validateShape(parsed)) {
    return {
      items: [],
      status: {
        id: descriptor.id,
        label: descriptor.label,
        url: descriptor.url,
        licence: descriptor.licence,
        count: null,
        ok: false,
        status: 'unknown',
        stale: false,
        observed_utc: null,
        fetched_utc: null,
        http_status: resp.status,
        duration_ms: durationMs,
        error_class: 'INVALID_SHAPE',
        reason: 'UNEXPECTED_SHAPE',
      },
    };
  }

  const items = descriptor.parseItems(parsed);
  const fetchedUtc = new Date(endMs).toISOString();
  const observedUtc = computeNavWarningsObservedUtc(items);

  return {
    items,
    status: {
      id: descriptor.id,
      label: descriptor.label,
      url: descriptor.url,
      licence: descriptor.licence,
      count: items.length,
      ok: true,
      status: 'ok',
      stale: false,
      observed_utc: observedUtc,
      fetched_utc: fetchedUtc,
      http_status: resp.status,
      duration_ms: durationMs,
      error_class: null,
      reason: null,
    },
  };
}

function filterAndSortWarnings(
  allItems: readonly NavWarningItem[],
  options: Pick<NavWarningsFetchOptions, 'navarea' | 'lat' | 'lon' | 'radiusNm' | 'limit'>
): { total: number; sliced: NavWarningItem[]; withGeometry: number; withoutGeometry: number } {
  const limit = Math.max(1, Math.min(200, options.limit ?? 80));

  // Deduplicate by warning number + navarea, preferring official NGA MSI directly when both carry it
  const mergedMap = new Map<string, NavWarningItem>();
  for (const item of allItems) {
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
  const withGeometry = sliced.filter((w) => w.geometry !== null).length;
  return {
    total: warnings.length,
    sliced,
    withGeometry,
    withoutGeometry: sliced.length - withGeometry,
  };
}

/**
 * Probes live navigational warning sources directly with full per-source diagnostics.
 * Kept returning `warnings: NavWarningItem[]` for existing offline fixture callers; HTTP
 * requests should use `loadNavWarningsPayload` (pack-first + strict `warnings: null` on failure).
 */
export async function buildNavWarningsPayload(options: NavWarningsFetchOptions = {}) {
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? NAVWARNINGS_LIVE_TIMEOUT_MS;
  const nowIso = new Date(nowFn()).toISOString();

  const probeResults = await Promise.all(
    NAVWARNING_SOURCES.map((desc) => probeNavWarningSource(desc, fetchFn, timeoutMs, nowFn))
  );

  const sources = probeResults.map((r) => r.status);
  const allItems = probeResults.flatMap((r) => r.items);
  const { total, sliced, withGeometry, withoutGeometry } = filterAndSortWarnings(allItems, options);
  const completeness = computeNavWarningsCompleteness(sources);
  const observedUtc = computeNavWarningsObservedUtc(allItems);
  const source = computeNavWarningsAggregateSource(
    sources,
    completeness === 'unknown' ? null : nowIso,
    observedUtc,
    false
  );

  const sha = await sha256Hex(`NAVWARN|${nowIso}|${completeness}|${sliced.length}|${sliced[0]?.id ?? ''}`);
  return {
    ok: completeness !== 'unknown',
    completeness,
    partial: completeness === 'partial',
    stale: false,
    fetched_at: nowIso,
    observed_at: observedUtc,
    sha256: sha,
    total_count: total,
    returned_count: sliced.length,
    count: sliced.length,
    with_geometry_count: withGeometry,
    without_geometry_count: withoutGeometry,
    source,
    sources,
    warnings: sliced,
  };
}

/**
 * Pack-first navigational warnings loader for `/api/v1/navwarnings`.
 * Reads `world-data-latest/navwarnings.json` (via KV mirror when configured); if not yet published or
 * stale, falls back to live structured probes. A stale pack is served, marked stale, only when every
 * live probe fails too. Returns `warnings: null` and `count: null` when every
 * source failed — an empty array appears only when a working source genuinely returned 0 warnings.
 */
export async function loadNavWarningsPayload(
  options: NavWarningsLoadOptions = {}
): Promise<NavWarningsEndpointPayload> {
  const fetchFn = options.fetchFn ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const nowMs = nowFn();
  const preferPack = options.preferPack ?? true;

  let stalePackReply: NavWarningsEndpointPayload | null = null;
  if (preferPack) {
    const mirroredFetch = withReleaseMirror(options.env, fetchFn);
    try {
      const resp = await mirroredFetch(NAVWARNINGS_PACK_URL, {
        cf: { cacheTtlByStatus: { '200-299': 600, '404': 10, '500-599': 0 }, cacheEverything: true },
      } as RequestInit);
      if (resp.ok) {
        const parsed: unknown = await resp.json().catch(() => null);
        if (isNavWarningsPack(parsed) && computeNavWarningsCompleteness(parsed.sources) !== 'unknown') {
          const pack: NavWarningsPack = parsed;
          const fetchedMs = Date.parse(pack.fetched_utc);
          const stale = !Number.isFinite(fetchedMs) || nowMs - fetchedMs > NAVWARNINGS_PACK_STALE_MS;
          const sources: NavWarningSourceStatus[] = pack.sources.map((s) =>
            s.ok && stale ? { ...s, stale: true, status: 'stale', reason: 'PACK_STALE' } : s
          );
          const completeness = computeNavWarningsCompleteness(sources);
          const { total, sliced, withGeometry, withoutGeometry } = filterAndSortWarnings(pack.warnings, options);
          const observedUtc = pack.observed_utc ?? computeNavWarningsObservedUtc(pack.warnings);
          const source = computeNavWarningsAggregateSource(
            sources,
            pack.fetched_utc,
            observedUtc,
            stale,
            stale ? 'PACK_STALE' : null
          );
          const sha = await sha256Hex(
            `NAVWARN_PACK|${pack.fetched_utc}|${completeness}|${sliced.length}|${sliced[0]?.id ?? ''}`
          );
          const packReply: NavWarningsEndpointPayload = {
            ok: true,
            completeness,
            partial: completeness === 'partial',
            stale,
            fetched_at: pack.fetched_utc,
            observed_at: observedUtc,
            sha256: sha,
            total_count: total,
            returned_count: sliced.length,
            count: sliced.length,
            with_geometry_count: withGeometry,
            without_geometry_count: withoutGeometry,
            source,
            sources,
            warnings: sliced,
          };
          if (!stale) return packReply;
          // A source can refuse the pack builder yet answer here: try live before serving old warnings.
          stalePackReply = packReply;
        }
      }
    } catch {
      // Fall through to live structured probe when the pack URL cannot be reached.
    }
  }

  const live = await buildNavWarningsPayload(options);
  if (live.completeness === 'unknown') {
    if (stalePackReply) return stalePackReply;
    return {
      ...live,
      ok: false,
      total_count: null,
      returned_count: null,
      count: null,
      with_geometry_count: null,
      without_geometry_count: null,
      warnings: null,
    };
  }
  return live;
}

export async function onRequestGet(
  context: PagesContext,
  fetchFn?: typeof fetch,
  nowFn?: () => number
): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const parseNum = (v: string | null) => {
    if (!v || !v.trim()) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const payload = await loadNavWarningsPayload({
    env: context.env,
    fetchFn,
    nowFn,
    navarea: q.get('navarea'),
    lat: parseNum(q.get('lat')),
    lon: parseNum(q.get('lon')),
    radiusNm: parseNum(q.get('radiusNm')) ?? 250,
    limit: parseNum(q.get('limit')) ?? 80,
  });
  const cacheControl = !payload.ok
    ? 'no-store'
    : payload.stale
      ? 'public, max-age=60, s-maxage=60'
      : 'public, max-age=300, s-maxage=600';
  return jsonResponse(payload, 200, {
    'Cache-Control': cacheControl,
  });
}
