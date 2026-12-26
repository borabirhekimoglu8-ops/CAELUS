/**
 * Prompt 26.1: CAELUS AIS History Store recorder & coverage queries.
 *
 * Called from the existing 5-minute cron trigger in `deploy/cloudflare/worker-app.ts`.
 * Strictly uses keyless free sources (`openwaters`, `digitraffic`, `caelus-network`),
 * records one point per ship per 10-minute bucket when movement > 0.05 NM or `nav_status`
 * changes, tracks port-call arrivals/departures against `public/data/ports_index.json`,
 * enforces a hard 35,000 writes/day cap via `ais_history_coverage`, and prunes track points
 * older than 21 days and port calls older than 400 days.
 */
import { ensureD1Schema } from '../_d1_migrate';
import {
  fetchAssetFromContext,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type KvNamespaceLike,
  type PagesEnv,
} from '../_shared';
import {
  fetchLiveAisTrafficPayload,
  fetchOpenWatersAegeanMarmaraAis,
  haversineNm,
  type LiveAisVesselTarget,
} from './_live_maritime_edge';
import type { CacheLike } from '../_upstream_guard';
import {
  AIS_HISTORY_SOURCES,
  type AisHistoryCoverageReply,
  type AisHistorySourceCoverage,
  type AisHistorySourceId,
} from '../../../src/contracts/aisHistory';

export const AIS_HISTORY_BUCKET_MS = 10 * 60 * 1000;
export const AIS_HISTORY_MAX_FIX_AGE_MS = 2 * 60 * 60 * 1000;
export const AIS_HISTORY_MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
export const AIS_HISTORY_MIN_MOVE_NM = 0.05;
export const AIS_PORT_ARRIVAL_MAX_SOG_KN = 0.5;
export const AIS_PORT_RADIUS_NM = 1.5;
export const AIS_HISTORY_DAILY_WRITE_CAP = 35_000;
/** At the full daily write cap (735,000 rows, at most ~470 bytes each measured on Dec 22) this stays near 350 of D1's free 500 MB. */
export const AIS_TRACK_RETENTION_DAYS = 21;
export const AIS_PORT_CALL_RETENTION_DAYS = 400;

const ALLOWED_SOURCES = new Set<string>(AIS_HISTORY_SOURCES);
const QUERY_CHUNK_SIZE = 75;

export interface AisHistoryInputFix {
  mmsi: string;
  imo?: string | null;
  ship_type?: number | null;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  nav_status: number | null;
  source: AisHistorySourceId;
  /** The fix's own observation timestamp (ISO 8601 UTC), never the write time. */
  observed_utc: string;
}

export interface PortGeoEntry {
  unlocode: string;
  lat: number;
  lon: number;
  /** Optional closed or open ring of `[lon, lat]` coordinates when a port polygon is available. */
  polygon?: ReadonlyArray<readonly [number, number]>;
}

export interface AisHistoryCronResult {
  ok: boolean;
  writtenPoints: number;
  openedPortCalls: number;
  closedPortCalls: number;
  skippedOldOrInvalid: number;
  skippedStationaryOrDup: number;
  skippedCap: boolean;
  capRemainingAfter: number;
  prunedTrackPoints: boolean;
  prunedPortCalls: boolean;
}

export interface RecordAisHistoryOptions {
  nowMs?: number;
  /** Optional fixture fixes; when omitted, reads the Worker's live keyless sources + D1 network positions. */
  fixes?: readonly AisHistoryInputFix[];
  /** Optional port entries; when omitted, loads `/data/ports_index.json` via `fetchAssetFromContext`. */
  ports?: readonly PortGeoEntry[];
  /** Optional override for daily write cap (defaults to `AIS_HISTORY_DAILY_WRITE_CAP = 35_000`). */
  dailyWriteCap?: number;
}

interface PortSpatialIndex {
  byCell: Map<string, PortGeoEntry[]>;
  count: number;
}

let cachedPortIndex: PortSpatialIndex | null = null;

export function clearAisHistoryPortCacheForTests(): void {
  cachedPortIndex = null;
}

export function isAllowedHistorySource(src: string | null | undefined): src is AisHistorySourceId {
  return typeof src === 'string' && ALLOWED_SOURCES.has(src);
}

