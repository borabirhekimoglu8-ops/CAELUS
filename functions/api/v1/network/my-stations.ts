/**
 * CAELUS Ağı — My Station & Contributor Programme Status (`GET /api/v1/network/my-stations`).
 *
 * Returns stations linked to the signed-in company account OR a single station queried by
 * `?station_id=stn_...` (with zero operator PII), including live 7-day progress toward the
 * CAELUS Pro contributor unlock (`>= 10 vessels/day` average and `>= 90%` uptime over 7 days).
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { currentUser } from '../company/_auth';
import { roundPublicCoord } from './_crypto';
import {
  evaluateContributorProStatus,
  PRO_UNLOCK_MIN_UPTIME_RATIO,
  PRO_UNLOCK_MIN_VESSELS_PER_DAY,
} from './ingest';
import { ensureCaelusNetworkSchema } from './_schema';

interface MyStationRow {
  id: string;
  label: string | null;
  station_kind: 'shore' | 'ship' | 'desktop';
  lat_rounded: number | null;
  lon_rounded: number | null;
  location_opt_in: number;
  status: 'active' | 'quarantined';
  quarantine_reason: string | null;
  total_messages: number;
  total_dropped: number;
  max_range_nm: number;
  pro_unlocked: number;
  created_utc: string;
  last_seen_utc: string | null;
  company_id: string | null;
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
      signed_in: false,
      company_pro_unlocked: false,
      thresholds: {
        min_avg_vessels_per_day: PRO_UNLOCK_MIN_VESSELS_PER_DAY,
        min_uptime_7d_pct: Math.round(PRO_UNLOCK_MIN_UPTIME_RATIO * 100),
      },
      stations: [],
      fetched_at_utc: nowIso,
    });
  }

  await ensureCaelusNetworkSchema(db);
  const url = new URL(context.request.url);
  const requestedStationId = (url.searchParams.get('station_id') || '').trim();

  let signedIn = false;
  const companyIds: string[] = [];
  try {
    const user = await currentUser(db, context.request);
    if (user) {
      signedIn = true;
      const mems = await db
        .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
        .bind(user.id)
        .all<{ company_id: string }>();
      for (const m of mems.results ?? []) companyIds.push(m.company_id);
    }
  } catch {
    // ignore if company tables not yet created
  }

  const rows: MyStationRow[] = [];
  if (requestedStationId && /^stn_[0-9a-f]{24}$/.test(requestedStationId)) {
    const row = await db
      .prepare(
        `SELECT id, label, station_kind, lat_rounded, lon_rounded, location_opt_in, status,
                quarantine_reason, total_messages, total_dropped, max_range_nm, pro_unlocked,
                created_utc, last_seen_utc, company_id
           FROM network_stations WHERE id = ?`
      )
      .bind(requestedStationId)
      .first<MyStationRow>();
    if (row) rows.push(row);
  } else if (companyIds.length > 0) {
    const placeholders = companyIds.map(() => '?').join(',');
    const res = await db
      .prepare(
        `SELECT id, label, station_kind, lat_rounded, lon_rounded, location_opt_in, status,
                quarantine_reason, total_messages, total_dropped, max_range_nm, pro_unlocked,
                created_utc, last_seen_utc, company_id
           FROM network_stations
          WHERE company_id IN (${placeholders})
          ORDER BY last_seen_utc DESC`
      )
      .bind(...companyIds)
      .all<MyStationRow>();
    rows.push(...(res.results ?? []));
  }

  const enriched = [];
  let companyProUnlocked = false;
  for (const s of rows) {
    const eval7d = await evaluateContributorProStatus(db, s.id, nowMs);
    const unlocked = s.status === 'active' && (s.pro_unlocked === 1 || eval7d.pro_unlocked);
    if (unlocked && s.company_id && companyIds.includes(s.company_id)) {
      companyProUnlocked = true;
    }
    enriched.push({
      station_id: s.id,
      label: s.label ?? s.id.slice(0, 12),
      station_kind: s.station_kind,
      status: s.status,
      quarantine_reason: s.quarantine_reason,
      public_lat: s.lat_rounded !== null ? roundPublicCoord(s.lat_rounded) : null,
      public_lon: s.lon_rounded !== null ? roundPublicCoord(s.lon_rounded) : null,
      location_opt_in: s.location_opt_in === 1,
      linked_to_company: Boolean(s.company_id),
      total_messages: s.total_messages ?? 0,
      total_dropped: s.total_dropped ?? 0,
      range_nm: Number((s.max_range_nm ?? 0).toFixed(1)),
      avg_vessels_per_day_7d: eval7d.avg_unique_vessels_per_day,
      uptime_7d_pct: eval7d.uptime_7d_pct,
      active_hours_7d: eval7d.active_hours_7d,
      pro_unlocked: unlocked,
      created_utc: s.created_utc,
      last_seen_utc: s.last_seen_utc,
    });
  }

  return jsonResponse({
    ok: true,
    signed_in: signedIn,
    company_pro_unlocked: companyProUnlocked,
    thresholds: {
      min_avg_vessels_per_day: PRO_UNLOCK_MIN_VESSELS_PER_DAY,
      min_uptime_7d_pct: Math.round(PRO_UNLOCK_MIN_UPTIME_RATIO * 100),
    },
    stations: enriched,
    fetched_at_utc: nowIso,
  });
}
