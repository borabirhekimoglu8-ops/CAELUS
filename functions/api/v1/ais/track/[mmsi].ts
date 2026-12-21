import { ensureD1Schema } from '../../../_d1_migrate';
import { jsonResponse, type PagesContext } from '../../../_shared';
import {
  AIS_HISTORY_SOURCES,
  type AisHistorySourceId,
  type AisTrackPoint,
  type AisVesselTrackReply,
} from '../../../../../src/contracts/aisHistory';

const ALLOWED_SOURCES = new Set<string>(AIS_HISTORY_SOURCES);
const DEFAULT_HOURS = 24;
const MAX_HOURS = 192;
const MS_PER_HOUR = 3_600_000;

function parseHoursParam(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return DEFAULT_HOURS;
  if (!/^\d{1,3}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 1 || n > MAX_HOURS) return null;
  return n;
}

/**
 * Prompt 26.2 (21.6): `GET /api/v1/ais/track/:mmsi?hours=24`
 * Returns only recorded fixes from `ais_track_points` — never back-projected or estimated points.
 */
export async function onRequestGet(context: PagesContext<{ mmsi?: string }>): Promise<Response> {
  const url = new URL(context.request.url);
  const paramMmsi = (context.params?.mmsi ?? url.pathname.split('/').pop() ?? '').trim();
  if (!/^\d{9}$/.test(paramMmsi)) {
    return jsonResponse({ ok: false, error: 'INVALID_MMSI' }, 400);
  }

  const requestedHours = parseHoursParam(url.searchParams.get('hours'));
  if (requestedHours === null) {
    return jsonResponse({ ok: false, error: 'INVALID_HOURS' }, 400);
  }

  const db = context.env?.DB;
  if (!db) {
    const empty: AisVesselTrackReply = {
      ok: true,
      mmsi: paramMmsi,
      requestedHours,
      firstObservedUtc: null,
      coverageHours: 0,
      points: [],
    };
    return jsonResponse(empty, 200, { 'Cache-Control': 'no-store' });
  }

  await ensureD1Schema(db);
  const nowMs = Date.now();
  const cutoffIso = new Date(nowMs - requestedHours * MS_PER_HOUR).toISOString();

  const { results } = await db
    .prepare(
      `SELECT bucket_utc, observed_utc, lat, lon, sog_kn, cog_deg, nav_status, source
         FROM ais_track_points
        WHERE mmsi = ? AND observed_utc >= ?
        ORDER BY bucket_utc ASC`
    )
    .bind(paramMmsi, cutoffIso)
    .all<{
      bucket_utc: string;
      observed_utc: string;
      lat: number;
      lon: number;
      sog_kn: number | null;
      cog_deg: number | null;
      nav_status: number | null;
      source: string;
    }>();

  const points: AisTrackPoint[] = [];
  for (const row of results ?? []) {
    if (!ALLOWED_SOURCES.has(row.source)) continue;
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    points.push({
      bucketUtc: row.bucket_utc,
      observedUtc: row.observed_utc,
      lat,
      lon,
      sogKn: row.sog_kn === null || row.sog_kn === undefined ? null : Number(row.sog_kn),
      cogDeg: row.cog_deg === null || row.cog_deg === undefined ? null : Number(row.cog_deg),
      navStatus:
        row.nav_status === null || row.nav_status === undefined
          ? null
          : Math.trunc(Number(row.nav_status)),
      source: row.source as AisHistorySourceId,
    });
  }

  const firstObservedUtc = points.length > 0 ? points[0].observedUtc : null;
  let coverageHours = 0;
  if (firstObservedUtc) {
    const firstMs = Date.parse(firstObservedUtc);
    if (Number.isFinite(firstMs)) {
      const elapsedH = Math.max(0.1, (nowMs - firstMs) / MS_PER_HOUR);
      coverageHours = Math.min(requestedHours, Number(elapsedH.toFixed(1)));
    }
  }

  const reply = {
    ok: true,
    mmsi: paramMmsi,
    requestedHours,
    firstObservedUtc,
    coverageHours,
    points,
  } satisfies AisVesselTrackReply;

  return jsonResponse(reply, 200, { 'Cache-Control': 'no-store' });
}
