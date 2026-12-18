import { describe, expect, it } from 'vitest';
import type { AccuracyBucket, SeaTwinAccuracy } from '../../src/domain/seaTwin/accuracy';
import {
  accuracyRows,
  areaForPoint,
  bandFor,
  bandRing,
  futureViewToGeoJson,
  offeredHorizons,
  projectFleet,
  scoredDays,
  type FutureViewVessel,
} from '../../src/domain/seaTwin/futureView';
import { toFutureVessel } from '../../src/map/SeaTwinMapControl';
import type { LiveAisVesselTarget } from '../../src/services/liveMaritimeFeeds';

const H = 3_600_000;
const NOW = Date.parse('2026-12-16T13:00:00Z');

const bucket = (over: Partial<AccuracyBucket>): AccuracyBucket => ({
  area: 'gibraltar',
  horizonH: 1,
  method: 'all',
  n: 120,
  p50Nm: 0.5,
  p90Nm: 3,
  baselineP50Nm: 0.4,
  baselineP90Nm: 4,
  firstScoredAtUtc: '2026-12-16T11:44:00Z',
  lastScoredAtUtc: '2026-12-16T12:44:00Z',
  ...over,
});

const accuracy = (buckets: AccuracyBucket[]): SeaTwinAccuracy => ({
  generatedAtUtc: '2026-12-16T12:44:00Z',
  firstRunAtUtc: '2026-12-16T11:44:13Z',
  runs: 2,
  minSamplesToShow: 50,
  sampleRetentionDays: 8,
  buckets,
  measuredHorizons: { gibraltar: [1] } as SeaTwinAccuracy['measuredHorizons'],
});

const ship = (over: Partial<FutureViewVessel> = {}): FutureViewVessel => ({
  mmsi: '271000001',
  name: 'TEST',
  lat: 36.0,
  lon: -5.6,
  sogKn: 12,
  cogDeg: 90,
  destination: null,
  reportedAtMs: NOW - 60_000,
  navStatus: 0,
  ...over,
});

describe('sea twin future view', () => {
  it('finds the scored area of a point', () => {
    expect(areaForPoint(36.0, -5.6)).toBe('gibraltar');
    expect(areaForPoint(41.0, 29.0)).toBe('bosphorus_approaches');
    expect(areaForPoint(0, 0)).toBeNull();
  });

  it('gives no band below the show threshold', () => {
    const acc = accuracy([bucket({ method: 'dead_reckoning', n: 49 })]);
    expect(bandFor(acc, 'gibraltar', 1, 'dead_reckoning')).toBeNull();
    const ok = accuracy([bucket({ method: 'dead_reckoning', n: 50 })]);
    expect(bandFor(ok, 'gibraltar', 1, 'dead_reckoning')?.p90Nm).toBe(3);
  });

  it('offers only measured horizons', () => {
    expect(offeredHorizons(accuracy([]))).toEqual([1]);
    expect(offeredHorizons({ measuredHorizons: {} as SeaTwinAccuracy['measuredHorizons'] })).toEqual([]);
  });

  it('projects a ship only with the band of the method it used', () => {
    const acc = accuracy([bucket({ method: 'dead_reckoning', n: 80, p50Nm: 2, p90Nm: 6 })]);
    const [it1] = projectFleet([ship()], 1, acc, NOW);
    expect(it1.kind).toBe('projected');
    if (it1.kind !== 'projected') return;
    expect(it1.method).toBe('dead_reckoning');
    expect(it1.band.p90Nm).toBe(6);
    // 12 kn east for 1 h plus the fix's 1 min age: about 12.2 nm east.
    expect(it1.lon).toBeGreaterThan(-5.6 + 12 / 60 / Math.cos((36 * Math.PI) / 180) - 0.01);
  });

  it('fades ships it cannot back with a measured band', () => {
    const acc = accuracy([bucket({ method: 'stationary', n: 200, p50Nm: 0, p90Nm: 0.2 })]);
    const items = projectFleet(
      [
        ship({ mmsi: 'a' }), // dead reckoning, unmeasured
        ship({ mmsi: 'b', sogKn: 0 }), // stationary, measured
        ship({ mmsi: 'c', lat: 0, lon: 0 }), // outside areas
        ship({ mmsi: 'd', sogKn: 0, reportedAtMs: NOW - 2 * H }), // fix too old for +1 h
      ],
      1,
      acc,
      NOW
    );
    expect(items.map((i) => (i.kind === 'faded' ? i.reason : 'projected'))).toEqual(['not_measured', 'projected', 'outside_areas', 'fix_too_old']);
  });

  it('builds map features: band ring only when p90 is above zero', () => {
    const acc = accuracy([bucket({ method: 'dead_reckoning', n: 80, p90Nm: 6 }), bucket({ method: 'stationary', n: 80, p50Nm: 0, p90Nm: 0 })]);
    const geo = futureViewToGeoJson(projectFleet([ship(), ship({ mmsi: 's', sogKn: 0 })], 1, acc, NOW));
    expect(geo.points.features).toHaveLength(2);
    expect(geo.bands.features).toHaveLength(1);
    expect(geo.tracks.features).toHaveLength(1);
    const ring = bandRing(36, -5.6, 6, 16);
    expect(ring).toHaveLength(17);
    expect(ring[0]).toEqual(ring[16]);
    expect(Math.abs(ring[4][1] - 36 - 0.1)).toBeLessThan(1e-9);
  });

  it('lists every area and horizon, unmeasured ones included', () => {
    const rows = accuracyRows(accuracy([bucket({}), bucket({ method: 'route', n: 9 })]));
    expect(rows).toHaveLength(6 * 4);
    const g1 = rows.find((r) => r.area === 'gibraltar' && r.horizonH === 1)!;
    expect(g1.measured).toBe(true);
    expect(g1.methods.map((m) => m.method)).toEqual(['route']);
    expect(rows.find((r) => r.area === 'gibraltar' && r.horizonH === 6)!.measured).toBe(false);
  });

  it('counts whole scored days', () => {
    expect(scoredDays(null, NOW)).toBe(0);
    expect(scoredDays('2026-12-09T12:00:00Z', NOW)).toBe(7);
  });

  it('reads the fix time from a live AIS target', () => {
    const v = {
      id: 'x',
      mmsi: '271',
      name: 'X',
      lat: 36,
      lon: -5.6,
      sog_knots: 10,
      cog_deg: 360,
      destination: '',
      fetched_at: '2026-12-16T12:59:00Z',
      age_seconds: 120,
    } as unknown as LiveAisVesselTarget;
    const f = toFutureVessel(v, NOW);
    expect(f.reportedAtMs).toBe(Date.parse('2026-12-16T12:57:00Z'));
    expect(f.cogDeg).toBeNull();
    expect(f.destination).toBeNull();
  });
});
