/**
 * `GET /api/v1/ports/activity?unlocode=NLRTM[&portid=port1114]`
 *
 * Resolves PortWatch port coverage for the selected UN/LOCODE (or explicit PortWatch `portid`)
 * and returns last 30 days of daily port calls + trend, explicitly labelled as
 * `estimate from satellite AIS (IMF PortWatch)`.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import {
  PORTWATCH_DAILY_PORTS_URL,
  PORTWATCH_PORTS_DB_URL,
  PORTWATCH_SOURCE_LABEL,
  computePortActivityMetrics,
  parseArcGisPortFeatures,
} from '../../../../src/domain/portwatch/portwatch';
import { rawFetchJson, sha256Hex } from '../_live_maritime_edge';
import { guardedFetchJson, type UpstreamResult } from '../../_upstream_guard';

interface ArcGisResp {
  features?: Array<{ attributes?: Record<string, unknown> }>;
  error?: { code?: number; message?: string };
}

export interface PortActivityOptions {
  fetchFn?: typeof fetch;
  nowFn?: () => number;
}

/** PortWatch updates daily: a copy is fresh for an hour and may be shown, labelled, for 6 more. */
const PORTWATCH_FRESH_SEC = 3600;
const PORTWATCH_STALE_SEC = 6 * 3600;

async function fetchArcGis(url: string, fetchFn?: typeof fetch): Promise<UpstreamResult<ArcGisResp>> {
  if (fetchFn) {
    try {
      const resp = await fetchFn(url, { method: 'GET', headers: { Accept: 'application/json' } });
      if (!resp.ok) return { data: null, fetchedAt: null, state: 'unavailable', source: 'portwatch' };
      return { data: (await resp.json()) as ArcGisResp, fetchedAt: null, state: 'fresh', source: 'portwatch' };
    } catch {
      return { data: null, fetchedAt: null, state: 'unavailable', source: 'portwatch' };
    }
  }
  return guardedFetchJson<ArcGisResp>(url, () => rawFetchJson<ArcGisResp>(url, 6000, {}, PORTWATCH_FRESH_SEC), {
    freshSec: PORTWATCH_FRESH_SEC,
    staleSec: PORTWATCH_STALE_SEC,
  });
}

export async function buildPortActivityPayload(
  unlocodeRaw: string | null,
  portIdRaw: string | null,
  options: PortActivityOptions = {}
) {
  const nowMs = (options.nowFn ?? (() => Date.now()))();
  const nowIso = new Date(nowMs).toISOString();
  const unlocode = (unlocodeRaw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  let portid = (portIdRaw || '').trim().replace(/[^a-zA-Z0-9_]/g, '');
  let portname = unlocode || portid;

  let rateLimited = false;
  if (!portid && /^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) {
    const lookupParams = new URLSearchParams({
      where: `LOCODE='${unlocode}'`,
      outFields: 'portid,portname,LOCODE,country',
      returnGeometry: 'false',
      resultRecordCount: '5',
      f: 'json',
    });
    const lookupUrl = `${PORTWATCH_PORTS_DB_URL}?${lookupParams.toString()}`;
    const lookupResult = await fetchArcGis(lookupUrl, options.fetchFn);
    const lookup = lookupResult.data;
    if (lookup?.error?.code === 429 || lookupResult.state === 'rate_limited') rateLimited = true;
    const first = lookup?.features?.[0]?.attributes;
    if (first && typeof first.portid === 'string') {
      portid = first.portid.trim();
      portname = typeof first.portname === 'string' ? first.portname.trim() : portname;
    }
  }

  if (!portid) {
    return {
      ok: !rateLimited,
      covered: false,
      rate_limited: rateLimited,
      unlocode: unlocode || null,
      estimate_label: PORTWATCH_SOURCE_LABEL,
      source_url: 'https://portwatch.imf.org',
      fetched_at: nowIso,
      activity: null,
    };
  }

  const startIso = new Date(nowMs - 45 * 86_400_000).toISOString().slice(0, 10);
  const dailyParams = new URLSearchParams({
    where: `portid='${portid}' AND date >= DATE '${startIso}'`,
    outFields: 'date,portid,portname,portcalls,import,export',
    orderByFields: 'date ASC',
    resultRecordCount: '100',
    f: 'json',
  });
  const dailyUrl = `${PORTWATCH_DAILY_PORTS_URL}?${dailyParams.toString()}`;
  const dailyResult = await fetchArcGis(dailyUrl, options.fetchFn);
  const dailyResp = dailyResult.data;
  if (dailyResp?.error?.code === 429 || dailyResult.state === 'rate_limited') rateLimited = true;
  const rows = parseArcGisPortFeatures(dailyResp?.features);
  const activity = computePortActivityMetrics(portid, portname, unlocode || null, rows, dailyUrl);
  const sha = await sha256Hex(`PORT_ACT|${portid}|${activity.latestDate ?? ''}|${activity.daily30d.length}`);

  return {
    ok: rows.length > 0,
    covered: rows.length > 0,
    rate_limited: rateLimited,
    unlocode: unlocode || null,
    estimate_label: PORTWATCH_SOURCE_LABEL,
    source_url: dailyUrl,
    // When the daily figures come from the shared cache, this is when PortWatch was read, and
    // `stale` says the copy is older than an hour (Prompt 18.5).
    fetched_at: dailyResult.fetchedAt ?? nowIso,
    stale: dailyResult.state === 'stale',
    sha256: sha,
    activity,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const payload = await buildPortActivityPayload(q.get('unlocode'), q.get('portid'));
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=1800, s-maxage=3600',
  });
}
