import { describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { OSM_ATTRIBUTION, onRequestGet, portTwinUrl } from '../../functions/api/v1/sea-twin/port-twin';
import workerApp from '../../deploy/cloudflare/worker-app';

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

  it('serves the ships snapshot and the OpenStreetMap geometry with credit, checking their shape', async () => {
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
    expect(await osm.json()).toMatchObject({
      ok: true,
      type: 'FeatureCollection',
      attribution: OSM_ATTRIBUTION,
      features: [],
    });
    expect(OSM_ATTRIBUTION).toBe('© OpenStreetMap contributors, ODbL');
    expect(asked).toEqual([portTwinUrl('NLRTM', 'ships'), portTwinUrl('NLRTM', 'osm')]);
    expect(asked[1]).toMatch(/port_twin_nlrtm_osm\.geojson$/);
    const bad = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/port-twin?port=NLRTM&layer=osm'), async () => new Response('{"ships":[]}'));
    expect(bad.status).toBe(503);
    expect(await bad.json()).toMatchObject({ ok: false, status: 'unknown', error: 'SUMMARY_UNREACHABLE', reason: 'UNEXPECTED_SHAPE' });
  });

  it('returns an explicit unknown status when a port geometry file is missing (404) without pinning 404 for 10 min', async () => {
    let seenInit: (RequestInit & { cf?: { cacheTtlByStatus?: Record<string, number> } }) | undefined;
    const res = await onRequestGet(
      ctx('https://x.test/api/v1/sea-twin/port-twin?port=SGSIN&layer=osm'),
      async (_url, init) => {
        seenInit = init as RequestInit & { cf?: { cacheTtlByStatus?: Record<string, number> } };
        return new Response('Not Found', { status: 404 });
      }
    );
    expect(seenInit?.cf?.cacheTtlByStatus).toEqual({ '200-299': 600, '404': 10, '500-599': 0 });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      ok: false,
      status: 'unknown',
      error: 'NOT_MEASURED_YET',
      reason: 'NOT_MEASURED_YET',
      upstream_status: 404,
      source_url: portTwinUrl('SGSIN', 'osm'),
    });
  });

  it('routes through deploy/cloudflare/worker-app.ts for KV-mirrored OSM geometry and missing files', async () => {
    const payload = JSON.stringify({
      type: 'FeatureCollection',
      unlocode: 'USHOU',
      attribution: '© OpenStreetMap contributors (ODbL)',
      features: [
        {
          type: 'Feature',
          properties: { kind: 'quay', osm: 'way/10' },
          geometry: { type: 'LineString', coordinates: [[-95.0, 29.7], [-94.99, 29.71]] },
        },
      ],
    });
    const kvBytes = new TextEncoder().encode(payload).buffer;
    const mockKv = {
      get: async (key: string, type?: string) => {
        if (key === 'files:sea-twin-latest/port_twin_ushou_osm.geojson' && type === 'arrayBuffer') {
          return kvBytes.slice(0);
        }
        return null;
      },
      put: async () => undefined,
      delete: async () => undefined,
      list: async () => ({ keys: [], list_complete: true }),
    };

    const execCtx = { waitUntil: () => undefined, passThroughOnException: () => undefined };
    const env = { CAELUS_FLAGS: mockKv } as unknown as Parameters<typeof workerApp.fetch>[1];

    const okRes = await workerApp.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/sea-twin/port-twin?port=USHOU&layer=osm'),
      env,
      execCtx as unknown as Parameters<typeof workerApp.fetch>[2]
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as Record<string, unknown>;
    expect(okJson).toMatchObject({
      ok: true,
      unlocode: 'USHOU',
      attribution: '© OpenStreetMap contributors, ODbL',
    });
    expect(Array.isArray(okJson.features)).toBe(true);
    expect((okJson.features as unknown[]).length).toBe(1);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    try {
      const missRes = await workerApp.fetch(
        new Request('https://app.caelusmaritime.dev/api/v1/sea-twin/port-twin?port=NLRTM&layer=osm'),
        env,
        execCtx as unknown as Parameters<typeof workerApp.fetch>[2]
      );
      expect(missRes.status).toBe(503);
      expect(await missRes.json()).toMatchObject({
        ok: false,
        status: 'unknown',
        error: 'NOT_MEASURED_YET',
        reason: 'NOT_MEASURED_YET',
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
