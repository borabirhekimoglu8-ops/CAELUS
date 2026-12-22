/**
 * Prompt 26.3 (23.2): `GET /api/v1/ais/replay?bbox=west,south,east,north&at=ISO`
 *
 * Reads observed positions from `ais_track_points` within ±10 minutes of `at`, deduplicated
 * per MMSI to the single recorded fix closest in time (never interpolated), capped at 2,000 ships.
 * Behind the existing `sea_twin_beta` feature flag.
 */
import { z } from 'zod';
import { ensureD1Schema } from '../../_d1_migrate';
import { jsonResponse, type PagesContext } from '../../_shared';
import {
  AIS_TRACK_RETENTION_DAYS,
  isAllowedHistorySource,
  toTenMinuteBucketUtc,
} from '../_ais_history';
import { loadRuntimeFeatureFlags } from '../flags';
import {
  AIS_REPLAY_MAX_SHIPS,
  AIS_REPLAY_WINDOW_MINUTES,
  type AisHistorySourceId,
  type AisReplayReply,
  type AisReplayShip,
} from '../../../../src/contracts/aisHistory';

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const MAX_FUTURE_SKEW_MS = 60_000;
const MMSI_RE = /^\d{9}$/;

const ReplayQuerySchema = z.object({
  bbox: z.string().trim().min(1),
  at: z.string().trim().min(1),
});

function parseBboxParam(raw: string): [number, number, number, number] | null {
  const parts = raw.split(',').map((p) => p.trim());
  if (parts.length !== 4) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [west, south, east, north] = nums as [number, number, number, number];
  if (south < -90 || north > 90 || south > north) return null;
  if (west < -180 || west > 180 || east < -180 || east > 180) return null;
  return [west, south, east, north];
}

interface ReplayRow {
  mmsi: string;
  bucket_utc: string;
  observed_utc: string;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  nav_status: number | null;
  source: string;
}

interface FirstObsRow {
  first_obs: string | null;
  distinct_days: number;
}

interface CoverageSummaryRow {
  first_day: string | null;
  days: number;
}

