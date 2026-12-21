import { describe, expect, it } from 'vitest';
import type { SeaTwinAccuracy } from '../../src/domain/seaTwin/accuracy';
import { PORT_TWINS, type PortTwinShip } from '../../src/domain/seaTwin/portTwin';
import {
  beamFor,
  boxSizeM,
  footprint,
  frameForBox,
  osmToTwinGeometry,
  scrubShips,
  toLocal,
  twinHorizons,
} from '../../src/domain/seaTwin/portTwinScene';

const RTM = PORT_TWINS[0];

const ship = (over: Partial<PortTwinShip>): PortTwinShip => ({
  lat: 51.95,
  lon: 4.05,
  headingDeg: 90,
  cogDeg: 90,
  sogKn: 0,
  navStatus: 5,
  category: 'cargo',
  lengthM: 200,
  lengthFromType: false,
  ageMin: 5,
  ...over,
});

const bucket = (horizonH: number, method: string, n: number, p50Nm: number, p90Nm: number) => ({
  area: 'rotterdam_approaches',
  horizonH,
  method,
  n,
  p50Nm,
  p90Nm,
  baselineP50Nm: null,
  baselineP90Nm: null,
});

const accuracy = {
  minSamplesToShow: 50,
  measuredHorizons: { rotterdam_approaches: [1, 6] } as Record<string, number[]>,
  buckets: [bucket(6, 'dead_reckoning', 120, 2.1, 6.4), bucket(6, 'stationary', 300, 0.1, 0.4), bucket(1, 'stationary', 10, 0, 0.1)],
} as unknown as SeaTwinAccuracy;

describe('port twin scene geometry', () => {
  it('lays the box out in metres around its centre, north towards -z', () => {
    const f = frameForBox(RTM.box);
    const [x, z] = toLocal(f, f.lat0 + 0.01, f.lon0 + 0.01);
    expect(x).toBeGreaterThan(680);
    expect(x).toBeLessThan(700);
    expect(z).toBeCloseTo(-1112.6, 0);
    const { widthM, depthM } = boxSizeM(RTM.box);
    expect(widthM).toBeGreaterThan(70_000);
    expect(depthM).toBeGreaterThan(28_000);
  });

  it('offers only the horizons the port area has measured', () => {
    expect(twinHorizons(accuracy, 'rotterdam_approaches')).toEqual([1, 6]);
    expect(twinHorizons(null, 'rotterdam_approaches')).toEqual([]);
    expect(twinHorizons(accuracy, 'bosphorus')).toEqual([]);
  });

  it('moves a ship only with a measured band and fades the rest', () => {
    const snap = {
      box: RTM.box,
      area: RTM.area,
      ships: [
        ship({ sogKn: 10, navStatus: 0, cogDeg: 0, headingDeg: 5, ageMin: 6 }),
        ship({ sogKn: 0, navStatus: 1 }),
        ship({ sogKn: 10, navStatus: 0, cogDeg: 0, ageMin: 50 }),
      ],
    };
    const now = scrubShips(snap, 0, accuracy);
    expect(now.map((s) => s.state)).toEqual(['now', 'now', 'now']);

    const six = scrubShips(snap, 6, accuracy);
    expect(six[0]).toMatchObject({ state: 'projected', method: 'dead_reckoning', band: { p90Nm: 6.4 } });
    // 10 kn north for 6.1 h is about 61 nm, so z moves about 113 km towards -z.
    expect(six[0].z - now[0].z).toBeLessThan(-110_000);
    expect(six[0].headingRad).toBe(0);
    expect(six[1]).toMatchObject({ state: 'projected', method: 'stationary', x: now[1].x, z: now[1].z });
    // Fix older than the 6 h tolerance (0.6 h): not projected.
    expect(six[2]).toMatchObject({ state: 'faded', reason: 'fix_too_old' });

    // +1 h: stationary bucket has only 10 samples (below 50), so nothing moves.
    const one = scrubShips(snap, 1, accuracy);
    expect(one[1]).toMatchObject({ state: 'faded', reason: 'not_measured' });
    expect(scrubShips(snap, 6, null)[1]).toMatchObject({ state: 'faded', reason: 'not_measured' });
  });

  it('sizes ships by length and points the bow along the heading', () => {
    expect(beamFor(366)).toBeCloseTo(56.3, 1);
    expect(beamFor(20)).toBe(4);
    const fp = footprint({ x: 0, z: 0, lengthM: 200, beamM: 30, headingRad: Math.PI / 2 });
    // Heading east: the bow is at +x.
    expect(fp[0][0]).toBeCloseTo(100, 6);
    expect(fp[0][1]).toBeCloseTo(0, 6);
  });

  it('turns OpenStreetMap features into walls, areas and berths, and skips the rest', () => {
    const geo = osmToTwinGeometry(RTM.box, [
      { properties: { kind: 'quay' }, geometry: { type: 'LineString', coordinates: [[4.0, 51.9], [4.01, 51.9], [4.01, 51.9], [4.02, 51.91]] } },
      {
        properties: { kind: 'anchorage', name: 'Maas Noord' },
        geometry: { type: 'Polygon', coordinates: [[[3.6, 52.0], [3.7, 52.0], [3.7, 52.05], [3.6, 52.0]]] },
      },
      { properties: { kind: 'anchorage' }, geometry: { type: 'Point', coordinates: [3.5, 52.0] } },
      { properties: { kind: 'berth', ref: 'ECT 5' }, geometry: { type: 'Point', coordinates: [4.03, 51.95] } },
      { properties: { kind: 'road' }, geometry: { type: 'LineString', coordinates: [[4.0, 51.9], [4.1, 51.9]] } },
      { properties: { kind: 'pier' }, geometry: null },
    ]);
    expect(geo.walls).toHaveLength(2);
    expect(geo.walls[0].quad[2][1]).toBe(8);
    expect(geo.areas.map((a) => a.kind)).toEqual(['anchorage', 'anchorage']);
    expect(geo.areas[0].name).toBe('Maas Noord');
    expect(geo.berths).toEqual([expect.objectContaining({ ref: 'ECT 5' })]);
    expect(geo.counts).toEqual({ quay: 1, anchorage: 2, berth: 1 });
  });
});
