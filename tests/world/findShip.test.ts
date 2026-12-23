import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchLastFix, shipCandidates } from '../../src/world/data/findShip';
import type { StageShip } from '../../src/world/data/ships';

const live = [{ mmsi: '271000001', name: 'İZMİR STAR', imo: '9000001' }] as unknown as StageShip[];
const index = [
  { name: 'Izmir Star', imo: '9000001', mmsi: '271000001' },
  { name: 'Izmir Pearl', imo: '9000002', mmsi: '—' },
];

describe('shipCandidates', () => {
  it('lists a reporting ship once, first, and marks one without an MMSI', () => {
    const found = shipCandidates('izmir', live, index);
    expect(found.map((c) => c.name)).toEqual(['İZMİR STAR', 'Izmir Pearl']);
    expect(found[0]!.live).toBe(live[0]);
    expect(found[1]!.mmsi).toBeNull();
  });

  it('finds by IMO written with its letters', () => {
    expect(shipCandidates('IMO 9000001', live, []).map((c) => c.mmsi)).toEqual(['271000001']);
  });
});

describe('fetchLastFix', () => {
  afterEach(() => vi.unstubAllGlobals());
  const point = (observedUtc: string, lat: number) => ({ bucketUtc: observedUtc, observedUtc, lat, lon: 1, sogKn: null, cogDeg: null, navStatus: null, source: 'openwaters' });
  const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', async () => ({ ok, json: async () => body }));
  const reply = (points: unknown[]) => ({ ok: true, mmsi: '271000001', requestedHours: 192, firstObservedUtc: null, coverageHours: 0, points });

  it('gives the newest recorded position', async () => {
    answer(reply([point('2026-12-22T10:00:00Z', 2), point('2026-12-22T09:00:00Z', 1)]));
    expect(await fetchLastFix('271000001')).toMatchObject({ status: 'ok', lat: 2, observedUtc: '2026-12-22T10:00:00Z' });
  });

  it('keeps "nothing recorded" apart from "could not read"', async () => {
    answer(reply([]));
    expect(await fetchLastFix('271000001')).toEqual({ status: 'none' });
    answer({}, false);
    expect(await fetchLastFix('271000001')).toEqual({ status: 'unknown' });
  });
});
