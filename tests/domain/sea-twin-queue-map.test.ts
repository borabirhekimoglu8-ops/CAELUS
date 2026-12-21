import { describe, expect, it } from 'vitest';
import type { FutureViewVessel } from '../../src/domain/seaTwin/futureView';
import { boxPolygon, liveQueue, pulseAt } from '../../src/domain/seaTwin/queueMap';

const NOW = Date.parse('2026-12-21T18:00:00Z');
const v = (over: Partial<FutureViewVessel>): FutureViewVessel => ({
  mmsi: '1',
  name: 'x',
  lat: 41.0,
  lon: 29.0,
  sogKn: 0,
  cogDeg: null,
  destination: null,
  reportedAtMs: NOW - 5 * 60_000,
  navStatus: 1,
  ...over,
});

describe('live queue on the map', () => {
  it('counts ships waiting in each area with the batch rule and leaves the rest out', () => {
    const q = liveQueue(
      [
        v({}),
        v({ navStatus: 0, sogKn: 0.2 }),
        v({ navStatus: 5, sogKn: 0 }), // moored at a berth: not queueing
        v({ navStatus: 0, sogKn: 9 }), // under way
        v({ reportedAtMs: NOW - 3 * 3_600_000 }), // stale fix
        v({ lat: 1.2, lon: 103.8 }), // Singapore
        v({ lat: 10, lon: 10 }), // outside every area
      ],
      NOW
    );
    const bos = q.areas.find((a) => a.area === 'bosphorus_approaches')!;
    expect(bos).toMatchObject({ count: 2, anchored: 1 });
    expect(q.areas.find((a) => a.area === 'singapore_malacca')!.count).toBe(1);
    expect(q.areas.find((a) => a.area === 'gibraltar')!.count).toBe(0);
    expect(q.ships.features).toHaveLength(3);
    expect(q.ships.features[0].properties).toMatchObject({ area: 'bosphorus_approaches', anchored: true, ageMin: 5 });
    expect(q.boxes.features).toHaveLength(6);
  });

  it('draws an area box as a closed lon/lat ring', () => {
    expect(boxPolygon([40.7, 28.4, 41.6, 29.6]).coordinates[0]).toEqual([
      [28.4, 40.7],
      [29.6, 40.7],
      [29.6, 41.6],
      [28.4, 41.6],
      [28.4, 40.7],
    ]);
  });

  it('pulses from a small bright ring to a wide faded one', () => {
    expect(pulseAt(0)).toEqual({ radius: 5, opacity: 0.85 });
    expect(pulseAt(800).radius).toBeCloseTo(9.5, 6);
    expect(pulseAt(1599).opacity).toBeLessThan(0.01);
    expect(pulseAt(1600)).toEqual(pulseAt(0));
  });
});
