import { describe, expect, it } from 'vitest';
import type { AisTrackPoint } from '../../src/contracts/aisHistory';
import { fixAt, futureOf, horizonsFor, trackLines, type ShipAccuracy } from '../../src/world/data/shipTime';
import type { StageShip } from '../../src/world/data/ships';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const point = (minutesAgo: number, lon: number): AisTrackPoint => {
  const at = new Date(NOW - minutesAgo * 60_000).toISOString();
  return { bucketUtc: at, observedUtc: at, lat: 40, lon, sogKn: 10, cogDeg: 90, navStatus: 0, source: 'openwaters' };
};
const ship: StageShip = { mmsi: '271000001', name: 'A', lat: 40.6, lon: 28.9, sogKn: 10, headingDeg: 90, reportedAt: new Date(NOW).toISOString(), source: 's', lengthM: null, beamM: null, draughtM: null, destination: null, imo: null, shipType: null };
const none: ShipAccuracy = { buckets: [], minSamplesToShow: 50, measuredHorizons: {} };

describe('the ship time lever', () => {
  it('shows only a fix recorded near the chosen moment, and leaves gaps in the track', () => {
    const points = [point(180, 26), point(170, 26.1), point(20, 27), point(10, 27.1)];
    expect(fixAt(points, NOW - 171 * 60_000)?.lon).toBe(26.1);
    expect(fixAt(points, NOW - 90 * 60_000)).toBeNull();
    expect(trackLines(points).coordinates).toHaveLength(2);
  });

  it('offers no future without a measured band, and keeps the ship where it was', () => {
    expect(horizonsFor(ship, none)).toEqual([]);
    const item = futureOf(ship, 1, none, NOW);
    expect(item.kind).toBe('faded');
    expect([item.lat, item.lon]).toEqual([40.6, 28.9]);
  });
});
