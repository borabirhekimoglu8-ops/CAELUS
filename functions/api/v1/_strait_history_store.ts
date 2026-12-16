import { isDesktopAppOrigin } from '../_desktop_origin';
import { jsonResponse, type D1DatabaseLike, type PagesContext, type PagesEnv } from '../_shared';
import {
  fetchStraitWatchPayload,
  STRAIT_DEFS,
  type StraitWatchPayload,
  type StraitWatchSummary,
} from './_straits_watch_edge';

/** 7 günlük sunucu tarafı zaman serisi saklama süresi (ms). */
export const STRAIT_HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** 5 dakikalık cron aralığının 2 katından uzun boşluklar açıkça `gaps` altında bildirilir. */
export const STRAIT_HISTORY_GAP_THRESHOLD_MS = 10 * 60 * 1000;

export const STRAIT_HISTORY_SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS strait_trend_samples (
  strait_id TEXT NOT NULL,
  ts_ms INTEGER NOT NULL,
  ts_iso TEXT NOT NULL,
  in_transit INTEGER NOT NULL,
  queue_total INTEGER NOT NULL,
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  observed_at_iso TEXT NOT NULL,
  PRIMARY KEY (strait_id, ts_ms)
);
CREATE INDEX IF NOT EXISTS idx_strait_trend_strait_ts
  ON strait_trend_samples (strait_id, ts_ms ASC);
`;

const VALID_STRAIT_IDS = new Set<string>(STRAIT_DEFS.map((d) => d.id));
const initializedDbs = new WeakSet<object>();

export interface StraitHistoryPoint {
  ts: string;
  ts_ms: number;
  in_transit: number;
  queue_total: number;
  risk_score: number;
  risk_level: 'normal' | 'elevated' | 'high';
  provenance: {
    source_url: string;
    source_sha256: string;
    observed_at_iso: string;
  };
}

export interface StraitHistoryGap {
  from_iso: string;
  to_iso: string;
  duration_minutes: number;
}

export interface StraitHistoryResponse {
  ok: boolean;
  data_status: 'CANLI' | 'VERİ YOK';
  strait: string;
  hours: number;
  window_start_iso: string;
  window_end_iso: string;
  cadence_minutes: number;
  retention_days: number;
  point_count: number;
  points: StraitHistoryPoint[];
  gaps: StraitHistoryGap[];
  last_recorded_at: string | null;
}

/**
 * Ölçülen AIS kuyruk + meteoroloji/akıntı gözlemlerinden deterministik 0..100 risk puanı üretir.
 * Hiçbir rastgele veya sentetik değer kullanılmaz.
 */
export function computeDeterministicStraitRiskScore(summary: StraitWatchSummary): number {
  let score = summary.risk_level === 'high' ? 65 : summary.risk_level === 'elevated' ? 35 : 10;
  const wind = summary.weather.wind_kn ?? 0;
  const wave = summary.weather.wave_height_m ?? 0;
  const vis = summary.weather.visibility_m ?? 10_000;
  const cur = summary.weather.current_kn ?? 0;

  if (wind >= 30) score += 15;
  else if (wind >= 22) score += 8;
  else if (wind >= 15) score += 4;

  if (wave >= 2.5) score += 12;
  else if (wave >= 1.5) score += 6;

  if (vis < 1000) score += 15;
  else if (vis < 2000) score += 8;

  if (cur >= 3.0) score += 6;
  if (summary.queue_total >= 60) score += 10;
  else if (summary.queue_total >= 40) score += 5;

  return Math.max(0, Math.min(100, Math.round(score)));
}

async function ensureStraitHistorySchema(db: D1DatabaseLike): Promise<void> {
  if (initializedDbs.has(db)) return;
  const statements = STRAIT_HISTORY_SCHEMA_SQL.split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sql) => db.prepare(sql));
  await db.batch(statements);
  initializedDbs.add(db);
}

export interface CronRecordResult {
  ok: boolean;
  recorded: number;
  skipped_uncovered: number;
  pruned_before_iso: string;
}

/**
 * 5 dakikalık Cloudflare cron tetikleyicisinden çağrılır:
 * yalnızca canlı AIS kapsamı olan (`ais_ok && coverage === 'strait'`) boğaz kayıtlarını yazar
 * ve 7 günden eski kayıtları budar.
 */
export async function recordStraitWatchCronTick(
  env: PagesEnv,
  options: { nowMs?: number; fetcher?: () => Promise<StraitWatchPayload> } = {}
): Promise<CronRecordResult> {
  const nowMs = options.nowMs ?? Date.now();
  const cutoffMs = nowMs - STRAIT_HISTORY_RETENTION_MS;
  const cutoffIso = new Date(cutoffMs).toISOString();
  if (!env.DB) {
    return { ok: false, recorded: 0, skipped_uncovered: 0, pruned_before_iso: cutoffIso };
  }

  await ensureStraitHistorySchema(env.DB);
  const fetcher = options.fetcher ?? fetchStraitWatchPayload;
  const payload = await fetcher();
  const observedMs = Date.parse(payload.fetched_at);
  const tsMs = Number.isFinite(observedMs) ? observedMs : nowMs;
  const tsIso = new Date(tsMs).toISOString();

  const insertStmts = [];
  let skippedUncovered = 0;

  for (const s of payload.straits) {
    if (!VALID_STRAIT_IDS.has(s.id) || !s.ais_ok || s.coverage !== 'strait') {
      skippedUncovered += 1;
      continue;
    }
    const riskScore = computeDeterministicStraitRiskScore(s);
    insertStmts.push(
      env.DB.prepare(
        `INSERT OR REPLACE INTO strait_trend_samples
         (strait_id, ts_ms, ts_iso, in_transit, queue_total, risk_score, risk_level, source_url, source_sha256, observed_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        s.id,
        tsMs,
        tsIso,
        s.in_transit,
        s.queue_total,
        riskScore,
        s.risk_level,
        s.source_url,
        payload.sha256,
        payload.fetched_at
      )
    );
  }

  const pruneStmt = env.DB.prepare('DELETE FROM strait_trend_samples WHERE ts_ms < ?').bind(cutoffMs);
  await env.DB.batch([...insertStmts, pruneStmt]);

  return {
    ok: true,
    recorded: insertStmts.length,
    skipped_uncovered: skippedUncovered,
    pruned_before_iso: cutoffIso,
  };
}

