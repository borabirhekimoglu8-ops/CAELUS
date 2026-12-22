import { describe, expect, it } from 'vitest';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import { onRequestGet as replayGet } from '../../functions/api/v1/ais/replay';
import {
  AIS_REPLAY_MAX_SHIPS,
  AisHistoryContractError,
  AisReplayReplySchema,
  fetchAisReplay,
} from '../../src/contracts/aisHistory';
import { createD1 } from '../helpers/d1Sqlite';

function makeContext(url: string, env: Record<string, unknown>) {
  return {
    request: new Request(url, { method: 'GET' }),
    env,
    params: {},
  };
}

describe('Prompt 26.3 (23.2): GET /api/v1/ais/replay', () => {
  const NOW = Date.parse('2026-12-21T16:00:00.000Z');
  const AT = '2026-12-21T12:00:00.000Z';

  it('filters by bbox (including antimeridian wrap), enforces ±10 min window, and returns closest recorded fix per MMSI without interpolation', async () => {
    const db = createD1();
    await ensureD1Schema(db);

    const insertTrack = db.raw.prepare(
      `INSERT INTO ais_track_points (mmsi, bucket_utc, lat, lon, sog_kn, cog_deg, nav_status, source, observed_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertCov = db.raw.prepare(
      `INSERT INTO ais_history_coverage (source, day_utc, points, ships) VALUES (?, ?, ?, ?)`
    );

    // Ship 1 inside Aegean bbox with two fixes inside ±10 min: -8m and +2m -> must pick +2m exact fix (no interpolation).
    insertTrack.run('271000001', '2026-12-21T11:50:00.000Z', 38.1, 26.5, 10.0, 180, 0, 'openwaters', '2026-12-21T11:52:00.000Z');
    insertTrack.run('271000001', '2026-12-21T12:00:00.000Z', 38.25, 26.65, 11.2, 182, 0, 'openwaters', '2026-12-21T12:02:00.000Z');
    // Ship 2 inside bbox at -15m (outside ±10 min) -> excluded.
    insertTrack.run('271000002', '2026-12-21T11:40:00.000Z', 38.3, 26.7, 9.5, 90, 0, 'openwaters', '2026-12-21T11:45:00.000Z');
    // Ship 3 inside bbox at +12m (outside ±10 min) -> excluded.
    insertTrack.run('271000003', '2026-12-21T12:10:00.000Z', 38.35, 26.75, 8.0, 90, 0, 'openwaters', '2026-12-21T12:12:00.000Z');
    // Ship 4 inside ±10 min (+9m) and inside bbox -> included.
    insertTrack.run('271000004', '2026-12-21T12:00:00.000Z', 38.4, 26.8, 0.2, null, 1, 'digitraffic', '2026-12-21T12:09:00.000Z');
    // Ship 5 inside ±10 min (exact AT) but OUTSIDE Aegean bbox -> excluded from Aegean query.
    insertTrack.run('271000005', '2026-12-21T12:00:00.000Z', 59.9, 24.9, 14.0, 270, 0, 'digitraffic', '2026-12-21T12:00:00.000Z');
    // Ship 6 near antimeridian (+179.5 lon) and Ship 7 (-179.5 lon) at AT.
    insertTrack.run('271000006', '2026-12-21T12:00:00.000Z', 10.0, 179.5, 12.0, 90, 0, 'caelus-network', '2026-12-21T12:00:00.000Z');
    insertTrack.run('271000007', '2026-12-21T12:00:00.000Z', 10.2, -179.5, 12.5, 90, 0, 'caelus-network', '2026-12-21T12:00:00.000Z');

    insertCov.run('openwaters', '2026-12-20', 20, 5);
    insertCov.run('openwaters', '2026-12-21', 40, 8);

    const res = await replayGet(
      makeContext(`https://caelus.local/api/v1/ais/replay?bbox=25.0,37.0,28.0,39.0&at=${encodeURIComponent(AT)}`, { DB: db }),
      { nowMs: NOW }
    );
    expect(res.status).toBe(200);
    const body = AisReplayReplySchema.parse(await res.json());
    expect(body.ok).toBe(true);
    expect(body.windowMinutes).toBe(10);
    expect(body.maxShips).toBe(AIS_REPLAY_MAX_SHIPS);
    expect(body.truncated).toBe(false);
    expect(body.weatherHistoryAvailable).toBe(false);
    expect(body.coverage.firstDay).toBe('2026-12-20');
    expect(body.coverage.recordedDays).toBe(2);

    expect(body.ships.map((s) => s.mmsi)).toEqual(['271000001', '271000004']);
    // Exact recorded coordinates from the closer (+2m) fix, never interpolated with -8m fix.
    expect(body.ships[0].lat).toBe(38.25);
    expect(body.ships[0].lon).toBe(26.65);
    expect(body.ships[0].observedUtc).toBe('2026-12-21T12:02:00.000Z');

    // Antimeridian wrap bbox (west = 179, east = -179) returns both Ship 6 and Ship 7.
    const antiRes = await replayGet(
      makeContext(`https://caelus.local/api/v1/ais/replay?bbox=179,5,-179,15&at=${encodeURIComponent(AT)}`, { DB: db }),
      { nowMs: NOW }
    );
    expect(antiRes.status).toBe(200);
    const antiBody = AisReplayReplySchema.parse(await antiRes.json());
    expect(antiBody.ships.map((s) => s.mmsi).sort()).toEqual(['271000006', '271000007']);
  });

  it('caps responses at 2,000 ships and sets truncated = true', async () => {
    const db = createD1();
    await ensureD1Schema(db);

    db.raw.exec('BEGIN');
    try {
      const stmt = db.raw.prepare(
        `INSERT INTO ais_track_points (mmsi, bucket_utc, lat, lon, sog_kn, cog_deg, nav_status, source, observed_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (let i = 0; i < 2025; i += 1) {
        const mmsi = String(271100000 + i);
        const lat = 36.0 + (i % 100) * 0.01;
        const lon = 24.0 + Math.floor(i / 100) * 0.05;
        stmt.run(mmsi, '2026-12-21T12:00:00.000Z', lat, lon, 10.0, 90, 0, 'openwaters', '2026-12-21T12:01:00.000Z');
      }
      db.raw.exec('COMMIT');
    } catch (e) {
      db.raw.exec('ROLLBACK');
      throw e;
    }

    const parsed = await fetchAisReplay(
      { bbox: [20, 35, 30, 42], atUtc: AT },
      (input) => replayGet(makeContext(`https://caelus.local${String(input)}`, { DB: db }), { nowMs: NOW })
    );
    expect(parsed.ships).toHaveLength(AIS_REPLAY_MAX_SHIPS);
    expect(parsed.truncated).toBe(true);
    expect(parsed.weatherHistoryAvailable).toBe(false);
  });

  it('rejects invalid bbox/at, blocks future or expired timestamps, gates on sea_twin_beta, and rejects contract mismatch', async () => {
    const db = createD1();

    const badBbox = await replayGet(
      makeContext(`https://caelus.local/api/v1/ais/replay?bbox=bad&at=${encodeURIComponent(AT)}`, { DB: db }),
      { nowMs: NOW }
    );
    expect(badBbox.status).toBe(400);

    const badAt = await replayGet(
      makeContext('https://caelus.local/api/v1/ais/replay?bbox=20,35,30,42&at=not-a-date', { DB: db }),
      { nowMs: NOW }
    );
    expect(badAt.status).toBe(400);

    const futureAt = await replayGet(
      makeContext('https://caelus.local/api/v1/ais/replay?bbox=20,35,30,42&at=2026-12-21T18:00:00.000Z', { DB: db }),
      { nowMs: NOW }
    );
    expect(futureAt.status).toBe(400);

    const expiredAt = await replayGet(
      makeContext('https://caelus.local/api/v1/ais/replay?bbox=20,35,30,42&at=2026-11-30T15:00:00.000Z', { DB: db }),
      { nowMs: NOW }
    );
    expect(expiredAt.status).toBe(400);

    const flagOff = await replayGet(
      makeContext(`https://caelus.local/api/v1/ais/replay?bbox=20,35,30,42&at=${encodeURIComponent(AT)}`, {
        DB: db,
        CAELUS_FEATURE_FLAGS: 'sea_twin_beta=0',
      }),
      { nowMs: NOW }
    );
    expect(flagOff.status).toBe(404);

    // Client throws CONTRACT_MISMATCH on schema drift.
    await expect(
      fetchAisReplay({ bbox: [20, 35, 30, 42], atUtc: AT }, async () =>
        new Response(JSON.stringify({ ok: true, ships: 'not-an-array' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    ).rejects.toMatchObject({ code: 'CONTRACT_MISMATCH' });

    await expect(
      fetchAisReplay({ bbox: [20, 35, 30, 42], atUtc: AT }, async () =>
        new Response(JSON.stringify({ ok: true, ships: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    ).rejects.toBeInstanceOf(AisHistoryContractError);
  });
});
