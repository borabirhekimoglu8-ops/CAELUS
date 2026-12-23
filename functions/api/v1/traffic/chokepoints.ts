/**
 * `GET /api/v1/traffic/chokepoints[?id=chokepoint1|suez]`
 *
 * Serves the daily pre-built pack (`world-data-latest/portwatch_chokepoints.json`, mirrored in KV)
 * for all 24 IMF PortWatch global chokepoints — zero request paths call IMF PortWatch directly.
 * Keeps every existing field and `?id=` filter, separates `observed_utc` (data date) from
 * `fetched_utc` (pack build time), and adds the shared `source` status block.
 */

import { jsonResponse, type PagesContext, type PagesEnv } from '../../_shared';
import {
  PORTWATCH_24_CHOKEPOINTS,
  PORTWATCH_CHOKEPOINTS_PACK_URL,
  PORTWATCH_DAILY_CHOKEPOINTS_URL,
  PORTWATCH_PORTAL_URL,
  PORTWATCH_SOURCE_LABEL,
  computeChokepointMetrics,
  evaluatePortWatchPackSource,
  isPortWatchChokepointsPack,
  parseArcGisChokepointFeatures,
  type ChokepointDef,
  type ChokepointSummary,
  type PortWatchChokepointsPack,
  type PortWatchDailyTransitRow,
  type WorldSourceMeta,
} from '../../../../src/domain/portwatch/portwatch';
import { fetchJsonWithTimeout, sha256Hex } from '../_live_maritime_edge';
import { withReleaseMirror } from '../_release_mirror';

interface ArcGisQueryResponse {
  features?: Array<{ attributes?: Record<string, unknown> }>;
  error?: { code?: number; message?: string };
}

export interface ChokepointsFetchOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