/** Floor `observedMs` to the start of its 10-minute UTC bucket (ISO 8601). */
export function toTenMinuteBucketUtc(observedMs: number): string {
  const bucketMs = Math.floor(observedMs / AIS_HISTORY_BUCKET_MS) * AIS_HISTORY_BUCKET_MS;
  return new Date(bucketMs).toISOString();
}

/** Standard ray-casting point-in-polygon test on `[lon, lat]` vertices. */
export function isPointInPolygon(
  lat: number,
  lon: number,
  polygon: ReadonlyArray<readonly [number, number]>
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function buildPortSpatialIndex(ports: readonly PortGeoEntry[]): PortSpatialIndex {
  const byCell = new Map<string, PortGeoEntry[]>();
  let count = 0;
  for (const p of ports) {
    if (!p.unlocode || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const key = `${Math.floor(p.lat)},${Math.floor(p.lon)}`;
    const bucket = byCell.get(key);
    if (bucket) bucket.push(p);
    else byCell.set(key, [p]);
    count += 1;
  }
  return { byCell, count };
}

/** Finds the port containing `(lat, lon)` via polygon containment or within `AIS_PORT_RADIUS_NM` (1.5 NM). */
export function findPortAtPosition(
  lat: number,
  lon: number,
  index: PortSpatialIndex | null
): string | null {
  if (!index || index.count === 0) return null;
  const latCell = Math.floor(lat);
  const lonCell = Math.floor(lon);
  let bestUnlocode: string | null = null;
  let bestDistNm = Number.POSITIVE_INFINITY;

  for (let dLat = -1; dLat <= 1; dLat += 1) {
    for (let dLon = -1; dLon <= 1; dLon += 1) {
      const candidates = index.byCell.get(`${latCell + dLat},${lonCell + dLon}`);
      if (!candidates) continue;
      for (const port of candidates) {
        if (port.polygon && port.polygon.length >= 3 && isPointInPolygon(lat, lon, port.polygon)) {
          return port.unlocode;
        }
        const dist = haversineNm(lat, lon, port.lat, port.lon);
        if (dist <= AIS_PORT_RADIUS_NM && dist < bestDistNm) {
          bestDistNm = dist;
          bestUnlocode = port.unlocode;
        }
      }
    }
  }
  return bestUnlocode;
}

async function loadPortSpatialIndex(
  env: PagesEnv,
  injectedPorts?: readonly PortGeoEntry[]
): Promise<PortSpatialIndex> {
  if (injectedPorts) {
    return buildPortSpatialIndex(injectedPorts);
  }
  if (cachedPortIndex) return cachedPortIndex;

  try {
    const resp = await fetchAssetFromContext(
      { request: new Request('https://caelus.local/api/v1/ais/history/coverage'), env, params: {} },
      '/data/ports_index.json'
    );
    if (resp && resp.ok) {
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('text/html')) {
        const parsed = (await resp.json()) as
          | { ports?: Array<Record<string, unknown>> }
          | Array<Record<string, unknown>>;
        const rawList = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.ports)
            ? parsed.ports
            : [];
        const entries: PortGeoEntry[] = [];
        for (const r of rawList) {
          const code = typeof r.unlocode === 'string' ? r.unlocode.trim().toUpperCase() : '';
          const lat = typeof r.lat === 'number' ? r.lat : Number(r.lat);
          const lon = typeof r.lon === 'number' ? r.lon : Number(r.lon);
          if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(code) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
            continue;
          }
          const polygon = Array.isArray(r.polygon)
            ? (r.polygon as Array<readonly [number, number]>)
            : undefined;
          entries.push({ unlocode: code, lat, lon, polygon });
        }
        cachedPortIndex = buildPortSpatialIndex(entries);
        return cachedPortIndex;
      }
    }
  } catch {
    // Asset unavailable in isolated test environment; caller receives empty index without fabricating ports.
  }
  return buildPortSpatialIndex([]);
}

function normalizeImo(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  return /^\d{7}$/.test(digits) ? digits : null;
}

