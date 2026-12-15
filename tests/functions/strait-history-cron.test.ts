// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PagesContext, PagesEnv } from '../../functions/api/_shared';
import type { StraitWatchPayload, StraitWatchSummary } from '../../functions/api/v1/_straits_watch_edge';
import {
  computeDeterministicStraitRiskScore,
  guardStraitHistoryRequest,
  isCrossSiteBrowserRequest,
  queryStraitHistory,
  recordStraitWatchCronTick,
  STRAIT_HISTORY_GAP_THRESHOLD_MS,
  STRAIT_HISTORY_RETENTION_MS,
  STRAIT_HISTORY_SCHEMA_SQL,
  type StraitHistoryResponse,
} from '../../functions/api/v1/_strait_history_store';
import { onRequestGet as straitHistoryGet } from '../../functions/api/v1/traffic/strait-history';
import workerApp from '../../deploy/cloudflare/worker-app';
import { createD1 } from '../helpers/d1Sqlite';

function makeSummary(overrides: Partial<StraitWatchSummary> = {}): StraitWatchSummary {
  return {
    id: 'istanbul',
    name: 'İstanbul Boğazı',
    treaty: 'Montrö Boğazlar Sözleşmesi (1936)',
    min_width_nm: 0.38,
    min_depth_m: 27,
    pilotage_mandatory: true,
    forward_label: 'Karadeniz yönü',
    backward_label: 'Marmara yönü',
    region_bbox: [40.85, 28.7, 41.5, 29.5],
    centerline: [
      [40.995, 28.995],
      [41.245, 29.145],
    ],
    anchorages: [],
    in_transit: 12,
    transit_forward: 7,
    transit_backward: 5,
    queue_total: 18,
    avg_transit_sog_knots: 9.4,
    largest_loa_m: 225,
    deepest_draught_m: 11.2,
    by_category: { Tanker: 4 },
    risk_level: 'normal',
    risk_reasons: [],
    weather: {
      wave_height_m: 0.7,
      wave_period_s: 4.5,
      sea_temp_c: 13.5,
      current_kn: 1.8,
      wind_kn: 11.0,
      wind_dir_deg: 35,
      visibility_m: 10000,
    },
    ais_ok: true,
    newest_report_age_s: 45,
    source_url: 'https://ais.openwaters.io/v1/vessels?bbox=40.85,28.7,41.5,29.5',
    declared_bound: [],
    declared_bound_total: 0,
    coverage: 'strait',
    ...overrides,
  };
}

function makePayload(fetchedAtIso: string, straits: StraitWatchSummary[], sha256 = 'a'.repeat(64)): StraitWatchPayload {
  return {
    ok: straits.some((s) => s.ais_ok),
    mode: straits.some((s) => s.ais_ok) ? 'CANLI AIS' : 'ÇEVRİMDIŞI',
    fetched_at: fetchedAtIso,
    sha256,
    coverage_note: 'test',
    sources: [],
    straits,
    vessels: [],
  };
}

function makeCtx(url: string, env: PagesEnv, headers: Record<string, string> = {}): PagesContext {
  return {
    request: new Request(url, { method: 'GET', headers }),
    env,
    params: {},
  };
}

