import { describe, expect, it, vi } from 'vitest';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import {
  AIS_HISTORY_DAILY_WRITE_CAP,
  clearAisHistoryPortCacheForTests,
  readAisHistoryCoverage,
  recordAisHistoryCronTick,
  type AisHistoryInputFix,
  type PortGeoEntry,
} from '../../functions/api/v1/_ais_history';
import { onRequestGet as coverageGet } from '../../functions/api/v1/ais/history/coverage';
import {
  AisHistoryCoverageReplySchema,
  fetchAisHistoryCoverage,
} from '../../src/contracts/aisHistory';
import { createD1 } from '../helpers/d1Sqlite';

const SAMPLE_PORTS: PortGeoEntry[] = [
  { unlocode: 'TRIZM', lat: 38.4388, lon: 27.1456 },
  {
    unlocode: 'GRPIR',
    lat: 37.9422,
    lon: 23.6418,
    // Small polygon around Piraeus basin [lon, lat]
    polygon: [
      [23.60, 37.92],
      [23.68, 37.92],
      [23.68, 37.97],
      [23.60, 37.97],
    ],
  },
];

describe('Prompt 26.1: AIS history store (D1 recorder, cap, retention, coverage)', () => {
  it('buckets fixes into 10-minute windows, keeps fix observed_utc, and skips stationary repeats unless nav_status changes', async () => {
    clearAisHistoryPortCacheForTests();
    const db = createD1();
    const t0 = Date.parse('2026-12-21T10:07:00.000Z');

    // Two fixes in the same 10-minute bucket (10:00..10:10): only 1 row written, using fix observed_utc (not nowMs).
    const r1 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: t0,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000101',
            imo: '9074729',
            ship_type: 60,
            lat: 38.2000,
            lon: 26.8000,
            sog_kn: 12.4,
            cog_deg: 270,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T10:02:15.000Z',
          },
          {
            mmsi: '271000101',
            imo: '9074729',
            ship_type: 60,
            lat: 38.2020,
            lon: 26.8050,
            sog_kn: 12.6,
            cog_deg: 271,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T10:05:30.000Z',
          },
        ],
      }
    );
    expect(r1.writtenPoints).toBe(1);

    const rowsAfter1 = db.raw
      .prepare('SELECT mmsi, bucket_utc, lat, lon, observed_utc, nav_status FROM ais_track_points ORDER BY bucket_utc ASC')
      .all() as Array<{ mmsi: string; bucket_utc: string; lat: number; lon: number; observed_utc: string; nav_status: number }>;
    expect(rowsAfter1).toHaveLength(1);
    expect(rowsAfter1[0].bucket_utc).toBe('2026-12-21T10:00:00.000Z');
    expect(rowsAfter1[0].observed_utc).toBe('2026-12-21T10:05:30.000Z');

    // Next 10-minute bucket, ship moved <= 0.05 NM (~0.005 NM) and same nav_status -> NO write.
    const r2 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-21T10:16:00.000Z'),
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000101',
            lat: 38.20205,
            lon: 26.80505,
            sog_kn: 0.0,
            cog_deg: 271,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T10:14:00.000Z',
          },
        ],
      }
    );
    expect(r2.writtenPoints).toBe(0);
    expect(r2.skippedStationaryOrDup).toBe(1);

    // Same stationary coordinates in the next bucket, but nav_status changed (0 -> 1 At Anchor) -> WRITTEN.
    const r3 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-21T10:25:00.000Z'),
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000101',
            lat: 38.20205,
            lon: 26.80505,
            sog_kn: 0.0,
            cog_deg: 271,
            nav_status: 1,
            source: 'openwaters',
            observed_utc: '2026-12-21T10:22:00.000Z',
          },
        ],
      }
    );
    expect(r3.writtenPoints).toBe(1);

    // Next bucket, moved > 0.05 NM -> WRITTEN.
    const r4 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-21T10:35:00.000Z'),
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000101',
            lat: 38.2200,
            lon: 26.8200,
            sog_kn: 11.2,
            cog_deg: 45,
            nav_status: 1,
            source: 'openwaters',
            observed_utc: '2026-12-21T10:32:00.000Z',
          },
        ],
      }
    );
    expect(r4.writtenPoints).toBe(1);
    const total = db.raw.prepare('SELECT COUNT(*) AS n FROM ais_track_points').get() as { n: number };
    expect(total.n).toBe(3);
  });

  it('rejects fixes whose observed_utc is older than 2 hours', async () => {
    const db = createD1();
    const nowMs = Date.parse('2026-12-21T12:00:00.000Z');
    const res = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '230111222',
            lat: 60.15,
            lon: 24.95,
            sog_kn: 9.0,
            cog_deg: 180,
            nav_status: 0,
            source: 'digitraffic',
            observed_utc: '2026-12-21T09:59:59.000Z', // 2h 00m 01s old -> rejected
          },
          {
            mmsi: '230111333',
            lat: 60.16,
            lon: 24.96,
            sog_kn: 9.5,
            cog_deg: 180,
            nav_status: 0,
            source: 'digitraffic',
            observed_utc: '2026-12-21T10:05:00.000Z', // 1h 55m old -> accepted
          },
        ],
      }
    );
    expect(res.skippedOldOrInvalid).toBe(1);
    expect(res.writtenPoints).toBe(1);
    const rows = db.raw.prepare('SELECT mmsi, observed_utc FROM ais_track_points').all() as Array<{ mmsi: string; observed_utc: string }>;
    expect(rows).toEqual([{ mmsi: '230111333', observed_utc: '2026-12-21T10:05:00.000Z' }]);
  });

  it('opens a port call on first SOG < 0.5 kn fix within 1.5 NM (or polygon) and closes it on first fix outside', async () => {
    const db = createD1();

    // 1. Passing nearby Izmir at 8 kn -> NOT a port call yet.
    const t1 = Date.parse('2026-12-21T08:05:00.000Z');
    const r1 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: t1,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000202',
            imo: '9074729',
            ship_type: 60,
            lat: 38.4400,
            lon: 27.1460,
            sog_kn: 8.0,
            cog_deg: 90,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T08:02:00.000Z',
          },
        ],
      }
    );
    expect(r1.openedPortCalls).toBe(0);

    // 2. Berthed in Izmir (0.1 NM from port point, SOG 0.1 kn) -> opens port call.
    const t2 = Date.parse('2026-12-21T08:16:00.000Z');
    const r2 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: t2,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000202',
            imo: '9074729',
            ship_type: 60,
            lat: 38.4390,
            lon: 27.1458,
            sog_kn: 0.1,
            cog_deg: 90,
            nav_status: 5,
            source: 'openwaters',
            observed_utc: '2026-12-21T08:12:00.000Z',
          },
        ],
      }
    );
    expect(r2.openedPortCalls).toBe(1);
    expect(r2.closedPortCalls).toBe(0);

    // 3. Still berthed in Izmir 10 min later -> stays open, no duplicate port call.
    const t3 = Date.parse('2026-12-21T08:26:00.000Z');
    const r3 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: t3,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000202',
            imo: '9074729',
            ship_type: 60,
            lat: 38.4390,
            lon: 27.1458,
            sog_kn: 0.0,
            cog_deg: 90,
            nav_status: 5,
            source: 'openwaters',
            observed_utc: '2026-12-21T08:22:00.000Z',
          },
        ],
      }
    );
    expect(r3.openedPortCalls).toBe(0);
    expect(r3.closedPortCalls).toBe(0);

    // 4. Departed outside 1.5 NM (~5 NM west) -> closes open port call with departed_utc.
    const t4 = Date.parse('2026-12-21T11:05:00.000Z');
    const r4 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: t4,
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000202',
            imo: '9074729',
            ship_type: 60,
            lat: 38.4388,
            lon: 27.0400,
            sog_kn: 13.5,
            cog_deg: 270,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T11:01:00.000Z',
          },
        ],
      }
    );
    expect(r4.closedPortCalls).toBe(1);

    const calls = db.raw
      .prepare('SELECT mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source FROM ais_port_calls')
      .all() as Array<Record<string, unknown>>;
    expect(calls).toEqual([
      {
        mmsi: '271000202',
        imo: '9074729',
        ship_type: 60,
        unlocode: 'TRIZM',
        arrived_utc: '2026-12-21T08:12:00.000Z',
        departed_utc: '2026-12-21T11:01:00.000Z',
        source: 'openwaters',
      },
    ]);
  });

  it('counts each ship once per source and day, without reading the stored history on every tick', async () => {
    clearAisHistoryPortCacheForTests();
    const db = createD1();
    const seen: string[] = [];
    const spied = { ...db, prepare: (sql: string) => (seen.push(sql), db.prepare(sql)) };
    const fix = (mmsi: string, hhmm: string, lat: number, source: 'openwaters' | 'digitraffic' = 'openwaters'): AisHistoryInputFix => ({
      mmsi, lat, lon: 26.8, sog_kn: 12, cog_deg: 90, nav_status: 0, source, observed_utc: `2026-12-21T${hhmm}:00.000Z`,
    });
    const tick = (hhmm: string, fixes: AisHistoryInputFix[]) =>
      recordAisHistoryCronTick({ DB: spied }, { nowMs: Date.parse(`2026-12-21T${hhmm}:30.000Z`), ports: SAMPLE_PORTS, fixes });
    const ships = () =>
      Object.fromEntries(
        (db.raw.prepare('SELECT source, ships FROM ais_history_coverage').all() as Array<{ source: string; ships: number }>).map((r) => [r.source, r.ships])
      );

    await tick('10:01', [fix('271000101', '10:01', 38.1), fix('271000102', '10:01', 38.2)]);
    expect(ships()).toEqual({ openwaters: 2 });
    // The same two ships move on and a third joins; one of them is also heard by the other source.
    await tick('10:11', [fix('271000101', '10:11', 38.3), fix('271000102', '10:11', 38.4), fix('271000103', '10:11', 38.5)]);
    await tick('10:21', [fix('271000101', '10:21', 38.6, 'digitraffic')]);
    expect(ships()).toEqual({ openwaters: 3, digitraffic: 1 });

    // D1 bills every row read. Each tick must look ships up by key, never walk the track or port call tables.
    const history = seen.filter((sql) => /ais_track_points|ais_port_calls/.test(sql) && !/^\s*(CREATE|INSERT)/i.test(sql));
    expect(history.length).toBeGreaterThan(0);
    for (const sql of new Set(history)) {
      expect(sql).not.toMatch(/GROUP BY|COUNT\(DISTINCT/i);
      const plan = (db.raw.prepare(`EXPLAIN QUERY PLAN ${sql.replace(/\?/g, "'[]'")}`).all() as Array<{ detail: string }>).map((r) => r.detail);
      expect(plan.filter((d) => /^SCAN (ais_|t\b|p\b)/.test(d))).toEqual([]);
    }
    expect(history.some((sql) => /departed_utc IS NULL/.test(sql))).toBe(true);
  });

  it('looks up a stored bucket only for a fix older than the ship\'s newest point', async () => {
    clearAisHistoryPortCacheForTests();
    const db = createD1();
    const looked: string[] = [];
    const spied = {
      ...db,
      prepare: (sql: string) => {
        const st = db.prepare(sql);
        if (!sql.includes('json_extract(j.value')) return st;
        return { ...st, bind: (...v: unknown[]) => (looked.push(String(v[0])), st.bind(...v)) };
      },
    };
    const fix = (hhmm: string, lat: number): AisHistoryInputFix => ({
      mmsi: '271000101', lat, lon: 26.8, sog_kn: 12, cog_deg: 90, nav_status: 0, source: 'openwaters', observed_utc: `2026-12-21T${hhmm}:00.000Z`,
    });
    const tick = (hhmm: string, fixes: AisHistoryInputFix[]) =>
      recordAisHistoryCronTick({ DB: spied }, { nowMs: Date.parse(`2026-12-21T${hhmm}:30.000Z`), ports: SAMPLE_PORTS, fixes });

    expect((await tick('10:01', [fix('10:01', 38.1)])).writtenPoints).toBe(1);
    // Same bucket again, then a newer one: the ship's newest point already answers both.
    expect((await tick('10:06', [fix('10:06', 38.2)])).writtenPoints).toBe(0);
    expect((await tick('10:21', [fix('10:21', 38.3)])).writtenPoints).toBe(1);
    expect(looked).toEqual([]);
    // Two late fixes: 10:01's bucket is stored, 10:11's is not.
    expect((await tick('10:26', [fix('10:02', 38.6), fix('10:11', 38.7)])).writtenPoints).toBe(1);
    expect(looked).toEqual([JSON.stringify([['271000101', '2026-12-21T10:00:00.000Z'], ['271000101', '2026-12-21T10:10:00.000Z']])]);
  });

  it('counts distinct ships over the whole track table at most once a day per edge', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    const seen: string[] = [];
    const spied = { ...db, prepare: (sql: string) => (seen.push(sql), db.prepare(sql)) };
    const store = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => store.get(r.url)?.clone(),
        put: async (r: Request, res: Response) => void store.set(r.url, res),
      },
    });
    try {
      const first = await readAisHistoryCoverage(spied);
      expect(await readAisHistoryCoverage(spied)).toEqual(first);
      expect(seen.filter((sql) => /COUNT\(DISTINCT mmsi\)/.test(sql))).toHaveLength(1);
      expect([...store.values()][0].headers.get('Cache-Control')).toBe('public, max-age=86400');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shares the distinct ship count between edge locations through KV and recounts after a day', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    const seen: string[] = [];
    const spied = { ...db, prepare: (sql: string) => (seen.push(sql), db.prepare(sql)) };
    const store = new Map<string, Uint8Array>();
    const kv = {
      get: async (key: string) => (store.get(key)?.slice().buffer as ArrayBuffer | undefined) ?? null,
      put: async (key: string, value: ArrayBuffer | Uint8Array) => void store.set(key, new Uint8Array(value)),
      delete: async (key: string) => void store.delete(key),
    };
    const scans = () => seen.filter((sql) => /COUNT\(DISTINCT mmsi\)/.test(sql)).length;
    vi.useFakeTimers({ now: Date.parse('2026-12-22T00:00:00.000Z'), toFake: ['Date'] });
    try {
      // No `caches` here, so each call stands for an edge location that has not counted yet.
      await readAisHistoryCoverage(spied, kv);
      await readAisHistoryCoverage(spied, kv);
      expect(scans()).toBe(1);
      vi.setSystemTime(Date.parse('2026-12-23T00:00:01.000Z'));
      await readAisHistoryCoverage(spied, kv);
      expect(scans()).toBe(2);
      store.set('cache:ais-distinct-ships:v1', new TextEncoder().encode('not json'));
      await readAisHistoryCoverage(spied, kv);
      expect(scans()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces the 35,000 writes/day cap via ais_history_coverage and logs caelus_ais_history_cap', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    db.raw
      .prepare("INSERT INTO ais_history_coverage (source, day_utc, points, ships) VALUES ('openwaters', '2026-12-21', ?, 400)")
      .run(AIS_HISTORY_DAILY_WRITE_CAP - 1);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const nowMs = Date.parse('2026-12-21T14:05:00.000Z');
    const fixes: AisHistoryInputFix[] = [
      {
        mmsi: '271000301',
        lat: 39.0,
        lon: 26.0,
        sog_kn: 10,
        cog_deg: 180,
        nav_status: 0,
        source: 'openwaters',
        observed_utc: '2026-12-21T14:01:00.000Z',
      },
      {
        mmsi: '271000302',
        lat: 39.1,
        lon: 26.1,
        sog_kn: 11,
        cog_deg: 180,
        nav_status: 0,
        source: 'openwaters',
        observed_utc: '2026-12-21T14:02:00.000Z',
      },
    ];

    const r1 = await recordAisHistoryCronTick({ DB: db }, { nowMs, ports: [], fixes });
    expect(r1.writtenPoints).toBe(1);
    expect(r1.skippedCap).toBe(true);
    expect(r1.capRemainingAfter).toBe(0);
    expect(warnSpy.mock.calls.some((args) => String(args[0]).includes('caelus_ais_history_cap'))).toBe(true);

    // Subsequent tick on the same day is skipped completely at 35,000.
    const r2 = await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-21T14:15:00.000Z'),
        ports: [],
        fixes: [
          {
            mmsi: '271000303',
            lat: 39.2,
            lon: 26.2,
            sog_kn: 12,
            cog_deg: 180,
            nav_status: 0,
            source: 'digitraffic',
            observed_utc: '2026-12-21T14:12:00.000Z',
          },
        ],
      }
    );
    expect(r2.writtenPoints).toBe(0);
    expect(r2.skippedCap).toBe(true);
    warnSpy.mockRestore();
  });

  it('prunes track points older than 21 days and port calls older than 400 days while keeping newer records', async () => {
    const db = createD1();
    await ensureD1Schema(db);
    db.raw.exec(`
      INSERT INTO ais_track_points (mmsi, bucket_utc, lat, lon, sog_kn, cog_deg, nav_status, source, observed_utc) VALUES
        ('111000001', '2026-11-30T11:50:00.000Z', 38.0, 26.0, 10.0, 90.0, 0, 'openwaters', '2026-11-30T11:52:00.000Z'),
        ('111000002', '2026-11-30T12:10:00.000Z', 38.1, 26.1, 10.0, 90.0, 0, 'openwaters', '2026-11-30T12:12:00.000Z');
      INSERT INTO ais_port_calls (mmsi, imo, ship_type, unlocode, arrived_utc, departed_utc, source) VALUES
        ('111000001', '9074729', 60, 'TRIZM', '2025-11-01T00:00:00.000Z', '2025-11-01T06:00:00.000Z', 'openwaters'),
        ('111000002', '9074729', 60, 'TRIZM', '2026-06-01T00:00:00.000Z', '2026-06-01T06:00:00.000Z', 'openwaters');
    `);

    await recordAisHistoryCronTick(
      { DB: db },
      { nowMs: Date.parse('2026-12-21T12:00:00.000Z'), ports: [], fixes: [] }
    );

    const remainingTracks = db.raw.prepare('SELECT mmsi FROM ais_track_points').all() as Array<{ mmsi: string }>;
    const remainingCalls = db.raw.prepare('SELECT mmsi FROM ais_port_calls').all() as Array<{ mmsi: string }>;
    expect(remainingTracks).toEqual([{ mmsi: '111000002' }]);
    expect(remainingCalls).toEqual([{ mmsi: '111000002' }]);
  });

  it('serves GET /api/v1/ais/history/coverage matching the Zod contract and rejects malformed replies on client', async () => {
    const db = createD1();
    await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-20T12:05:00.000Z'),
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000401',
            lat: 38.1,
            lon: 26.8,
            sog_kn: 12,
            cog_deg: 90,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-20T12:02:00.000Z',
          },
          {
            mmsi: '230000402',
            lat: 60.1,
            lon: 24.9,
            sog_kn: 10,
            cog_deg: 180,
            nav_status: 0,
            source: 'digitraffic',
            observed_utc: '2026-12-20T12:03:00.000Z',
          },
        ],
      }
    );
    await recordAisHistoryCronTick(
      { DB: db },
      {
        nowMs: Date.parse('2026-12-21T12:05:00.000Z'),
        ports: SAMPLE_PORTS,
        fixes: [
          {
            mmsi: '271000401',
            lat: 38.5,
            lon: 26.9,
            sog_kn: 12,
            cog_deg: 90,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T12:02:00.000Z',
          },
          {
            mmsi: '271000499',
            lat: 38.6,
            lon: 27.0,
            sog_kn: 11,
            cog_deg: 45,
            nav_status: 0,
            source: 'openwaters',
            observed_utc: '2026-12-21T12:04:00.000Z',
          },
        ],
      }
    );

    const res = await coverageGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/ais/history/coverage'),
      env: { DB: db },
      params: {},
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const parsed = AisHistoryCoverageReplySchema.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(body).toEqual({
      sources: [
        { source: 'digitraffic', firstDay: '2026-12-20', days: 1, points: 1, ships: 1 },
        { source: 'openwaters', firstDay: '2026-12-20', days: 2, points: 3, ships: 2 },
      ],
    });

    // Client validates against shared contract and throws CONTRACT_MISMATCH on bad reply.
    const okReply = await fetchAisHistoryCoverage(async () => new Response(JSON.stringify(body), { status: 200 }));
    expect(okReply.sources).toHaveLength(2);

    await expect(
      fetchAisHistoryCoverage(
        async () => new Response(JSON.stringify({ sources: [{ source: 'unknown', firstDay: 'bad' }] }), { status: 200 })
      )
    ).rejects.toThrow('CONTRACT_MISMATCH');
  });
});
