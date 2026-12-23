import { describe, expect, it } from 'vitest';
import type { WaveGridFile } from '../../src/domain/seaLayers/grid';
import type { ProjectionContext } from '../../src/domain/seaTwin/project';
import type { StageShip } from '../../src/world/data/ships';
import { routeFeatures, routeWidth } from '../../src/world/layers/route';
import { destinationCode, highestOn, joinAhead, shipRoute, waveAt } from '../../src/world/route/shipRoute';
import { tourStops } from '../../src/world/tour/stops';
import { cameraHeightM, heightText } from '../../src/world/ui/HeightScale';
import { knownRuns, nearestPoint } from '../../src/world/ui/WaveProfile';
import { hoursAhead } from '../../src/world/ui/WorldTimeBar';

const T0 = Date.parse('2026-12-22T00:00:00Z');
const at = (h: number) => new Date(T0 + h * 3_600_000).toISOString();
const even = (h: number) => Array(5 * 36).fill(h);
/** 10° cells from 20°S to 20°N, the whole way round. */
const waves: WaveGridFile = {
  version: 1, generated_utc: at(0), model: 'fixture', step_deg: 10, lat_min: -20, lon_min: -180, nlat: 5, nlon: 36,
  steps: [{ valid_utc: at(0), wave_height_m: even(1) }, { valid_utc: at(6), wave_height_m: even(3) }],
};
const ship: StageShip = {
  mmsi: '271000001', name: 'FIXTURE', lat: 0, lon: 170, sogKn: 60, headingDeg: 90, reportedAt: at(0), source: 'fixture',
  lengthM: null, beamM: null, draughtM: null, shipType: null, destination: 'AAAAA>BB BBB', imo: null,
};
const sea = (extra: object = {}): ProjectionContext => ({
  portByLocode: (code) => (code === 'BBBBB' ? { unlocode: code, lat: 0, lon: -170 } : code === 'AAAAA' ? { unlocode: code, lat: 0, lon: 0 } : undefined),
  route: () => ({ distanceNm: 1200, joinStartNm: 0, joinEndNm: 0, coordinates: [[170, 0], [179, 0], [-170, 0]], method: 'sea-network', passages: [], ...extra }),
});
const good = (r: ReturnType<typeof shipRoute>) => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};

describe('the way ahead of a ship', () => {
  it('mixes the height in metres between two model steps and knows nothing beyond them', () => {
    expect(waveAt(waves, 0, 0, T0 + 3 * 3_600_000)).toBe(2);
    expect(waveAt(waves, 0, 0, T0 + 10 * 3_600_000)).toBeNull();
    const land = { ...waves, steps: [{ valid_utc: at(0), wave_height_m: Array(180).fill(null) }, waves.steps[1]!] };
    expect(waveAt(land, 0, 0, T0 + 3 * 3_600_000)).toBeNull();
  });

  it('heads for the last port of a voyage, never back to the first', () => {
    const known = (c: string) => c === 'TRGEM' || c === 'GRPIR';
    expect(destinationCode('TRGEM>GRPIR', known)).toBe('GRPIR');
    expect(destinationCode('BENAR->GR PIR', known)).toBe('GRPIR');
    expect(destinationCode('TRGEM>TRALI', known)).toBeNull();
    expect(destinationCode(null, known)).toBeNull();
  });

  it('joins the lane ahead of the ship instead of turning back to its nearest corner', () => {
    const [start, joined, next] = joinAhead([[10.4, 0.1], [10, 0], [12, 0], [14, 0]]);
    expect(start).toEqual([10.4, 0.1]);
    expect(joined![0]).toBeCloseTo(10.4);
    expect(joined![1]).toBeCloseTo(0);
    expect(next).toEqual([12, 0]);
    expect(joinAhead([[9, 0], [10, 0], [12, 0]]).map(([lon]) => lon)).toEqual([9, 10, 12]);
    expect(joinAhead([[1, 1], [2, 2]])).toEqual([[1, 1], [2, 2]]);
  });

  it('crosses the date line without a jump and gives each point its hour', () => {
    const route = good(shipRoute(ship, sea(), waves));
    expect(route.unlocode).toBe('BBBBB');
    expect(route.distanceNm).toBeCloseTo(1200.8, 0);
    expect(route.arrivalMs).toBeCloseTo(T0 + (route.distanceNm / 60) * 3_600_000, -3);
    route.points.slice(1).forEach((p, i) => expect(p.lon - route.points[i]!.lon).toBeGreaterThan(0));
    expect(route.points.at(-1)!.lon).toBeCloseTo(190);
  });

  it('finds the highest forecast wave and leaves the hours after the forecast unknown', () => {
    const route = good(shipRoute(ship, sea(), waves));
    expect(highestOn(route)!.waveM).toBeGreaterThan(2.8);
    expect(highestOn(route)!.waveM).toBeLessThanOrEqual(3);
    expect(route.points.at(-1)!.waveM).toBeNull();
    expect(highestOn(good(shipRoute(ship, sea(), null)))).toBeNull();
  });

  it('says why there is no route instead of drawing one', () => {
    const none = (extra: Partial<StageShip>, context = sea()) => shipRoute({ ...ship, ...extra }, context, waves);
    expect(none({ destination: null })).toBe('no_destination');
    expect(none({ destination: 'FOR ORDERS' })).toBe('port_not_read');
    expect(none({ sogKn: null })).toBe('speed_unknown');
    expect(none({ sogKn: 0.2 })).toBe('not_moving');
    expect(none({}, sea({ joinEndNm: 300 }))).toBe('no_sea_way');
    expect(none({}, { ...sea(), route: () => null })).toBe('no_sea_way');
  });

  it('draws known stretches by wave height and the rest as one dashed line', () => {
    const route = good(shipRoute(ship, sea(), waves));
    const lines = routeFeatures(route, route.points[3]!).features;
    expect(lines.filter((f) => f.properties?.known === false)).toHaveLength(1);
    expect(lines.filter((f) => f.properties?.known === true).length).toBeGreaterThan(10);
    expect(lines.at(-1)!.geometry).toEqual({ type: 'Point', coordinates: [route.points[3]!.lon, 0] });
    expect(routeWidth(6)).toBeGreaterThan(routeWidth(2));
    expect(routeFeatures(null, null).features).toEqual([]);
  });

  it('keeps a gap in the wave section a gap, and moves on with every step of the slider', () => {
    const route = good(shipRoute(ship, sea(), waves));
    const [a, b, c, d] = route.points;
    const runs = knownRuns([a!, { ...b!, waveM: null }, c!, d!]);
    expect(runs.map((r) => r.length)).toEqual([1, 2]);
    const step = route.distanceNm / 96;
    route.points.slice(0, -1).forEach((p, i) => expect(nearestPoint(route.points, p.nm + step)).toBeGreaterThan(i));
  });
});