describe('C2 — Server-side strait trend cron (D1) & GET /api/v1/traffic/strait-history', () => {
  it('keeps STRAIT_HISTORY_SCHEMA_SQL identical to db/d1/0004_strait_trend_history.sql', () => {
    const migration = fs
      .readFileSync(path.join(__dirname, '../../db/d1/0004_strait_trend_history.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(STRAIT_HISTORY_SCHEMA_SQL.replace(/\r\n/g, '\n')).toBe(migration);
  });

  it('computes deterministic risk_score (0..100) scaling with measured wind/wave/visibility/queue', () => {
    const calm = computeDeterministicStraitRiskScore(makeSummary());
    const stormy = computeDeterministicStraitRiskScore(
      makeSummary({
        risk_level: 'high',
        queue_total: 65,
        weather: {
          wave_height_m: 3.1,
          wave_period_s: 7.0,
          sea_temp_c: 11.0,
          current_kn: 3.4,
          wind_kn: 34.0,
          wind_dir_deg: 20,
          visibility_m: 600,
        },
      })
    );
    expect(calm).toBeGreaterThanOrEqual(0);
    expect(calm).toBeLessThan(35);
    expect(stormy).toBeGreaterThanOrEqual(80);
    expect(stormy).toBeLessThanOrEqual(100);
  });

  it('cron tick records only AIS-covered straits, skips offline straits, and prunes rows older than 7 days', async () => {
    const db = createD1();
    const env: PagesEnv = { DB: db };
    const tOld = Date.UTC(2026, 11, 6, 10, 0, 0); // 8 days before tNow
    const tRecent = Date.UTC(2026, 11, 14, 11, 50, 0);
    const tNow = Date.UTC(2026, 11, 14, 12, 0, 0);

    // 1. Record an 8-day-old point
    const r1 = await recordStraitWatchCronTick(env, {
      nowMs: tOld,
      fetcher: async () => makePayload(new Date(tOld).toISOString(), [makeSummary({ id: 'istanbul', in_transit: 9 })], '1'.repeat(64)),
    });
    expect(r1.ok).toBe(true);
    expect(r1.recorded).toBe(1);

    // 2. Record a recent point where istanbul is covered and canakkale is offline (must NOT store fake zero for canakkale!)
    const r2 = await recordStraitWatchCronTick(env, {
      nowMs: tRecent,
      fetcher: async () =>
        makePayload(
          new Date(tRecent).toISOString(),
          [
            makeSummary({ id: 'istanbul', in_transit: 14, queue_total: 22 }),
            makeSummary({ id: 'canakkale', ais_ok: false, coverage: 'none', in_transit: 0, queue_total: 0 }),
          ],
          '2'.repeat(64)
        ),
    });
    expect(r2.recorded).toBe(1);
    expect(r2.skipped_uncovered).toBe(1);

    // 3. Record at tNow -> prunes tOld (> 7 days)
    const r3 = await recordStraitWatchCronTick(env, {
      nowMs: tNow,
      fetcher: async () =>
        makePayload(new Date(tNow).toISOString(), [makeSummary({ id: 'istanbul', in_transit: 16, queue_total: 24 })], '3'.repeat(64)),
    });
    expect(r3.recorded).toBe(1);
    expect(Date.parse(r3.pruned_before_iso)).toBe(tNow - STRAIT_HISTORY_RETENTION_MS);

    const istRows = db.raw.prepare('SELECT ts_ms FROM strait_trend_samples WHERE strait_id = ? ORDER BY ts_ms ASC').all('istanbul') as Array<{ ts_ms: number }>;
    expect(istRows.map((x) => x.ts_ms)).toEqual([tRecent, tNow]);

    const canRows = db.raw.prepare('SELECT ts_ms FROM strait_trend_samples WHERE strait_id = ?').all('canakkale');
    expect(canRows).toHaveLength(0);
  });

  it('queryStraitHistory returns real stamped points, reports missing gaps without filling them, and returns VERİ YOK when empty', async () => {
    const db = createD1();
    const env: PagesEnv = { DB: db };
    const t0 = Date.UTC(2026, 11, 14, 10, 0, 0);
    const t1 = t0 + 30 * 60_000; // 10:30 (30 min gap after t0 -> > 10 min threshold)
    const t2 = t1 + 5 * 60_000; // 10:35 (5 min after t1 -> no gap)
    const nowMs = t2 + 25 * 60_000; // 11:00 (25 min trailing gap)

    await recordStraitWatchCronTick(env, {
      nowMs: t0,
      fetcher: async () => makePayload(new Date(t0).toISOString(), [makeSummary({ id: 'istanbul', in_transit: 11, queue_total: 19 })], 'a'.repeat(64)),
    });
    await recordStraitWatchCronTick(env, {
      nowMs: t1,
      fetcher: async () => makePayload(new Date(t1).toISOString(), [makeSummary({ id: 'istanbul', in_transit: 15, queue_total: 21 })], 'b'.repeat(64)),
    });
    await recordStraitWatchCronTick(env, {
      nowMs: t2,
      fetcher: async () => makePayload(new Date(t2).toISOString(), [makeSummary({ id: 'istanbul', in_transit: 16, queue_total: 20 })], 'c'.repeat(64)),
    });

    const resp = await queryStraitHistory(
      makeCtx('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=2', env),
      nowMs
    );
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as StraitHistoryResponse;
    expect(body.ok).toBe(true);
    expect(body.data_status).toBe('CANLI');
    expect(body.point_count).toBe(3);
    expect(body.points.map((p) => p.in_transit)).toEqual([11, 15, 16]);
    expect(body.points[0].provenance.source_sha256).toBe('a'.repeat(64));
    expect(body.points[0].provenance.source_url).toContain('ais.openwaters.io');
    expect(STRAIT_HISTORY_GAP_THRESHOLD_MS).toBe(600_000);
    // Expected 3 gaps: leading (09:00..10:00 = 60m), middle (10:00..10:30 = 30m), trailing (10:35..11:00 = 25m)
    expect(body.gaps).toHaveLength(3);
    expect(body.gaps.map((g) => g.duration_minutes)).toEqual([60, 30, 25]);

    // Unrecorded strait returns honest VERİ YOK and 0 fabricated points
    const emptyResp = await queryStraitHistory(
      makeCtx('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=canakkale&hours=6', env),
      nowMs
    );
    const emptyBody = (await emptyResp.json()) as StraitHistoryResponse;
    expect(emptyBody.data_status).toBe('VERİ YOK');
    expect(emptyBody.points).toEqual([]);
    expect(emptyBody.gaps).toHaveLength(1);
    expect(emptyBody.gaps[0].duration_minutes).toBe(360);
  });

  it('validates strait & hours params and enforces PR #75 same-origin and per-IP rate limiting', async () => {
    const db = createD1();
    const env: PagesEnv = { DB: db };

    // Bad strait id
    const badStrait = await straitHistoryGet(makeCtx('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=suez&hours=6', env));
    expect(badStrait.status).toBe(400);

    // Bad hours range
    const badHoursLow = await straitHistoryGet(makeCtx('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=0', env));
    expect(badHoursLow.status).toBe(400);
    const badHoursHigh = await straitHistoryGet(makeCtx('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=169', env));
    expect(badHoursHigh.status).toBe(400);

    // Cross-origin browser request -> 403
    const evilReq = new Request('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=6', {
      headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
    });
    expect(isCrossSiteBrowserRequest(evilReq)).toBe(true);
    const blockedOrigin = await guardStraitHistoryRequest({ request: evilReq, env, params: {} });
    expect(blockedOrigin?.status).toBe(403);

    // Per-IP rate limiter -> 429
    const limitSpy = vi.fn(async () => ({ success: false }));
    const limitedResp = await straitHistoryGet(
      makeCtx(
        'https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=6',
        { DB: db, RL_TRAFFIC_HISTORY: { limit: limitSpy } },
        { Origin: 'https://app.caelusmaritime.dev', 'CF-Connecting-IP': '198.51.100.42' }
      )
    );
    expect(limitedResp.status).toBe(429);
    expect(limitedResp.headers.get('Retry-After')).toBe('60');
    expect(limitSpy).toHaveBeenCalledWith({ key: 'strait_history:198.51.100.42' });
  });

  it('routes /api/v1/traffic/strait-history and exposes scheduled() in deploy/cloudflare/worker-app.ts', async () => {
    const db = createD1();
    const res = await workerApp.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul&hours=12'),
      { DB: db } as never
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as StraitHistoryResponse;
    expect(data.strait).toBe('istanbul');
    expect(data.hours).toBe(12);

    const badMethod = await workerApp.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/traffic/strait-history?strait=istanbul', { method: 'POST' }),
      { DB: db } as never
    );
    expect(badMethod.status).toBe(405);
    expect(typeof workerApp.scheduled).toBe('function');
  });
});