function targetToFix(v: LiveAisVesselTarget): AisHistoryInputFix | null {
  if (!isAllowedHistorySource(v.source_id)) return null;
  const observed = v.reported_at_utc || '';
  if (!observed) return null;
  const mmsi = String(v.mmsi || '').replace(/\D/g, '');
  if (!/^\d{6,15}$/.test(mmsi)) return null;
  if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon)) return null;
  return {
    mmsi,
    imo: normalizeImo(v.imo),
    ship_type: typeof v.ship_type_code === 'number' && Number.isFinite(v.ship_type_code) ? v.ship_type_code : null,
    lat: v.lat,
    lon: v.lon,
    sog_kn: Number.isFinite(v.sog_knots) ? v.sog_knots : null,
    cog_deg: Number.isFinite(v.cog_deg) ? v.cog_deg : null,
    nav_status: typeof v.nav_status === 'number' && Number.isFinite(v.nav_status) ? v.nav_status : null,
    source: v.source_id,
    observed_utc: observed,
  };
}

interface NetworkVesselRow {
  mmsi: string;
  imo: string | null;
  ship_type: number | null;
  nav_status: number | null;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  reported_utc: string;
}

async function gatherLiveCronFixes(
  env: PagesEnv,
  db: D1DatabaseLike,
  nowMs: number
): Promise<AisHistoryInputFix[]> {
  const cutoffIso = new Date(nowMs - AIS_HISTORY_MAX_FIX_AGE_MS).toISOString();
  const [owResult, liveResult, netResult] = await Promise.allSettled([
    fetchOpenWatersAegeanMarmaraAis(),
    fetchLiveAisTrafficPayload(env),
    db
      .prepare(
        `SELECT mmsi, imo, ship_type, nav_status, lat, lon, sog_kn, cog_deg, reported_utc
         FROM network_vessel_positions
         WHERE reported_utc >= ?
         ORDER BY reported_utc DESC
         LIMIT 1000`
      )
      .bind(cutoffIso)
      .all<NetworkVesselRow>(),
  ]);

  const collected: AisHistoryInputFix[] = [];
  if (netResult.status === 'fulfilled') {
    for (const r of netResult.value.results ?? []) {
      const mmsi = String(r.mmsi || '').replace(/\D/g, '');
      if (!/^\d{6,15}$/.test(mmsi) || !Number.isFinite(r.lat) || !Number.isFinite(r.lon)) continue;
      collected.push({
        mmsi,
        imo: normalizeImo(r.imo),
        ship_type: typeof r.ship_type === 'number' && Number.isFinite(r.ship_type) ? r.ship_type : null,
        lat: r.lat,
        lon: r.lon,
        sog_kn: typeof r.sog_kn === 'number' && Number.isFinite(r.sog_kn) ? r.sog_kn : null,
        cog_deg: typeof r.cog_deg === 'number' && Number.isFinite(r.cog_deg) ? r.cog_deg : null,
        nav_status: typeof r.nav_status === 'number' && Number.isFinite(r.nav_status) ? r.nav_status : null,
        source: 'caelus-network',
        observed_utc: r.reported_utc,
      });
    }
  }
  if (liveResult.status === 'fulfilled') {
    for (const v of liveResult.value.vessels) {
      const fix = targetToFix(v);
      if (fix) collected.push(fix);
    }
  }
  if (owResult.status === 'fulfilled') {
    for (const v of owResult.value) {
      const fix = targetToFix(v);
      if (fix) collected.push(fix);
    }
  }
  return collected;
}

interface NormalizedFix {
  mmsi: string;
  imo: string | null;
  ship_type: number | null;
  lat: number;
  lon: number;
  sog_kn: number | null;
  cog_deg: number | null;
  nav_status: number | null;
  source: AisHistorySourceId;
  observed_utc: string;
  observedMs: number;
  bucket_utc: string;
  day_utc: string;
}

interface LatestTrackRow {
  mmsi: string;
  bucket_utc: string;
  lat: number;
  lon: number;
  nav_status: number | null;
}

interface OpenPortCallRow {
  mmsi: string;
  unlocode: string;
  arrived_utc: string;
}

