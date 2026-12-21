import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { onRequestGet, portTwinUrl } from '../../functions/api/v1/sea-twin/port-twin';

const ctx = (url: string) => ({ request: new Request(url), env: {} }) as unknown as PagesContext;
const noFetch = async (): Promise<Response> => {
  throw new Error('must not fetch');
};

describe('GET /api/v1/sea-twin/port-twin', () => {
  it('stays off when sea_twin_beta is switched off', async () => {
    const res = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=NLRTM&layer=ships&flags=sea_twin_beta=0'), noFetch);
    expect(res.status).toBe(404);
  });

  it('refuses ports without a twin and unknown layers without fetching', async () => {
    const a = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=TRIST&layer=ships'), noFetch);
    expect(a.status).toBe(400);
    expect(await a.json()).toMatchObject({ error: 'UNKNOWN_PORT_TWIN', ports: ['NLRTM', 'SGSIN', 'USHOU'] });
    const b = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=NLRTM&layer=../x'), noFetch);
    expect(b.status).toBe(400);
  });

  it('serves the ships snapshot and the OpenStreetMap geometry, checking their shape', async () => {
    const asked: string[] = [];
    const ships = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=nlrtm&layer=ships'), async (u) => {
      asked.push(String(u));
      return new Response(JSON.stringify({ unlocode: 'NLRTM', ships: [] }));
    });
    expect(await ships.json()).toMatchObject({ ok: true, unlocode: 'NLRTM', ships: [] });
    const osm = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=NLRTM&layer=osm'), async (u) => {
      asked.push(String(u));
      return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }));
    });
    expect(osm.status).toBe(200);
    expect(asked).toEqual([portTwinUrl('NLRTM', 'ships'), portTwinUrl('NLRTM', 'osm')]);
    expect(asked[1]).toMatch(/port_twin_nlrtm_osm\.geojson$/);
    const bad = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=NLRTM&layer=osm'), async () => new Response('{"ships":[]}'));
    expect(bad.status).toBe(503);
  });
});
