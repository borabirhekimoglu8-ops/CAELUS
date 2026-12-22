import { describe, expect, it } from 'vitest';
import { AEGEAN_MARMARA_BBOX } from '../../functions/api/v1/ais/aegean-marmara';
import type { StageShip, StageShips } from '../../src/world/data/ships';
import { cellsInView, REGION_FEED_BOX, regionCounts, seenBy, shipState } from '../../src/world/region';

const ship = (mmsi: string, lat: number, lon: number, sogKn: number | null, reportedAt = '2026-12-22T10:00:00Z'): StageShip => ({
  mmsi, name: mmsi, lat, lon, sogKn, headingDeg: null, reportedAt, source: 'test', lengthM: null, beamM: null, draughtM: null, destination: null, imo: null, shipType: null,
});
const feed = (ships: StageShip[]): Extract<StageShips, { status: 'ok' }> => ({ status: 'ok', coverage: 'region', ships, cells: [], fetchedAt: '2026-12-22T10:00:00Z' });

describe('region view', () => {
  it('uses the same box as the live feed', () => {
    expect(REGION_FEED_BOX).toEqual({ west: AEGEAN_MARMARA_BBOX.minLon, south: AEGEAN_MARMARA_BBOX.minLat, east: AEGEAN_MARMARA_BBOX.maxLon, north: AEGEAN_MARMARA_BBOX.maxLat });
  });

  it('counts only the ships in view, by what they are doing', () => {
    const counts = regionCounts({ west: 24, south: 36, east: 28, north: 40 }, feed([
      ship('a', 37, 25, 12, '2026-12-22T10:05:00Z'),
      ship('b', 38, 26, 0.2),
      ship('c', 39, 27, null),
      ship('far', 1, 103, 10),
    ]));
    expect([counts.moving, counts.waiting, counts.unknown, counts.ships.length]).toEqual([1, 1, 1, 3]);
    expect(counts.newest).toBe('2026-12-22T10:05:00Z');
    expect(shipState(ship('d', 0, 0, 0.5))).toBe('moving');
  });

  it('knows when the feed does not look at the view', () => {
    expect(seenBy({ west: 24, south: 36, east: 28, north: 40 }, 'region')).toBe('all');
    expect(seenBy({ west: 10, south: 30, east: 40, north: 45 }, 'region')).toBe('part');
    expect(seenBy({ west: 100, south: -5, east: 110, north: 5 }, 'region')).toBe('none');
    expect(seenBy({ west: 100, south: -5, east: 110, north: 5 }, 'world')).toBe('all');
  });

  it('handles a view across the date line', () => {
    const view = { west: 170, south: -10, east: 190, north: 10 };
    expect(regionCounts(view, feed([ship('e', 0, -175, 5), ship('w', 0, 175, 5), ship('no', 0, 0, 5)])).ships.map((s) => s.mmsi)).toEqual(['e', 'w']);
    expect(cellsInView(view, [{ bbox: [-180, -5, -170, 5] as const }, { bbox: [0, -5, 10, 5] as const }])).toHaveLength(1);
  });
});
