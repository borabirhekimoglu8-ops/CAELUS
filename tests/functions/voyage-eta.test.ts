import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearWeatherRouterCachesForTests } from '../../functions/api/v1/_weather_router';
import { onRequestGet } from '../../functions/api/v1/voyage/eta';
import { onRequestGet as seaStateGet } from '../../functions/api/v1/sea-state';

const ctx = (path: string) => ({ request: new Request(`https://x${path}`), env: {}, params: {} }) as never;

const now = Date.now();
const baseTime = new Date(now - (now % 3_600_000)).toISOString().slice(0, 16);
const baseHourlyStart = new Date(now - (now % 3_600_000)).toISOString().slice(0, 16);

const marine = (h: number) => ({
  current: { time: baseTime, wave_height: h, wave_direction: 250, wave_period: 6.5 },
  hourly: {
    time: Array.from({ length: 192 }, (_, i) => new Date(Date.parse(baseHourlyStart) + i * 3_600_000).toISOString().slice(0, 16)),
    wave_height: Array.from({ length: 192 }, () => h),
  },
});
const weather = {
  current: { time: baseTime, wind_speed_10m: 18, wind_direction_10m: 240 },
  hourly: { time: [baseTime], wind_speed_10m: [18] },
};

/** Upstreams: Wikidata gives MMSI 230629000; Digitraffic reports a position at 12 kn; Open-Meteo answers. */
function stubUpstreams(opts: { aisPosition: boolean; openMeteo: boolean }) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('query.wikidata.org'))
      return Response.json({ results: { bindings: [{ item: { value: 'https://www.wikidata.org/entity/Q1' }, mmsi: { value: '230629000' } }] } });
    if (url.includes('/ais/v1/locations'))
      return Response.json(
        opts.aisPosition
          ? { features: [{ geometry: { coordinates: [24.95, 60.15] }, properties: { sog: 12, cog: 250, heading: 251, timestampExternal: Date.now() - 120_000 } }] }
          : { features: [] }
      );
    if (url.includes('/ais/v1/vessels/230629000'))
      return Response.json({ mmsi: 230629000, name: 'TEST SHIP', destination: 'SE STO', eta: (12 << 16) | (11 << 11) | (8 << 6) | 0 });
    if (url.includes('/v1/marine')) return opts.openMeteo ? Response.json(marine(1.4)) : new Response('', { status: 502 });
    if (url.includes('/v1/forecast')) return opts.openMeteo ? Response.json(weather) : new Response('', { status: 502 });
    if (url.includes('api.met.no')) return new Response('', { status: 502 });
    return new Response('[]', { status: 200 });
  });
}

describe('GET /api/v1/voyage/eta', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearWeatherRouterCachesForTests();
  });

  it('rejects an invalid IMO', async () => {
    expect((await onRequestGet(ctx('/api/v1/voyage/eta?imo=1234568'))).status).toBe(422);
  });

  it('routes from the live AIS position, uses AIS speed and returns the sea state', async () => {
    stubUpstreams({ aisPosition: true, openMeteo: true });
    const res = await onRequestGet(ctx('/api/v1/voyage/eta?imo=9074729&toLat=59.33&toLon=18.07&unlocode=SESTO'));
    const b = (await res.json()) as any;
    expect(b.ok).toBe(true);
    expect(b.position.source).toBe('digitraffic-ais');
    expect(b.positionAgeMinutes).toBe(2);
    expect(b.voyage.destination).toBe('SE STO');
    expect(b.voyage.reportedEtaUtc).toMatch(/-12-11T08:00/);
    expect(b.speed).toEqual({ kn: 12, source: 'ais-sog' });
    expect(b.route.method).toBe('sea-network');
    expect(b.route.distanceNm).toBeGreaterThan(200);
    expect(b.route.distanceNm).toBeLessThan(280);
    expect(b.eta.reason).toBe('ok');
    expect(b.eta.hours).toBeCloseTo(b.route.distanceNm / 12, 1);
    expect(b.seaAtShip.waveHeightM).toBe(1.4);
    expect(b.arrival.reason).toBe('ok');
    expect(b.arrival.forecast.waveHeightM).toBe(1.4);
  });

  it('says why when there is no position, and keeps the sea state null when Open-Meteo is down', async () => {
    stubUpstreams({ aisPosition: false, openMeteo: false });
    const b = (await (await onRequestGet(ctx('/api/v1/voyage/eta?imo=9074729&toLat=59.33&toLon=18.07'))).json()) as any;
    expect(b.position).toBeNull();
    expect(b.eta).toEqual({ reason: 'no_position', etaUtc: null, hours: null });
    expect(b.route).toBeNull();
    expect(b.arrival.reason).toBe('upstream_unavailable');
    expect(b.seaAtShip).toBeNull();
  });

  it('uses a position and planned speed the user typed, tagged manual', async () => {
    stubUpstreams({ aisPosition: false, openMeteo: true });
    const b = (await (await onRequestGet(ctx('/api/v1/voyage/eta?imo=9074729&toLat=41.0&toLon=28.98&fromLat=38.44&fromLon=27.14&sog=11'))).json()) as any;
    expect(b.position.source).toBe('manual');
    expect(b.speed).toEqual({ kn: 11, source: 'manual' });
    expect(b.eta.reason).toBe('ok');
  });
});

describe('GET /api/v1/sea-state', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearWeatherRouterCachesForTests();
  });
  it('validates the position and returns 503 when no model answers', async () => {
    expect((await seaStateGet(ctx('/api/v1/sea-state?lat=95&lon=0'))).status).toBe(400);
    stubUpstreams({ aisPosition: false, openMeteo: false });
    expect((await seaStateGet(ctx('/api/v1/sea-state?lat=54&lon=10'))).status).toBe(503);
  });
  it('returns current and hourly values', async () => {
    stubUpstreams({ aisPosition: false, openMeteo: true });
    const b = (await (await seaStateGet(ctx('/api/v1/sea-state?lat=54&lon=10&hours=24'))).json()) as any;
    expect(b.current.waveHeightM).toBe(1.4);
    expect(b.current.windKn).toBe(18);
    expect(b.hourly).toHaveLength(24);
  });
});