async function fetchLatestTrackPoints(
  db: D1DatabaseLike,
  mmsis: readonly string[]
): Promise<Map<string, LatestTrackRow>> {
  const map = new Map<string, LatestTrackRow>();
  if (mmsis.length === 0) return map;
  const queries: Array<Promise<{ results: LatestTrackRow[] }>> = [];
  for (let i = 0; i < mmsis.length; i += QUERY_CHUNK_SIZE) {
    const chunk = mmsis.slice(i, i + QUERY_CHUNK_SIZE);
    // One key lookup per ship. A GROUP BY here read every stored point of every ship on each tick and,
    // with the ship count below, used up D1's free 5 million row reads a day.
    queries.push(
      db
        .prepare(
          `SELECT t.mmsi, t.bucket_utc, t.lat, t.lon, t.nav_status
           FROM json_each(?) j
           CROSS JOIN ais_track_points t
           WHERE t.mmsi = j.value
             AND t.bucket_utc = (SELECT MAX(p.bucket_utc) FROM ais_track_points p WHERE p.mmsi = j.value)`
        )
        .bind(JSON.stringify(chunk))
        .all<LatestTrackRow>()
    );
  }
  const chunks = await Promise.all(queries);
  for (const res of chunks) {
    for (const r of res.results ?? []) {
      map.set(r.mmsi, r);
    }
  }
  return map;
}