export interface ChokepointsPackOptions {
  env?: Pick<PagesEnv, 'CAELUS_FLAGS'>;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

export interface ChokepointsReplyPayload {
  ok: boolean;
  rate_limited: boolean;
  estimate_label: string;
  source_url: string;
  fetched_at: string;
  observed_at: string | null;
  stale: boolean;
  sha256: string;
  count: number;
  chokepoint_count: number;
  disrupted_count: number;
  chokepoints: ChokepointSummary[];
  source: WorldSourceMeta;
}

function selectChokepointDefs(filterIdRaw: string | null): readonly ChokepointDef[] {
  const filter = (filterIdRaw || '').trim().toLowerCase();
  if (!filter) return PORTWATCH_24_CHOKEPOINTS;
  const match = PORTWATCH_24_CHOKEPOINTS.filter(
    (c) => c.portid.toLowerCase() === filter || c.slug.toLowerCase() === filter
  );
  return match.length > 0 ? match : PORTWATCH_24_CHOKEPOINTS;
}

function emptyChokepointSummaries(selected: readonly ChokepointDef[]): ChokepointSummary[] {
  return selected.map((def) =>
    computeChokepointMetrics(
      def,
      [],
      `${PORTWATCH_DAILY_CHOKEPOINTS_URL}?where=portid%3D'${def.portid}'&f=json`
    )
  );
}

/**
 * Reads the daily published chokepoints pack from `world-data-latest/portwatch_chokepoints.json`
 * (via KV mirror when present). Never contacts PortWatch / ArcGIS directly.
 */
export async function loadChokepointsPackPayload(
  filterIdRaw: string | null,
  options: ChokepointsPackOptions = {}
): Promise<ChokepointsReplyPayload> {
  const nowMs = (options.nowFn ?? (() => Date.now()))();
  const nowIso = new Date(nowMs).toISOString();
  const selected = selectChokepointDefs(filterIdRaw);
  const selectedIds = new Set(selected.map((d) => d.portid));

  const mirroredFetch = withReleaseMirror(options.env, options.fetchFn ?? fetch);
  let pack: PortWatchChokepointsPack | null = null;
  let errorReason: string | null = null;

  try {
    const resp = await mirroredFetch(PORTWATCH_CHOKEPOINTS_PACK_URL, {
      cf: { cacheTtlByStatus: { '200-299': 600, '404': 10, '500-599': 0 }, cacheEverything: true },
    } as RequestInit);
    if (!resp.ok) {
      errorReason = resp.status === 404 ? 'PACK_NOT_BUILT' : `PACK_HTTP_${resp.status}`;
    } else {
      const parsed: unknown = await resp.json().catch(() => null);
      if (isPortWatchChokepointsPack(parsed) && parsed.chokepoints.length > 0) {
        pack = parsed;
      } else {
        errorReason = 'INVALID_PACK';
      }
    }
  } catch {
    errorReason = 'UPSTREAM_DOWN';
  }

  const source = evaluatePortWatchPackSource(pack, nowMs, errorReason);
  const chokepoints: ChokepointSummary[] = pack
    ? pack.chokepoints.filter((cp) => selectedIds.has(cp.portid))
    : emptyChokepointSummaries(selected);

  const ok = pack !== null && chokepoints.length > 0;
  const disruptedCount = chokepoints.filter((c) => c.disruption).length;
  const fetchedAt = pack ? pack.fetched_utc : nowIso;
  const sha = await sha256Hex(
    `CHOKEPOINTS|${fetchedAt}|${source.observed_utc ?? ''}|${chokepoints.length}|${disruptedCount}|${chokepoints[0]?.latestDate ?? ''}`
  );

  return {
    ok,
    rate_limited: false,
    estimate_label: pack?.estimate_label ?? PORTWATCH_SOURCE_LABEL,
    source_url: pack?.source_url ?? PORTWATCH_PORTAL_URL,
    fetched_at: fetchedAt,
    observed_at: source.observed_utc,
    stale: source.stale,
    sha256: sha,
    count: chokepoints.length,
    chokepoint_count: chokepoints.length,
    disrupted_count: disruptedCount,
    chokepoints,
    source,
  };
}

async function queryChokepointDailyRows(
  portIds: string[],
  startIsoDate: string,
  fetchFn?: typeof fetch
): Promise<{ rows: PortWatchDailyTransitRow[]; queryUrl: string; ok: boolean; rateLimited: boolean }> {
  const inClause = portIds.map((id) => `'${id.replace(/[^a-zA-Z0-9_]/g, '')}'`).join(',');
  const where = `portid IN (${inClause}) AND date >= DATE '${startIsoDate}'`;
  const params = new URLSearchParams({
    where,
    outFields: 'date,portid,portname,n_total,capacity',
    orderByFields: 'date ASC',
    resultRecordCount: '2000',
    f: 'json',
  });
  const url = `${PORTWATCH_DAILY_CHOKEPOINTS_URL}?${params.toString()}`;

  let data: ArcGisQueryResponse | null = null;
  if (fetchFn) {
    try {
      const resp = await fetchFn(url, { method: 'GET', headers: { Accept: 'application/json' } });
      if (resp.ok) data = (await resp.json()) as ArcGisQueryResponse;
    } catch {
      data = null;
    }
  } else {
    data = await fetchJsonWithTimeout<ArcGisQueryResponse>(url, 6500, {}, 3600);
  }

  const rateLimited = data?.error?.code === 429;
  if (!data || data.error || !Array.isArray(data.features)) {
    return { rows: [], queryUrl: url, ok: false, rateLimited };
  }
  return {
    rows: parseArcGisChokepointFeatures(data.features),
    queryUrl: url,
    ok: true,
    rateLimited: false,
  };
}

/**
 * Direct PortWatch helper retained for offline fixture tests; request handlers must use
 * `loadChokepointsPackPayload` so no request path reaches PortWatch.
 */
export async function buildChokepointsPayload(
  filterIdRaw: string | null,
  options: ChokepointsFetchOptions = {}
) {
  const nowMs = (options.nowFn ?? (() => Date.now()))();
  const nowIso = new Date(nowMs).toISOString();
  const selected = selectChokepointDefs(filterIdRaw);

  const oneYearAgo = new Date(nowMs - 370 * 86_400_000).toISOString().slice(0, 10);
  const groupSize = selected.length === 1 ? 1 : 5;
  const groups: ChokepointDef[][] = [];
  for (let i = 0; i < selected.length; i += groupSize) {
    groups.push(selected.slice(i, i + groupSize));
  }

  const allRows: PortWatchDailyTransitRow[] = [];
  let anyUpstreamOk = false;
  let anyRateLimited = false;
  for (const grp of groups) {
    const res = await queryChokepointDailyRows(
      grp.map((g) => g.portid),
      oneYearAgo,
      options.fetchFn
    );
    if (res.ok) anyUpstreamOk = true;
    if (res.rateLimited) anyRateLimited = true;
    allRows.push(...res.rows);
  }

  const chokepoints: ChokepointSummary[] = selected.map((def) =>
    computeChokepointMetrics(
      def,
      allRows.filter((r) => r.portid === def.portid),
      `${PORTWATCH_DAILY_CHOKEPOINTS_URL}?where=portid%3D'${def.portid}'&f=json`
    )
  );

  const disruptedCount = chokepoints.filter((c) => c.disruption).length;
  const sha = await sha256Hex(
    `CHOKEPOINTS|${nowIso}|${chokepoints.length}|${disruptedCount}|${chokepoints[0]?.latestDate ?? ''}`
  );

  return {
    ok: anyUpstreamOk,
    rate_limited: anyRateLimited,
    estimate_label: PORTWATCH_SOURCE_LABEL,
    source_url: PORTWATCH_PORTAL_URL,
    fetched_at: nowIso,
    sha256: sha,
    count: chokepoints.length,
    chokepoint_count: chokepoints.length,
    disrupted_count: disruptedCount,
    chokepoints,
  };
}

export async function onRequestGet(
  context: PagesContext,
  fetchFn?: typeof fetch,
  nowFn?: () => number
): Promise<Response> {
  const url = new URL(context.request.url);
  const idParam = url.searchParams.get('id') || url.searchParams.get('slug');
  const payload = await loadChokepointsPackPayload(idParam, {
    env: context.env,
    fetchFn,
    nowFn,
  });
  const cacheControl = !payload.ok
    ? 'no-store'
    : payload.source.stale
      ? 'public, max-age=60, s-maxage=60'
      : 'public, max-age=300, s-maxage=600';
  return jsonResponse(payload, 200, {
    'Cache-Control': cacheControl,
  });
}