/** PR #75 koruma yaklaşımı: çapraz kökenli tarayıcı isteklerini reddeder ve IP başına oran sınırı uygular. */
export function isCrossSiteBrowserRequest(request: Request): boolean {
  const ownOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin && origin !== ownOrigin && !isDesktopAppOrigin(origin)) return true;
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  return false;
}

function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP')?.trim() ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export async function guardStraitHistoryRequest(context: PagesContext): Promise<Response | null> {
  const { request, env } = context;
  if (isCrossSiteBrowserRequest(request)) {
    return jsonResponse({ ok: false, error: 'CROSS_ORIGIN_REJECTED', scope: 'strait_history' }, 403);
  }
  const limiter = env?.RL_TRAFFIC_HISTORY;
  if (limiter && typeof limiter.limit === 'function') {
    try {
      const { success } = await limiter.limit({ key: `strait_history:${clientIp(request)}` });
      if (!success) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', scope: 'strait_history', retry_after_seconds: 60 },
          429,
          { 'Retry-After': '60' }
        );
      }
    } catch {
      // Hız sınırlayıcı geçici hatası aynı-kökenli okumayı çökertmez.
    }
  }
  return null;
}

interface StoredRow {
  strait_id: string;
  ts_ms: number;
  ts_iso: string;
  in_transit: number;
  queue_total: number;
  risk_score: number;
  risk_level: string;
  source_url: string;
  source_sha256: string;
  observed_at_iso: string;
}