describe('time and height', () => {
  it('reaches as far as the forecast, and nowhere without one', () => {
    expect(hoursAhead(waves, T0 + 1_800_000)).toBe(5);
    expect(hoursAhead(waves, T0 + 9 * 3_600_000)).toBe(0);
    expect(hoursAhead(null, T0)).toBe(0);
  });

  it('halves the height with each zoom level', () => {
    expect(cameraHeightM(3, 0, 800, 37) / cameraHeightM(4, 0, 800, 37)).toBeCloseTo(2);
    expect(cameraHeightM(5, 60, 800, 37)).toBeCloseTo(cameraHeightM(6, 0, 800, 37), 0);
    expect([heightText(236), heightText(4321), heightText(87_400), heightText(12_345_000)]).toEqual(['240 m', '4.3 km', '87 km', '12300 km']);
  });
});

describe('the tour of the day', () => {
  const peak = { ...waves, steps: [{ ...waves.steps[0]!, wave_height_m: even(1).map((h, i) => (i === 40 ? 9 : h)) }, waves.steps[1]!] };
  const facts = {
    waves: { file: peak, source: { model: 'fixture', attribution: '', stale: false } }, ships: [ship], myShips: [], ports: [{ unlocode: 'BBBBB', name: 'Harbour', country: 'BB', lat: 0, lon: -170 }], sea: sea(), nowMs: T0,
    straits: [
      { id: 'a', name: 'Quiet', lat: 1, lon: 1, daily: 10, date: '2026-12-15', disruption: null },
      { id: 'b', name: 'Busy', lat: 2, lon: 2, daily: 90, date: '2026-12-15', disruption: null },
      { id: 'c', name: 'Uncounted', lat: 3, lon: 3, daily: null, date: null, disruption: null },
    ],
  };

  it('visits the highest sea, the ship with the hardest way, that hour, and the busiest strait', () => {
    const stops = tourStops(facts);
    expect(stops.map((s) => s.id)).toEqual(['highest-sea', 'hardest-way', 'that-hour', 'strait']);
    expect(stops[0]!.to).toMatchObject({ place: { camera: { lon: -140, lat: -10 } } });
    expect(stops[1]!.text).toContain('Harbour (BBBBB)');
    expect(stops[2]!.atMs).toBeGreaterThan(T0);
    expect(stops[3]!.text).toContain('Busy');
  });

  it('puts the person’s own ship first even when another meets higher waves', () => {
    const mine = { ...ship, mmsi: '2', name: 'MINE', sogKn: 400 };
    const stop = tourStops({ ...facts, ships: [ship, mine], myShips: [{ name: 'MINE', imo: '', mmsi: '2' }] })[1]!;
    expect(stop.to).toEqual({ ship: mine });
  });

  it('leaves out what is not known', () => {
    expect(tourStops({ ...facts, waves: null, straits: null })).toEqual([]);
    expect(tourStops({ ...facts, sea: null }).map((s) => s.id)).toEqual(['highest-sea', 'strait']);
  });
});