/** How many of `mmsis` have no point from `source` on `day` yet. Must run before today's insert. */
async function countShipsNewToday(
  db: D1DatabaseLike,
  source: AisHistorySourceId,
  day: string,
  mmsis: readonly string[]
): Promise<number> {
  const dayStart = `${day}T00:00:00.000Z`;
  const dayEnd = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n
       FROM json_each(?) j
       WHERE NOT EXISTS (
         SELECT 1 FROM ais_track_points p
         WHERE p.mmsi = j.value AND p.bucket_utc >= ? AND p.bucket_utc < ? AND p.source = ?
       )`
    )
    .bind(JSON.stringify(mmsis), dayStart, dayEnd, source)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/**
 * Which of `fixes` already have a point in their own ten-minute bucket. A fix at or after its ship's
 * newest point is settled by that point, so only late fixes are looked up, each by its full key.
 * Reading every bucket of the last two hours for every ship was the largest part of D1's daily row reads.
 */
async function fetchExistingBuckets(
  db: D1DatabaseLike,
  fixes: readonly NormalizedFix[],
  latest: ReadonlyMap<string, LatestTrackRow>
): Promise<Set<string>> {
  const existing = new Set<string>();
  const late: Array<[string, string]> = [];
  for (const fix of fixes) {
    const newest = latest.get(fix.mmsi)?.bucket_utc;
    if (newest === undefined || fix.bucket_utc > newest) continue;
    if (fix.bucket_utc === newest) existing.add(`${fix.mmsi}|${newest}`);
    else late.push([fix.mmsi, fix.bucket_utc]);
  }
  if (late.length === 0) return existing;
  const res = await db
    .prepare(
      `SELECT t.mmsi, t.bucket_utc
       FROM json_each(?) j
       CROSS JOIN ais_track_points t
       WHERE t.mmsi = json_extract(j.value, '$[0]') AND t.bucket_utc = json_extract(j.value, '$[1]')`
    )
    .bind(JSON.stringify(late))
    .all<{ mmsi: string; bucket_utc: string }>();
  for (const row of res.results ?? []) existing.add(`${row.mmsi}|${row.bucket_utc}`);
  return existing;
}

async function fetchOpenPortCalls(
  db: D1DatabaseLike,
  mmsis: readonly string[]
): Promise<Map<string, OpenPortCallRow[]>> {
  const map = new Map<string, OpenPortCallRow[]>();
  if (mmsis.length === 0) return map;
  const queries: Array<Promise<{ results: OpenPortCallRow[] }>> = [];
  for (let i = 0; i < mmsis.length; i += QUERY_CHUNK_SIZE) {
    const chunk = mmsis.slice(i, i + QUERY_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    queries.push(
      db
        .prepare(
          `SELECT mmsi, unlocode, arrived_utc
           FROM ais_port_calls
           WHERE departed_utc IS NULL AND mmsi IN (${placeholders})
           ORDER BY arrived_utc ASC`
        )
        .bind(...chunk)
        .all<OpenPortCallRow>()
    );
  }
  const chunks = await Promise.all(queries);
  for (const res of chunks) {
    for (const r of res.results ?? []) {
      const list = map.get(r.mmsi);
      if (list) list.push(r);
      else map.set(r.mmsi, [r]);
    }
  }
  return map;
}

/**
 * Runs one 5-minute AIS history recording + retention tick against D1.
 */
export async function recordAisHistoryCronTick(
  env: PagesEnv,
  options: RecordAisHistoryOptions = {}
): Promise<AisHistoryCronResult> {
  const db = env?.DB;
  if (!db) {
    return {
      ok: false,
      writtenPoints: 0,
      openedPortCalls: 0,
      closedPortCalls: 0,
      skippedOldOrInvalid: 0,
      skippedStationaryOrDup: 0,
      skippedCap: false,
      capRemainingAfter: 0,
      prunedTrackPoints: false,
      prunedPortCalls: false,
    };
  }

  await ensureD1Schema(db);

  const nowMs =
    typeof options.nowMs === 'number' && Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const dailyWriteCap = Math.max(0, options.dailyWriteCap ?? AIS_HISTORY_DAILY_WRITE_CAP);
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);

  // 1. Retention cleanup (one DELETE per table per cron run).
  const trackCutoffUtc = new Date(nowMs - AIS_TRACK_RETENTION_DAYS * 86_400_000).toISOString();
  const portCallCutoffUtc = new Date(nowMs - AIS_PORT_CALL_RETENTION_DAYS * 86_400_000).toISOString();
  await db.batch([
    db.prepare('DELETE FROM ais_track_points WHERE bucket_utc < ?').bind(trackCutoffUtc),
    db.prepare('DELETE FROM ais_port_calls WHERE arrived_utc < ?').bind(portCallCutoffUtc),
  ]);

  // 2. Check today's write cap from `ais_history_coverage` before collecting/inserting.
  const todayRow = await db
    .prepare('SELECT COALESCE(SUM(points), 0) AS total FROM ais_history_coverage WHERE day_utc = ?')
    .bind(todayUtc)
    .first<{ total: number }>();
  const alreadyWrittenToday = Number(todayRow?.total ?? 0);
  let remainingBudget = Math.max(0, dailyWriteCap - alreadyWrittenToday);

  if (remainingBudget <= 0) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'caelus_ais_history_cap',
        day_utc: todayUtc,
        written_today: alreadyWrittenToday,
        cap: dailyWriteCap,
      })
    );
    return {
      ok: true,
      writtenPoints: 0,
      openedPortCalls: 0,
      closedPortCalls: 0,
      skippedOldOrInvalid: 0,
      skippedStationaryOrDup: 0,
      skippedCap: true,
      capRemainingAfter: 0,
      prunedTrackPoints: true,
      prunedPortCalls: true,
    };
  }

  // 3. Collect positions and validate `observed_utc` (must be fix time, <= 2 h old).
  const rawFixes = options.fixes ?? (await gatherLiveCronFixes(env, db, nowMs));
  let skippedOldOrInvalid = 0;
  const byMmsiBucket = new Map<string, NormalizedFix>();

  for (const fix of rawFixes) {
    const mmsi = String(fix.mmsi || '').replace(/\D/g, '');
    if (
      !/^\d{6,15}$/.test(mmsi) ||
      !isAllowedHistorySource(fix.source) ||
      !Number.isFinite(fix.lat) ||
      !Number.isFinite(fix.lon) ||
      fix.lat < -90 ||
      fix.lat > 90 ||
      fix.lon < -180 ||
      fix.lon > 180
    ) {
      skippedOldOrInvalid += 1;
      continue;
    }

    const obsMs = Date.parse(fix.observed_utc);
    if (!Number.isFinite(obsMs)) {
      skippedOldOrInvalid += 1;
      continue;
    }
    const ageMs = nowMs - obsMs;
    if (ageMs > AIS_HISTORY_MAX_FIX_AGE_MS || ageMs < -AIS_HISTORY_MAX_FUTURE_SKEW_MS) {
      skippedOldOrInvalid += 1;
      continue;
    }

    const observedUtc = new Date(obsMs).toISOString();
    const bucketUtc = toTenMinuteBucketUtc(obsMs);
    const key = `${mmsi}|${bucketUtc}`;
    const norm: NormalizedFix = {
      mmsi,
      imo: normalizeImo(fix.imo),
      ship_type: typeof fix.ship_type === 'number' && Number.isFinite(fix.ship_type) ? Math.trunc(fix.ship_type) : null,
      lat: fix.lat,
      lon: fix.lon,
      sog_kn: typeof fix.sog_kn === 'number' && Number.isFinite(fix.sog_kn) ? fix.sog_kn : null,
      cog_deg: typeof fix.cog_deg === 'number' && Number.isFinite(fix.cog_deg) ? fix.cog_deg : null,
      nav_status: typeof fix.nav_status === 'number' && Number.isFinite(fix.nav_status) ? Math.trunc(fix.nav_status) : null,
      source: fix.source,
      observed_utc: observedUtc,
      observedMs: obsMs,
      bucket_utc: bucketUtc,
      day_utc: bucketUtc.slice(0, 10),
    };

    const prev = byMmsiBucket.get(key);
    if (!prev || norm.observedMs > prev.observedMs) {
      byMmsiBucket.set(key, {
        ...norm,
        imo: norm.imo ?? prev?.imo ?? null,
        ship_type: norm.ship_type ?? prev?.ship_type ?? null,
      });
    } else if (prev) {
      prev.imo = prev.imo ?? norm.imo;
      prev.ship_type = prev.ship_type ?? norm.ship_type;
    }
  }

  const candidates = [...byMmsiBucket.values()].sort(
    (a, b) => a.observedMs - b.observedMs || a.mmsi.localeCompare(b.mmsi)
  );
  if (candidates.length === 0) {
    return {
      ok: true,
      writtenPoints: 0,
      openedPortCalls: 0,
      closedPortCalls: 0,
      skippedOldOrInvalid,
      skippedStationaryOrDup: 0,
      skippedCap: false,
      capRemainingAfter: remainingBudget,
      prunedTrackPoints: true,
      prunedPortCalls: true,
    };
  }

  const uniqueMmsis = [...new Set(candidates.map((c) => c.mmsi))];
  const [latestMap, openCallsMap, portIndex] = await Promise.all([
    fetchLatestTrackPoints(db, uniqueMmsis),
    fetchOpenPortCalls(db, uniqueMmsis),
    loadPortSpatialIndex(env, options.ports),
  ]);
  const existingBuckets = await fetchExistingBuckets(db, candidates, latestMap);

  const statements: D1PreparedStatementLike[] = [];
  const insertedBySourceDay = new Map<string, { source: AisHistorySourceId; day: string; count: number; mmsis: Set<string> }>();
  let writtenPoints = 0;
  let openedPortCalls = 0;
  let closedPortCalls = 0;
  let skippedStationaryOrDup = 0;
  let hitCap = false;

  for (const fix of candidates) {
    // Track-point write decision: 1 point per 10-min bucket, only if moved > 0.05 NM or nav_status changed.
    const bucketKey = `${fix.mmsi}|${fix.bucket_utc}`;
    const latest = latestMap.get(fix.mmsi);
    let shouldWriteTrack = true;
    if (existingBuckets.has(bucketKey)) {
      shouldWriteTrack = false;
    } else if (latest) {
      const movedNm = haversineNm(latest.lat, latest.lon, fix.lat, fix.lon);
      const navChanged = (latest.nav_status ?? null) !== (fix.nav_status ?? null);
      if (movedNm <= AIS_HISTORY_MIN_MOVE_NM && !navChanged) {
        shouldWriteTrack = false;
      }
    }

    if (shouldWriteTrack) {
      if (remainingBudget <= 0) {
        hitCap = true;
      } else {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO ais_track_points
               (mmsi, bucket_utc, lat, lon, sog_kn, cog_deg, nav_status, source, observed_utc)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              fix.mmsi,
              fix.bucket_utc,
              fix.lat,
              fix.lon,
              fix.sog_kn,
              fix.cog_deg,
              fix.nav_status,
              fix.source,
              fix.observed_utc
            )
        );
        remainingBudget -= 1;
        writtenPoints += 1;
        existingBuckets.add(bucketKey);
        if (!latest || fix.bucket_utc >= latest.bucket_utc) {
          latestMap.set(fix.mmsi, {
            mmsi: fix.mmsi,
            bucket_utc: fix.bucket_utc,
            lat: fix.lat,
            lon: fix.lon,
            nav_status: fix.nav_status,
          });
        }
        const sdKey = `${fix.source}|${fix.day_utc}`;
        const prevSd = insertedBySourceDay.get(sdKey);
        if (prevSd) {
          prevSd.count += 1;
          prevSd.mmsis.add(fix.mmsi);
        } else {
          insertedBySourceDay.set(sdKey, { source: fix.source, day: fix.day_utc, count: 1, mmsis: new Set([fix.mmsi]) });
        }
      }
    } else {
      skippedStationaryOrDup += 1;
    }

    // Port-call detection: arrival = first point with SOG < 0.5 kn inside port (polygon or <= 1.5 NM);
    // departure = first point outside after arrival.
    const matchedPort = findPortAtPosition(fix.lat, fix.lon, portIndex);
    const activeCalls = openCallsMap.get(fix.mmsi) ?? [];

    // Close any open call whose port no longer contains this fix.
    for (let i = activeCalls.length - 1; i >= 0; i -= 1) {
      const openCall = activeCalls[i];
      if (matchedPort !== openCall.unlocode && Date.parse(fix.observed_utc) > Date.parse(openCall.arrived_utc)) {
        if (remainingBudget <= 0) {
          hitCap = true;
          break;
        }
        statements.push(
          db
            .prepare(
              `UPDATE ais_port_calls
               SET departed_utc = ?
               WHERE mmsi = ? AND unlocode = ? AND arrived_utc = ? AND departed_utc IS NULL`
            )
            .bind(fix.observed_utc, fix.mmsi, openCall.unlocode, openCall.arrived_utc)
        );
        remainingBudget -= 1;
        closedPortCalls += 1;
        activeCalls.splice(i, 1);
      }
    }

    // Open a new port call when inside a port with SOG < 0.5 kn and no open call there.
    if (
      matchedPort !== null &&
      fix.sog_kn !== null &&
      fix.sog_kn < AIS_PORT_ARRIVAL_MAX_SOG_KN &&
      !activeCalls.some((c) => c.unlocode === matchedPort)
    ) {
      if (remainingBudget <= 0) {
        hitCap = true;
      } else {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO ais_port_calls
               (mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source)
               VALUES (?, ?, ?, ?, ?, NULL, ?)`
            )
            .bind(fix.mmsi, fix.imo, fix.ship_type, matchedPort, fix.observed_utc, fix.source)
        );
        remainingBudget -= 1;
        openedPortCalls += 1;
        const nextList = openCallsMap.get(fix.mmsi) ?? [];
        nextList.push({ mmsi: fix.mmsi, unlocode: matchedPort, arrived_utc: fix.observed_utc });
        openCallsMap.set(fix.mmsi, nextList);
      }
    }
  }

  const touchedDays = [...insertedBySourceDay.values()];
  const newShipCounts = await Promise.all(
    touchedDays.map((entry) => countShipsNewToday(db, entry.source, entry.day, [...entry.mmsis]))
  );

  if (statements.length > 0) {
    await db.batch(statements);
  }

  // 4. Update `ais_history_coverage` per touched `(source, day_utc)` with exact point and distinct ship increments.
  if (touchedDays.length > 0) {
    const covReads = touchedDays.map(async (entry, i) => {
      const existingCov = await db
        .prepare('SELECT points, ships FROM ais_history_coverage WHERE source = ? AND day_utc = ?')
        .bind(entry.source, entry.day)
        .first<{ points: number; ships: number }>();
      const nextPoints = Number(existingCov?.points ?? 0) + entry.count;
      const nextShips = Number(existingCov?.ships ?? 0) + newShipCounts[i];
      return db
        .prepare(
          `INSERT INTO ais_history_coverage (source, day_utc, points, ships)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(source, day_utc) DO UPDATE SET
             points = excluded.points,
             ships = excluded.ships`
        )
        .bind(entry.source, entry.day, nextPoints, nextShips);
    });
    const covStatements = await Promise.all(covReads);
    await db.batch(covStatements);
  }

  if (hitCap) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'caelus_ais_history_cap',
        day_utc: todayUtc,
        written_today: alreadyWrittenToday + writtenPoints + openedPortCalls + closedPortCalls,
        cap: dailyWriteCap,
      })
    );
  }

  return {
    ok: true,
    writtenPoints,
    openedPortCalls,
    closedPortCalls,
    skippedOldOrInvalid,
    skippedStationaryOrDup,
    skippedCap: hitCap,
    capRemainingAfter: remainingBudget,
    prunedTrackPoints: true,
    prunedPortCalls: true,
  };
}