function computeGaps(windowStartMs: number, windowEndMs: number, points: StraitHistoryPoint[]): StraitHistoryGap[] {
  const gaps: StraitHistoryGap[] = [];
  const pushIfGap = (aMs: number, bMs: number) => {
    const diff = bMs - aMs;
    if (diff > STRAIT_HISTORY_GAP_THRESHOLD_MS) {
      gaps.push({
        from_iso: new Date(aMs).toISOString(),
        to_iso: new Date(bMs).toISOString(),
        duration_minutes: Math.round(diff / 60_000),
      });
    }
  };

  if (points.length === 0) {
    pushIfGap(windowStartMs, windowEndMs);
    return gaps;
  }

  pushIfGap(windowStartMs, points[0].ts_ms);
  for (let i = 1; i < points.length; i++) {
    pushIfGap(points[i - 1].ts_ms, points[i].ts_ms);
  }
  pushIfGap(points[points.length - 1].ts_ms, windowEndMs);
  return gaps;
}

export async function queryStraitHistory(context: PagesContext, nowMs = Date.now()): Promise<Response> {
  const url = new URL(context.request.url);
  const strait = (url.searchParams.get('strait') ?? '').trim().toLowerCase();
  if (!VALID_STRAIT_IDS.has(strait)) {
    return jsonResponse(
      { ok: false, error: 'INVALID_STRAIT_ID', allowed: Array.from(VALID_STRAIT_IDS) },
      400
    );
  }

  const rawHours = url.searchParams.get('hours');
  let hours = 24;
  if (rawHours !== null && rawHours.trim() !== '') {
    if (!/^\d+$/.test(rawHours.trim())) {
      return jsonResponse({ ok: false, error: 'INVALID_HOURS_RANGE', min: 1, max: 168 }, 400);
    }
    const parsed = Number(rawHours.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 168) {
      return jsonResponse({ ok: false, error: 'INVALID_HOURS_RANGE', min: 1, max: 168 }, 400);
    }
    hours = parsed;
  }

  const windowStartMs = nowMs - hours * 3_600_000;
  const windowStartIso = new Date(windowStartMs).toISOString();
  const windowEndIso = new Date(nowMs).toISOString();

  if (!context.env?.DB) {
    const emptyBody: StraitHistoryResponse = {
      ok: true,
      data_status: 'VERİ YOK',
      strait,
      hours,
      window_start_iso: windowStartIso,
      window_end_iso: windowEndIso,
      cadence_minutes: 5,
      retention_days: 7,
      point_count: 0,
      points: [],
      gaps: computeGaps(windowStartMs, nowMs, []),
      last_recorded_at: null,
    };
    return jsonResponse(emptyBody, 200, { 'Cache-Control': 'no-store' });
  }

  await ensureStraitHistorySchema(context.env.DB);
  const { results } = await context.env.DB.prepare(
    `SELECT strait_id, ts_ms, ts_iso, in_transit, queue_total, risk_score, risk_level, source_url, source_sha256, observed_at_iso
     FROM strait_trend_samples
     WHERE strait_id = ? AND ts_ms >= ? AND ts_ms <= ?
     ORDER BY ts_ms ASC`
  )
    .bind(strait, windowStartMs, nowMs)
    .all<StoredRow>();

  const points: StraitHistoryPoint[] = (results ?? []).map((r) => ({
    ts: r.ts_iso,
    ts_ms: Number(r.ts_ms),
    in_transit: Number(r.in_transit),
    queue_total: Number(r.queue_total),
    risk_score: Number(r.risk_score),
    risk_level:
      r.risk_level === 'high' || r.risk_level === 'elevated' ? r.risk_level : 'normal',
    provenance: {
      source_url: r.source_url,
      source_sha256: r.source_sha256,
      observed_at_iso: r.observed_at_iso,
    },
  }));

  const gaps = computeGaps(windowStartMs, nowMs, points);
  const lastRecordedAt = points.length > 0 ? points[points.length - 1].ts : null;

  const body: StraitHistoryResponse = {
    ok: true,
    data_status: points.length > 0 ? 'CANLI' : 'VERİ YOK',
    strait,
    hours,
    window_start_iso: windowStartIso,
    window_end_iso: windowEndIso,
    cadence_minutes: 5,
    retention_days: 7,
    point_count: points.length,
    points,
    gaps,
    last_recorded_at: lastRecordedAt,
  };

  return jsonResponse(body, 200, {
    'Cache-Control': points.length > 0 ? 'public, max-age=60, s-maxage=60' : 'no-store',
  });
}
