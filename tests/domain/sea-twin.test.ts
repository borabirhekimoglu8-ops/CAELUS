import { describe, expect, it } from 'vitest';
import graph from '../../src/domain/voyage/marnetGraph.json';
import { SeaRouter, greatCircleNm, type MarnetGraphData } from '../../src/domain/voyage/seaRoute';
import { SEA_TWIN_AREAS } from '../../src/domain/seaTwin/areas';
import {
  MIN_SAMPLES_TO_SHOW,
  addOrigins,
  buildAccuracy,
  emptySeaTwinState,
  pruneState,
  quantile,
  scoreOrigins,
  type Observation,
} from '../../src/domain/seaTwin/accuracy';
import { destinationPoint, parseDestinationLocode, projectPosition, type TwinOrigin } from '../../src/domain/seaTwin/project';

const H = 3_600_000;
const T0 = Date.parse('2026-12-16T00:00:00Z');

const ship = (over: Partial<TwinOrigin> = {}): TwinOrigin => ({
  mmsi: '271000001',
  lat: 36.0,
  lon: -5.6,
  sogKn: 12,
  cogDeg: 90,
  navStatus: 0,
  destination: null,
  tMs: T0,
  ...over,
});

describe('sea twin areas', () => {
  it('has six areas on four continents with observe boxes inside the 10° Open Waters limit', () => {
    expect(SEA_TWIN_AREAS).toHaveLength(6);
    for (const a of SEA_TWIN_AREAS) {
      const [minLat, minLon, maxLat, maxLon] = a.observeBox;
      expect(maxLat - minLat).toBeLessThanOrEqual(10);
      expect(maxLon - minLon).toBeLessThanOrEqual(10);
      const [pMinLat, pMinLon, pMaxLat, pMaxLon] = a.predictBox;
      expect(pMinLat >= minLat && pMaxLat <= maxLat && pMinLon >= minLon && pMaxLon <= maxLon).toBe(true);
    }
  });
});

describe('sea twin projection', () => {
  it('keeps anchored, moored and slow ships in place', () => {
    expect(projectPosition(ship({ navStatus: 1 }), 6)).toMatchObject({ lat: 36, lon: -5.6, method: 'stationary' });
    expect(projectPosition(ship({ navStatus: 5 }), 6).method).toBe('stationary');
    expect(projectPosition(ship({ sogKn: 0.2 }), 6).method).toBe('stationary');
  });

  it('dead-reckons along course at reported speed', () => {
    const p = projectPosition(ship(), 2);
    expect(p.method).toBe('dead_reckoning');
    expect(greatCircleNm(36, -5.6, p.lat, p.lon)).toBeCloseTo(24, 3);
    expect(p.lon).toBeGreaterThan(-5.6);
  });

  it('reads UN/LOCODEs out of AIS destination text', () => {
    const known = (c: string) => ['NLRTM', 'TRIST', 'BEANR'].includes(c);
    expect(parseDestinationLocode('NLRTM', known)).toBe('NLRTM');
    expect(parseDestinationLocode('NL RTM', known)).toBe('NLRTM');
    expect(parseDestinationLocode('TRIST>NLRTM', known)).toBe('NLRTM');
    expect(parseDestinationLocode('NL RTM > BE ANR', known)).toBe('BEANR');
    expect(parseDestinationLocode('FOR ORDERS', known)).toBeNull();
    expect(parseDestinationLocode('XXABC', known)).toBeNull();
  });

  it('follows the sea-lane route to a known destination and stops at the port', () => {
    const router = new SeaRouter(graph as MarnetGraphData);
    const port = { unlocode: 'ESALG', lat: 36.13, lon: -5.44 };
    const ctx = { portByLocode: (c: string) => (c === 'ESALG' ? port : undefined), route: router.route.bind(router) };
    const origin = ship({ lat: 35.95, lon: -5.9, destination: 'ES ALG', cogDeg: 270 });
    const near = projectPosition(origin, 0.5, ctx);
    expect(near.method).toBe('route');
    expect(near.destinationUnlocode).toBe('ESALG');
    const far = projectPosition(origin, 48, ctx);
    expect(greatCircleNm(far.lat, far.lon, port.lat, port.lon)).toBeLessThan(0.01);
  });
});

describe('sea twin accuracy loop', () => {
  it('scores a projection at the real elapsed time against the later fix and the stays-put baseline', () => {
    const state = emptySeaTwinState();
    expect(addOrigins(state, [ship()])).toBe(1);
    // A fix 1 h 5 min later, 13 nm east (the ship ran 1 kn faster than reported).
    const moved = destinationPoint(36, -5.6, 90, 13 * (65 / 60));
    const obs: Observation = { ...ship(), ...moved, tMs: T0 + 65 * 60_000 };
    const added = scoreOrigins(state, new Map([[obs.mmsi, obs]]), T0 + 66 * 60_000, {});
    expect(added).toBe(1);
    const [, elapsedH, err, base] = state.samples['gibraltar|1|dead_reckoning'][0];
    expect(elapsedH).toBeCloseTo(65 / 60, 3);
    expect(err).toBeCloseTo(65 / 60, 1);
    expect(base).toBeCloseTo(13 * (65 / 60), 1);
    // Scored once per horizon.
    expect(scoreOrigins(state, new Map([[obs.mmsi, obs]]), T0 + 67 * 60_000, {})).toBe(0);
  });

  it('does not score a fix outside the tolerance or outside the observe box', () => {
    const state = emptySeaTwinState();
    addOrigins(state, [ship()]);
    const late = { ...ship(), tMs: T0 + 3 * H };
    expect(scoreOrigins(state, new Map([[late.mmsi, late]]), T0 + 3 * H, {})).toBe(0);
    const away = { ...ship(), lat: 10, lon: 10, tMs: T0 + H };
    expect(scoreOrigins(state, new Map([[away.mmsi, away]]), T0 + H, {})).toBe(0);
  });

  it('only lists a horizon as measured once it has enough scored samples, and prunes old origins', () => {
    const state = emptySeaTwinState();
    for (let i = 0; i < MIN_SAMPLES_TO_SHOW; i++) {
      const o = ship({ mmsi: String(271000100 + i) });
      addOrigins(state, [o]);
      const obs = { ...o, ...destinationPoint(36, -5.6, 90, 12), tMs: T0 + H };
      scoreOrigins(state, new Map([[obs.mmsi, obs]]), T0 + H, {});
      if (i === MIN_SAMPLES_TO_SHOW - 2) {
        expect(buildAccuracy(state, T0 + H).measuredHorizons.gibraltar).toEqual([]);
      }
    }
    const acc = buildAccuracy(state, T0 + H);
    expect(acc.measuredHorizons.gibraltar).toEqual([1]);
    const all = acc.buckets.find((b) => b.area === 'gibraltar' && b.horizonH === 1 && b.method === 'all');
    expect(all?.n).toBe(MIN_SAMPLES_TO_SHOW);
    expect(all?.p50Nm).toBe(0);
    expect(all?.baselineP50Nm).toBeCloseTo(12, 1);
    expect(JSON.stringify(acc)).not.toContain('271000100');
    pruneState(state, T0 + 60 * H);
    expect(state.origins).toHaveLength(0);
  });

  it('computes linear-interpolated quantiles', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(Number.isNaN(quantile([], 0.5))).toBe(true);
  });
});
