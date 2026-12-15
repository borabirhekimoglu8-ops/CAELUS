/**
 * CAELUS Ağı — Public Coverage Map & Network Health (`GET /api/v1/network/coverage`).
 *
 * Privacy guarantee:
 *  - Never publishes operator identity, email, user ID, or company ID.
 *  - Station coordinates are rounded to 0.1° unless the host explicitly opted in (`location_opt_in = 1`).
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { AIS_EXPIRED_MS } from '../ais/_providers/types';
import { roundPublicCoord } from './_crypto';
import {
  PRO_UNLOCK_MIN_UPTIME_RATIO,
  PRO_UNLOCK_MIN_VESSELS_PER_DAY,
  PRO_UNLOCK_WINDOW_HOURS,
} from './ingest';
import { ensureCaelusNetworkSchema } from './_schema';

interface StationCoverageRow {
  id: string;
  label: string | null;
  station_kind: 'shore' | 'ship' | 'desktop';
  lat_rounded: number | null;
  lon_rounded: number | null;
  exact_lat: number | null;
  exact_lon: number | null;
  location_opt_in: number;
  status: 'active' | 'quarantined';
  total_messages: number;
  total_dropped: number;
  max_range_nm: number;
  pro_unlocked: number;
  last_seen_utc: string | null;
}

export async function onRequestGet(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  const nowMs = (opts.nowFn ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const db = context.env?.DB;

  if (!db) {
    return jsonResponse({
      ok: true,
      db_bound: false,
      active_stations: 0,
      quarantined_stations: 0,
      live_vessels: 0,
      messages_last_hour: 0,
      stations: [],
      free_tier_capacity: {
        d1_daily_write_limit: 100_000,
        worker_daily_request_limit: 100_000,
        estimated_max_raw_messages_per_day_free_plan: 1_800_000,
        aggregation_window_s: 60,
      },
      contributor_programme: {
        min_avg_vessels_per_day: PRO_UNLOCK_MIN_VESSELS_PER_DAY,
        min_uptime_7d_pct: Math.round(PRO_UNLOCK_MIN_UPTIME_RATIO * 100),
      },
      fetched_at_utc: nowIso,
    });
  }

  await ensureCaelusNetworkSchema(db);
  const cutoffVesselUtc = new Date(nowMs - AIS_EXPIRED_MS).toISOString();
  const cutoff24hBucket = new Date(nowMs - 24 * 3_600_000).toISOString().slice(0, 13);
  const cutoff7dBucket = new Date(nowMs - PRO_UNLOCK_WINDOW_HOURS * 3_600_000).toISOString().slice(0, 13);
  const currentHourBucket = nowIso.slice(0, 13);

  const [stationsRes, hourlyRes, vesselsCountRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, label, station_kind, lat_rounded, lon_rounded, exact_lat, exact_lon,
                location_opt_in, status, total_messages, total_dropped, max_range_nm,
                pro_unlocked, last_seen_utc
           FROM network_stations
          ORDER BY last_seen_utc DESC
          LIMIT 250`
      )
      .all<StationCoverageRow>(),
    db
      .prepare(
        `SELECT station_id, hour_bucket, messages_ok, messages_dropped, unique_mmsis_json, max_range_nm
           FROM network_station_hourly
          WHERE hour_bucket >= ?`
      )
      .bind(cutoff7dBucket)
      .all<{
        station_id: string;
        hour_bucket: string;
        messages_ok: number;
        messages_dropped: number;
        unique_mmsis_json: string;
        max_range_nm: number;
      }>(),
    db
      .prepare('SELECT COUNT(*) AS cnt FROM network_vessel_positions WHERE reported_utc >= ?')
      .bind(cutoffVesselUtc)
      .first<{ cnt: number }>(),
  ]);

  const hourlyByStation = new Map<
    string,
    {
      msgLastHour: number;
      unique24h: Set<string>;
      activeHours7d: number;
      maxRangeNm: number;
    }
  >();

  let totalMessagesLastHour = 0;
  for (const h of hourlyRes.results ?? []) {
    let agg = hourlyByStation.get(h.station_id);
    if (!agg) {
      agg = { msgLastHour: 0, unique24h: new Set<string>(), activeHours7d: 0, maxRangeNm: 0 };
      hourlyByStation.set(h.station_id, agg);
    }
    if ((h.messages_ok ?? 0) > 0) agg.activeHours7d += 1;
    if (h.max_range_nm > agg.maxRangeNm) agg.maxRangeNm = h.max_range_nm;
    if (h.hour_bucket === currentHourBucket) {
      agg.msgLastHour += h.messages_ok ?? 0;
      totalMessagesLastHour += h.messages_ok ?? 0;
    }
    if (h.hour_bucket >= cutoff24hBucket) {
      try {
        const arr = JSON.parse(h.unique_mmsis_json || '[]') as unknown;
        if (Array.isArray(arr)) {
          for (const m of arr) if (typeof m === 'string') agg.unique24h.add(m);
        }
      } catch {
        // ignore
      }
    }
  }

  let activeStations = 0;
  let quarantinedStations = 0;
  const publicStations = [];

  for (const s of stationsRes.results ?? []) {
    if (s.status === 'quarantined') {
      quarantinedStations += 1;
      continue;
    }
    activeStations += 1;
    const h = hourlyByStation.get(s.id);
    const optIn = s.location_opt_in === 1;
    const lat = optIn && s.exact_lat !== null ? s.exact_lat : s.lat_rounded !== null ? roundPublicCoord(s.lat_rounded) : null;
    const lon = optIn && s.exact_lon !== null ? s.exact_lon : s.lon_rounded !== null ? roundPublicCoord(s.lon_rounded) : null;
    const uptime7dPct = Number((((h?.activeHours7d ?? 0) / PRO_UNLOCK_WINDOW_HOURS) * 100).toFixed(1));

    publicStations.push({
      station_id: s.id,
      label: s.label ?? s.id.slice(0, 12),
      station_kind: s.station_kind,
      lat,
      lon,
      precision_deg: optIn ? 0.0001 : 0.1,
      messages_per_hour: h?.msgLastHour ?? 0,
      unique_vessels_24h: h?.unique24h.size ?? 0,
      range_nm: Number(Math.max(s.max_range_nm ?? 0, h?.maxRangeNm ?? 0).toFixed(1)),
      uptime_7d_pct: uptime7dPct,
      total_messages: s.total_messages ?? 0,
      pro_unlocked: s.pro_unlocked === 1,
      last_seen_utc: s.last_seen_utc,
    });
  }

  return jsonResponse({
    ok: true,
    db_bound: true,
    active_stations: activeStations,
    quarantined_stations: quarantinedStations,
    live_vessels: Number(vesselsCountRes?.cnt ?? 0),
    messages_last_hour: totalMessagesLastHour,
    stations: publicStations,
    free_tier_capacity: {
      d1_daily_write_limit: 100_000,
      worker_daily_request_limit: 100_000,
      estimated_max_raw_messages_per_day_free_plan: 1_800_000,
      aggregation_window_s: 60,
    },
    contributor_programme: {
      min_avg_vessels_per_day: PRO_UNLOCK_MIN_VESSELS_PER_DAY,
      min_uptime_7d_pct: Math.round(PRO_UNLOCK_MIN_UPTIME_RATIO * 100),
    },
    fetched_at_utc: nowIso,
  });
}