interface CoverageAggregateRow {
  source: string;
  first_day: string;
  days: number;
  points: number;
  max_daily_ships: number;
}

interface DistinctShipRow {
  source: string;
  distinct_ships: number;
}

const DISTINCT_SHIPS_CACHE_KEY = 'https://caelus.internal/ais-history/distinct-ships/v1';
const DISTINCT_SHIPS_CACHE_S = 24 * 60 * 60;

const DISTINCT_SHIPS_KV_KEY = 'cache:ais-distinct-ships:v1';

/** The count shared by every edge location, when it is less than a day old. */
async function readSharedDistinctShips(kv: KvNamespaceLike | undefined, nowMs: number): Promise<DistinctShipRow[] | null> {
  try {
    const buf = await kv?.get(DISTINCT_SHIPS_KV_KEY, 'arrayBuffer');
    if (!buf) return null;
    const saved = JSON.parse(new TextDecoder().decode(buf)) as { countedAtMs?: number; rows?: DistinctShipRow[] };
    const fresh = typeof saved.countedAtMs === 'number' && nowMs - saved.countedAtMs < DISTINCT_SHIPS_CACHE_S * 1000;
    return fresh && Array.isArray(saved.rows) ? saved.rows : null;
  } catch {
    return null;
  }
}

/**
 * Distinct ships per source over the whole track table. It reads every row, so the count is kept for a
 * day at the edge and, because each edge location has its own cache, also in KV for all of them.
 */
