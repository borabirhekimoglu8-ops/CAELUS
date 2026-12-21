// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../../functions/api/v1/ais/track/[mmsi]';
import { ensureD1Schema } from '../../functions/api/_d1_migrate';
import {
  AisHistoryContractError,
  AisVesselTrackReplySchema,
  fetchAisVesselTrack,
} from '../../src/contracts/aisHistory';
import { createD1 } from '../helpers/d1Sqlite';

function makeRequest(mmsi: string, query = ''): Request {
  return new Request(`https://app.caelusmaritime.dev/api/v1/ais/track/${mmsi}${query}`);
}

describe('GET /api/v1/ais/track/:mmsi (prompt 26.2 / 21.6)', () => {
  it('returns only stored AIS track points with firstObservedUtc and real coverageHours', async () => {
    const db = createD1();
    await ensureD1Schema(db);

    const nowMs = Date.now();
    const hAgo = (h: number) => new Date(nowMs - h * 3_600_000).toISOString();

    // 3 points inside the 24h window (oldest 6h ago) + 1 point older than 24h (excluded).
    const rows = [
      ['271000999', hAgo(30), 40.9, 28.9, 12.1, 45, 0, 'openwaters', hAgo(30)],
      ['271000999', hAgo(6), 41.01, 28.95, 11.4, 30, 0, 'openwaters', hAgo(6)],
      ['271000999', hAgo(3), 41.05, 29.01, 11.8, 32, 0, 'openwaters', hAgo(3)],
      ['271000999', hAgo(1), 41.1, 29.06, 12.0, 35, 0, 'digitraffic', hAgo(1)],
      ['271000111', hAgo(2), 38.4, 27.1, 10.0, 180, 0, 'openwaters', hAgo(2)],
    ] as const;

    for (const r of rows) {
      await db
        .prepare(
          `INSERT INTO ais_track_points
             (mmsi, bucket_utc, lat, lon, sog_kn, cog_deg, nav_status, source, observed_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(...r)
        .run();
    }

    const res = await onRequestGet({
      request: makeRequest('271000999', '?hours=24'),
      env: { DB: db },
      params: { mmsi: '271000999' },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const parsed = AisVesselTrackReplySchema.parse(body);

    expect(parsed.mmsi).toBe('271000999');
    expect(parsed.requestedHours).toBe(24);
    expect(parsed.points).toHaveLength(3);
    expect(parsed.firstObservedUtc).toBe(parsed.points[0].observedUtc);
    expect(parsed.coverageHours).toBeGreaterThanOrEqual(5.9);
    expect(parsed.coverageHours).toBeLessThanOrEqual(6.1);
  });

  it('returns zero points and zero coverageHours when the vessel has no stored history', async () => {
    const db = createD1();
    await ensureD1Schema(db);

    const res = await onRequestGet({
      request: makeRequest('271000888', '?hours=24'),
      env: { DB: db },
      params: { mmsi: '271000888' },
    });
    expect(res.status).toBe(200);
    const parsed = AisVesselTrackReplySchema.parse(await res.json());
    expect(parsed.points).toEqual([]);
    expect(parsed.firstObservedUtc).toBeNull();
    expect(parsed.coverageHours).toBe(0);
  });

  it('rejects invalid MMSI or hours and throws CONTRACT_MISMATCH on drifted client replies', async () => {
    const badMmsi = await onRequestGet({
      request: makeRequest('bad'),
      env: {},
      params: { mmsi: 'bad' },
    });
    expect(badMmsi.status).toBe(400);

    const badHours = await onRequestGet({
      request: makeRequest('271000999', '?hours=999'),
      env: {},
      params: { mmsi: '271000999' },
    });
    expect(badHours.status).toBe(400);

    await expect(
      fetchAisVesselTrack('271000999', 24, async () =>
        new Response(JSON.stringify({ ok: true, mmsi: '271000999' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    ).rejects.toBeInstanceOf(AisHistoryContractError);
  });
});