export async function onRequestGet(
  context: PagesContext,
  deps: { nowMs?: number } = {}
): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_twin_beta) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_twin_beta' }, 404);
  }

  const url = new URL(context.request.url);
  const queryCheck = ReplayQuerySchema.safeParse({
    bbox: url.searchParams.get('bbox') ?? '',
    at: url.searchParams.get('at') ?? '',
  });
  if (!queryCheck.success) {
    const firstPath = queryCheck.error.issues[0]?.path[0];
    return jsonResponse(
      { ok: false, error: firstPath === 'at' ? 'INVALID_AT' : 'INVALID_BBOX' },
      400
    );
  }

  const bbox = parseBboxParam(queryCheck.data.bbox);
  if (!bbox) {
    return jsonResponse({ ok: false, error: 'INVALID_BBOX' }, 400);
  }

  const atMs = Date.parse(queryCheck.data.at);
  if (!Number.isFinite(atMs)) {
    return jsonResponse({ ok: false, error: 'INVALID_AT' }, 400);
  }

  const nowMs = deps.nowMs ?? Date.now();
  if (atMs > nowMs + MAX_FUTURE_SKEW_MS) {
    return jsonResponse({ ok: false, error: 'INVALID_AT_FUTURE' }, 400);
  }
  if (atMs < nowMs - AIS_TRACK_RETENTION_DAYS * MS_PER_DAY) {
    return jsonResponse({ ok: false, error: 'AT_OUTSIDE_RETENTION' }, 400);
  }

  const atUtc = new Date(atMs).toISOString();
  const db = context.env?.DB;
  if (!db) {
    const empty = {
      ok: true,
      atUtc,
      windowMinutes: AIS_REPLAY_WINDOW_MINUTES,
      bbox,
      maxShips: AIS_REPLAY_MAX_SHIPS,
      truncated: false,
      coverage: {
        firstRecordedUtc: null,
        firstDay: null,
        recordedDays: 0,
      },
      weatherHistoryAvailable: false,
      ships: [],
    } satisfies AisReplayReply;
    return jsonResponse(empty, 200, { 'Cache-Control': 'no-store' });
  }

  await ensureD1Schema(db);

  const [west, south, east, north] = bbox;
  const minMs = atMs - AIS_REPLAY_WINDOW_MINUTES * MS_PER_MINUTE;
  const maxMs = atMs + AIS_REPLAY_WINDOW_MINUTES * MS_PER_MINUTE;
  const minIso = new Date(minMs).toISOString();
  const maxIso = new Date(maxMs).toISOString();
  const minBucketIso = toTenMinuteBucketUtc(minMs);
  const maxBucketIso = toTenMinuteBucketUtc(maxMs);

  const lonClause = west <= east ? '(lon >= ? AND lon <= ?)' : '(lon >= ? OR lon <= ?)';

  const sql = `
    WITH ranked AS (
      SELECT mmsi, bucket_utc, observed_utc, lat, lon, sog_kn, cog_deg, nav_status, source,
             ROW_NUMBER() OVER (
               PARTITION BY mmsi
               ORDER BY ABS(julianday(observed_utc) - julianday(?)) ASC, observed_utc DESC
             ) AS rn
        FROM ais_track_points
       WHERE bucket_utc >= ? AND bucket_utc <= ?
         AND observed_utc >= ? AND observed_utc <= ?
         AND lat >= ? AND lat <= ?
         AND ${lonClause}
    )
    SELECT mmsi, bucket_utc, observed_utc, lat, lon, sog_kn, cog_deg, nav_status, source
      FROM ranked
     WHERE rn = 1
     ORDER BY ABS(julianday(observed_utc) - julianday(?)) ASC, mmsi ASC
     LIMIT ${AIS_REPLAY_MAX_SHIPS + 1}
  `;

  const [replayRes, firstObsRow, covRow] = await Promise.all([
    db
      .prepare(sql)
      .bind(atUtc, minBucketIso, maxBucketIso, minIso, maxIso, south, north, west, east, atUtc)
      .all<ReplayRow>(),
    db
      .prepare(
        // Buckets are observed_utc rounded down to 10 minutes, so the first bucket holds the first fix.
        // Steps from day to day on the bucket index: this runs on every move of the replay slider.
        `WITH RECURSIVE days(day) AS (
           SELECT substr(MIN(bucket_utc), 1, 10) FROM ais_track_points
           UNION ALL
           SELECT (SELECT substr(MIN(p.bucket_utc), 1, 10) FROM ais_track_points p
                    WHERE p.bucket_utc >= date(days.day, '+1 day'))
             FROM days WHERE days.day IS NOT NULL
         )
         SELECT (SELECT MIN(observed_utc) FROM ais_track_points
                  WHERE bucket_utc = (SELECT MIN(bucket_utc) FROM ais_track_points)) AS first_obs,
                (SELECT COUNT(day) FROM days) AS distinct_days`
      )
      .first<FirstObsRow>(),
    db
      .prepare(
        `SELECT MIN(day_utc) AS first_day,
                COUNT(DISTINCT day_utc) AS days
           FROM ais_history_coverage
          WHERE points > 0`
      )
      .first<CoverageSummaryRow>(),
  ]);

  const rawRows = replayRes.results ?? [];
  const validShips: AisReplayShip[] = [];
  for (const row of rawRows) {
    if (!MMSI_RE.test(row.mmsi) || !isAllowedHistorySource(row.source)) continue;
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    validShips.push({
      mmsi: row.mmsi,
      lat,
      lon,
      sogKn: row.sog_kn === null || row.sog_kn === undefined ? null : Number(row.sog_kn),
      cogDeg: row.cog_deg === null || row.cog_deg === undefined ? null : Number(row.cog_deg),
      navStatus:
        row.nav_status === null || row.nav_status === undefined
          ? null
          : Math.trunc(Number(row.nav_status)),
      source: row.source as AisHistorySourceId,
      bucketUtc: row.bucket_utc,
      observedUtc: row.observed_utc,
    });
  }

  const truncated = validShips.length > AIS_REPLAY_MAX_SHIPS;
  const ships = truncated ? validShips.slice(0, AIS_REPLAY_MAX_SHIPS) : validShips;

  const firstRecordedUtc = firstObsRow?.first_obs ?? null;
  const covFirstDay = covRow?.first_day ?? null;
  const covDays = Number(covRow?.days ?? 0);
  const trackDays = Number(firstObsRow?.distinct_days ?? 0);
  const firstDay =
    covFirstDay && /^\d{4}-\d{2}-\d{2}$/.test(covFirstDay)
      ? covFirstDay
      : firstRecordedUtc && /^\d{4}-\d{2}-\d{2}/.test(firstRecordedUtc)
        ? firstRecordedUtc.slice(0, 10)
        : null;
  const recordedDays = Math.max(covDays, trackDays);

  const reply = {
    ok: true,
    atUtc,
    windowMinutes: AIS_REPLAY_WINDOW_MINUTES,
    bbox,
    maxShips: AIS_REPLAY_MAX_SHIPS,
    truncated,
    coverage: {
      firstRecordedUtc,
      firstDay,
      recordedDays,
    },
    weatherHistoryAvailable: false,
    ships,
  } satisfies AisReplayReply;

  return jsonResponse(reply, 200, { 'Cache-Control': 'no-store' });
}