async function readDistinctShips(db: D1DatabaseLike, kv?: KvNamespaceLike): Promise<DistinctShipRow[]> {
  const cache = (globalThis as { caches?: { default?: CacheLike } }).caches?.default;
  const key = new Request(DISTINCT_SHIPS_CACHE_KEY);
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return (await hit.json()) as DistinctShipRow[];
  const nowMs = Date.now();
  let rows = await readSharedDistinctShips(kv, nowMs);
  if (!rows) {
    const res = await db
      .prepare(
        `SELECT source, COUNT(DISTINCT mmsi) AS distinct_ships
         FROM ais_track_points
         GROUP BY source`
      )
      .all<DistinctShipRow>();
    rows = res.results ?? [];
    await kv
      ?.put(DISTINCT_SHIPS_KV_KEY, new TextEncoder().encode(JSON.stringify({ countedAtMs: nowMs, rows })))
      .catch(() => undefined);
  }
  await cache
    ?.put(
      key,
      new Response(JSON.stringify(rows), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${DISTINCT_SHIPS_CACHE_S}` },
      })
    )
    .catch(() => undefined);
  return rows;
}

export async function readAisHistoryCoverage(
  db: D1DatabaseLike | undefined,
  kv?: KvNamespaceLike
): Promise<AisHistoryCoverageReply> {
  if (!db) {
    return { sources: [] } satisfies AisHistoryCoverageReply;
  }
  await ensureD1Schema(db);
  const [aggRes, shipRes] = await Promise.all([
    db
      .prepare(
        `SELECT source,
                MIN(day_utc) AS first_day,
                COUNT(*) AS days,
                COALESCE(SUM(points), 0) AS points,
                COALESCE(MAX(ships), 0) AS max_daily_ships
         FROM ais_history_coverage
         WHERE points > 0
         GROUP BY source
         ORDER BY source ASC`
      )
      .all<CoverageAggregateRow>(),
    readDistinctShips(db, kv),
  ]);

  const distinctBySource = new Map<string, number>();
  for (const r of shipRes) {
    distinctBySource.set(r.source, Number(r.distinct_ships ?? 0));
  }

  const sources: AisHistorySourceCoverage[] = [];
  for (const r of aggRes.results ?? []) {
    if (!isAllowedHistorySource(r.source)) continue;
    sources.push({
      source: r.source,
      firstDay: r.first_day,
      days: Number(r.days ?? 0),
      points: Number(r.points ?? 0),
      ships: Math.max(Number(r.max_daily_ships ?? 0), distinctBySource.get(r.source) ?? 0),
    });
  }

  return { sources } satisfies AisHistoryCoverageReply;
}
