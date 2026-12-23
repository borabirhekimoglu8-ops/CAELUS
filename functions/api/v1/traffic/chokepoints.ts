/**
 * `GET /api/v1/traffic/chokepoints[?id=chokepoint1|suez]`
 *
 * Returns last 30 days of daily transit estimates, 7-day average vs 1-year baseline,
 * z-score, and disruption flag (`|z| > 2`) for the 24 IMF PortWatch global chokepoints.
 *
 * Terms & attribution: IMF PortWatch (`https://portwatch.imf.org`, ArcGIS FeatureServer
 * `Daily_Chokepoints_Data`, non-commercial attribution under IMF Copyright & Terms; see
 * `docs/data-sources.md`). Responses are aggressively edge-cached (3600 s) so we stay
 * well within PortWatch rate limits and avoid automated bulk downloads.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import {
  PORTWATCH_24_CHOKEPOINTS,
  PORTWATCH_DAILY_CHOKEPOINTS_URL,
  PORTWATCH_SOURCE_LABEL,
  computeChokepointMetrics,
  parseArcGisChokepointFeatures,
  type ChokepointDef,
  type ChokepointSummary,
  type PortWatchDailyTransitRow,
} from '../../../../src/domain/portwatch/portwatch';
import { fetchJsonWithTimeout, sha256Hex } from '../_live_maritime_edge';

interface ArcGisQueryResponse {
  features?: Array<{ attributes?: Record<string, unknown> }>;
  error?: { code?: number; message?: string };
}

export interface ChokepointsFetchOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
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

export async function buildChokepointsPayload(
  filterIdRaw: string | null,
  options: ChokepointsFetchOptions = {}
) {
  const nowMs = (options.nowFn ?? (() => Date.now()))();
  const nowIso = new Date(nowMs).toISOString();
  const filter = (filterIdRaw || '').trim().toLowerCase();

  let selected: readonly ChokepointDef[] = PORTWATCH_24_CHOKEPOINTS;
  if (filter) {
    const match = PORTWATCH_24_CHOKEPOINTS.filter(
      (c) => c.portid.toLowerCase() === filter || c.slug.toLowerCase() === filter
    );
    if (match.length > 0) selected = match;
  }

  const oneYearAgo = new Date(nowMs - 370 * 86_400_000).toISOString().slice(0, 10);
  const groupSize = selected.length === 1 ? 1 : 5;
  const groups: ChokepointDef[][] = [];
  for (let i = 0; i < selected.length; i += groupSize) {
    groups.push(selected.slice(i, i + groupSize));
  }

  const batchResults = await Promise.all(
    groups.map((grp) =>
      queryChokepointDailyRows(
        grp.map((g) => g.portid),
        oneYearAgo,
        options.fetchFn
      )
    )
  );

  const allRows: PortWatchDailyTransitRow[] = [];
  let anyUpstreamOk = false;
  let anyRateLimited = false;
  for (const res of batchResults) {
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
    source_url: 'https://portwatch.imf.org',
    fetched_at: nowIso,
    sha256: sha,
    count: chokepoints.length,
    chokepoint_count: chokepoints.length,
    disrupted_count: disruptedCount,
    chokepoints,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const idParam = url.searchParams.get('id') || url.searchParams.get('slug');
  const payload = await buildChokepointsPayload(idParam);
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=1800, s-maxage=3600',
  });
}
