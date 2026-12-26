import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPortByUnlocode, type MaritimePort } from '../../src/data/portsRegistry';
import { fetchVoyageEta, type VoyageEtaResponse } from '../../src/data/voyageClient';
import coastPack from '../../src/domain/coast/coastPack.json';
import { LandIndex } from '../../src/domain/coast/landIndex';
import { shipRoute } from '../../src/world/route/shipRoute';
import { computeMaritimeSeaRoute, seaDistanceNm, segmentCrossesAnyLand } from '../../src/routing/maritimeSeaRouter';
import { computeMaritimeSeaRouteAsync } from '../../src/routing/seaRouteWorkerBridge';
import { isNoSeaRoute, NoSeaRouteError } from '../../src/routing/noSeaRoute';

const land = new LandIndex(coastPack);
/** A place as the world directory gives one: a position and nothing about the berths. */
const place = (unlocode: string, lon: number, lat: number): MaritimePort => ({
  ...getPortByUnlocode('GRSMI')!,
  unlocode,
  name: unlocode,
  lon,
  lat,
  breakwaterExit: [lon, lat],
  maxDepthMeters: null,
  maxLoaMeters: null,
});
const VOLOS = place('GRVOL', 22.95, 39.37);
const ALEXANDRIA = place('EGALY', 29.87, 31.18);
const route = (a: MaritimePort, b: MaritimePort) => computeMaritimeSeaRoute(a, b, 20);
const legsOnLand = (coords: [number, number][]) => coords.slice(1).filter((c, i) => segmentCrossesAnyLand(coords[i]!, c)).length;

describe('the coastline sea routes are checked against', () => {
  it('knows land from water around the Aegean and elsewhere', () => {
    for (const p of [[26.8, 37.75], [23.9, 38.6], [32.8, 39.9], [-0.1, 51.6], [139.5, 35.9]] as [number, number][]) expect(land.onLand(p), String(p)).toBe(true);
    for (const p of [[25.5, 38.8], [23.0, 39.25], [0, 0], [179.99, 0], [-40, 40]] as [number, number][]) expect(land.onLand(p), String(p)).toBe(false);
  });

  it('sees a line over an island and the date line without a jump', () => {
    expect(land.crosses([26.5, 37.75], [27.05, 37.75])).toBe(true);
    expect(land.crosses([25.2, 38.9], [25.8, 38.9])).toBe(false);
    expect(land.crosses([179.5, 0], [180.5, 0])).toBe(false);
  });
});

describe('sea routes keep off the land', () => {
  it('sails from Samos to Volos around Euboea and the islands, not over them', () => {
    const r = route(getPortByUnlocode('GRSMI')!, VOLOS);
    expect(legsOnLand(r.pathCoords)).toBe(0);
    // It used to say 292 miles, on a line that ran over land.
    expect(r.totalDistanceNm).toBeGreaterThan(205);
    expect(r.totalDistanceNm).toBeLessThan(230);
    expect(r.estimatedHours).toBeCloseTo(r.totalDistanceNm / 20, 1);
  });

  it('agrees with the published distance from Alexandria to Volos', () => {
    // NGA Pub. 151, Distances Between Ports: 620 nautical miles.
    expect(Math.abs(route(ALEXANDRIA, VOLOS).totalDistanceNm / 620 - 1)).toBeLessThan(0.03);
  });

  it('goes around an island when its two harbours lie back to back', () => {
    const r = route(getPortByUnlocode('GRSMI')!, getPortByUnlocode('GRPTH')!);
    expect(legsOnLand(r.pathCoords)).toBe(0);
    expect(r.totalDistanceNm).toBeGreaterThan(15);
  });

  it('crosses land only in the three canals', { timeout: 20_000 }, () => {
    for (const [a, b] of [['NLRTM', 'SGSIN'], ['CNSHA', 'USLAX'], ['USNYC', 'BRSSZ'], ['TRIST', 'GRPIR']] as const) {
      const r = route(getPortByUnlocode(a)!, getPortByUnlocode(b)!);
      expect(legsOnLand(r.pathCoords), `${a}-${b}`).toBe(0);
      const suez = r.pathCoords.some(([lon, lat]) => lon > 32.2 && lon < 32.7 && lat > 30 && lat < 31);
      expect(suez, `${a}-${b}`).toBe(a === 'NLRTM');
    }
  });

  it('gives no distance at all where there is no way by sea', async () => {
    const ankara = place('TRANK', 32.85, 39.93);
    expect(() => route(getPortByUnlocode('GRSMI')!, ankara)).toThrow(NoSeaRouteError);
    expect(seaDistanceNm([26.955, 37.768], [32.85, 39.93])).toBeNull();
    const error = await computeMaritimeSeaRouteAsync(getPortByUnlocode('GRSMI')!, ankara, 20).catch((e: unknown) => e);
    expect(isNoSeaRoute(error)).toBe(true);
  });
});

describe('every place that shows a distance uses the same line', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (toLon: number, toLat: number): VoyageEtaResponse => ({
    ok: true,
    position: { lat: 37.768, lon: 26.955, sogKn: 20, cogDeg: null, headingDeg: null, name: null, navStatus: null, observedAtUtc: null, ageMin: null, source: 'user' },
    destination: { lat: toLat, lon: toLon, unlocode: null },
    route: { distanceNm: 292, coordinates: [[26.955, 37.768], [toLon, toLat]], method: 'sea-network', joinStartNm: 0, joinEndNm: 0, passages: [] },
    speed: { kn: 20, basis: 'user' },
    eta: { reason: 'ok', etaUtc: '2026-12-26T14:36:00.000Z', hours: 14.6 },
    arrival: { reason: 'ok', forecast: null, portNow: null },
    computedAtUtc: '2026-12-26T00:00:00.000Z',
  }) as unknown as VoyageEtaResponse;
  const ask = (a: VoyageEtaResponse) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(a))));
    return fetchVoyageEta('/api/v1/voyage/eta?imo=1');
  };

  it('works the arrival out again on the way over water', async () => {
    const got = await ask(answer(22.95, 39.37));
    const line = seaDistanceNm([26.955, 37.768], [22.95, 39.37])!;
    expect(got!.route!.distanceNm).toBe(line.distanceNm);
    expect(got!.eta.hours!).toBeCloseTo(line.distanceNm / 20, 1);
    // The port's forecast was for an hour the ship no longer arrives in.
    expect(got!.arrival.reason).toBe('no_eta');
  });

  it('gives no arrival time to a place no ship can reach', async () => {
    const got = await ask(answer(32.85, 39.93));
    expect(got!.route).toBeNull();
    expect(got!.eta).toMatchObject({ reason: 'no_route', etaUtc: null, hours: null });
  });

  it('keeps every corner of a line that already starts at the ship', () => {
    const line = seaDistanceNm([26.955, 37.768], [22.95, 39.37])!;
    const ahead = shipRoute(
      { lat: 37.768, lon: 26.955, sogKn: 20, destination: 'GRVOL', reportedAt: '2026-12-26T00:00:00Z' },
      { portByLocode: () => ({ unlocode: 'GRVOL', lat: 39.37, lon: 22.95 }), route: () => ({ ...line, joinStartNm: 0, joinEndNm: 0, method: 'sea-network', passages: [] }) },
      null
    );
    if (typeof ahead === 'string') throw new Error(ahead);
    expect(ahead.distanceNm).toBeCloseTo(line.distanceNm, 0);
    expect(legsOnLand(ahead.points.map((p) => [p.lon, p.lat]))).toBe(0);
  });
});
