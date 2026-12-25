import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { onRequestGet, SEA_LAYERS_RELEASE } from '../../functions/api/v1/sea-layers/layer';
import wrecksFixture from '../fixtures/seaLayers/emodnet-wwshipwrecks-bosphorus.json';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const ctx = (path: string, env: Record<string, unknown> = {}) =>
  ({ request: new Request(`https://x.test${path}`), env }) as unknown as PagesContext;
const off = (path: string) => ctx(`${path}${path.includes('?') ? '&' : '?'}flags=-sea_layers`);
const fail = async (): Promise<Response> => {
  throw new Error('network down');
};

describe('GET /api/v1/sea-layers/:layer', () => {
  it('is on by default and turns off cleanly via ?flags=-sea_layers or KV kill-switch', async () => {
    const defRes = await onRequestGet(ctx('/api/v1/sea-layers/waves'), 'waves', { fetchFn: fail, nowMs: NOW });
    expect(defRes.status).toBe(200);
    expect(await defRes.json()).toMatchObject({ layer: 'waves', status: 'bilinmiyor', data: null });

    const queryOff = await onRequestGet(off('/api/v1/sea-layers/waves'), 'waves', { fetchFn: fail });
    expect(queryOff.status).toBe(404);
    expect(await queryOff.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_layers' });

    const kv = {
      get: async (key: string) =>
        key === 'flags:v1' ? new TextEncoder().encode('{"sea_layers":false}').buffer : null,
    };
    const kvOff = await onRequestGet(ctx('/api/v1/sea-layers/waves', { CAELUS_FLAGS: kv }), 'waves', { fetchFn: fail });
    expect(kvOff.status).toBe(404);
    expect(await kvOff.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_layers' });
  });

  it.each(['waves', 'wind', 'cyclones'])('still serves %s to the world stage when sea_layers is killed', async (layer) => {
    const res = await onRequestGet(off(`/api/v1/sea-layers/${layer}?view=world`), layer, { fetchFn: fail, nowMs: NOW });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ layer });
  });

  it.each(['wrecks', 'sentinel2', 'stations'])('keeps %s off for the world view when sea_layers is killed', async (layer) => {
    const res = await onRequestGet(off(`/api/v1/sea-layers/${layer}?view=world`), layer, { fetchFn: fail });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_layers' });
  });

  it('rejects unknown layers and wreck requests without a small bbox', async () => {
    expect((await onRequestGet(ctx('/api/v1/sea-layers/opensky'), 'opensky', { fetchFn: fail })).status).toBe(400);
    const res = await onRequestGet(ctx('/api/v1/sea-layers/wrecks?bbox=30,10,50,40'), 'wrecks', { fetchFn: fail });
    expect(res.status).toBe(400);
  });

  it.each(['waves', 'wind', 'cyclones'])('degrades %s to bilinmiyor when the pack cannot be reached', async (layer) => {
    const res = await onRequestGet(ctx(`/api/v1/sea-layers/${layer}`), layer, { fetchFn: fail, nowMs: NOW });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ layer, status: 'bilinmiyor', data: null, stale: true });
  });

  it('says the grid was never built yet when the release has no meta', async () => {
    const res = await onRequestGet(ctx('/api/v1/sea-layers/waves'), 'waves', {
      fetchFn: async () => new Response('', { status: 404 }),
      nowMs: NOW,
    });
    expect(await res.json()).toMatchObject({ status: 'bilinmiyor', reason: 'Izgara henüz hiç üretilmedi.' });
  });

  it('streams the grid file through with source, time and stale flag', async () => {
    const asked: string[] = [];
    const grid = { version: 1, model: 'ncep_gfswave025', nlat: 1, nlon: 2, steps: [{ valid_utc: '2026-12-16T09:00:00Z', wave_height_m: [1.2, null] }] };
    const res = await onRequestGet(ctx('/api/v1/sea-layers/waves'), 'waves', {
      nowMs: NOW,
      fetchFn: async (u) => {
        asked.push(String(u));
        if (String(u).endsWith('sea_layers_grid_meta.json')) {
          return new Response(
            JSON.stringify({ version: 1, generated_utc: '2026-12-16T09:40:00Z', wave_model: 'ncep_gfswave025', wind_model: 'ecmwf_ifs025', valid_utc: ['2026-12-16T09:00:00Z'], wave_cells: [1], wind_cells: [2] })
          );
        }
        return new Response(JSON.stringify(grid));
      },
    });
    expect(asked).toEqual([`${SEA_LAYERS_RELEASE}/sea_layers_grid_meta.json`, `${SEA_LAYERS_RELEASE}/sea_layers_waves.json`]);
    const body = await res.json();
    expect(body).toMatchObject({ layer: 'waves', status: 'ok', observed_utc: '2026-12-16T09:40:00Z', stale: false, data: grid });
    expect(body.attribution).toMatch(/Open-Meteo/);
  });

  it('marks a 10-hour-old grid as stale', async () => {
    const res = await onRequestGet(ctx('/api/v1/sea-layers/wind'), 'wind', {
      nowMs: NOW,
      fetchFn: async (u) =>
        String(u).endsWith('meta.json')
          ? new Response(JSON.stringify({ version: 1, generated_utc: '2026-12-16T02:00:00Z', wave_model: 'a', wind_model: 'b', valid_utc: [], wave_cells: [1], wind_cells: [1] }))
          : new Response('{}'),
    });
    expect(await res.json()).toMatchObject({ status: 'ok', stale: true });
  });

  it('serves wrecks from EMODnet for the box with the EMODnet credit', async () => {
    let asked = '';
    const res = await onRequestGet(ctx('/api/v1/sea-layers/wrecks?bbox=40.7,28.4,41.6,29.6'), 'wrecks', {
      nowMs: NOW,
      fetchFn: async (u) => {
        asked = String(u);
        return new Response(JSON.stringify(wrecksFixture));
      },
    });
    expect(new URL(asked).hostname).toBe('ows.emodnet-humanactivities.eu');
    const body = await res.json();
    expect(body).toMatchObject({ status: 'ok', layer: 'wrecks', observed_utc: '2015-06-16T00:00:00Z' });
    expect(body.data.wrecks).toHaveLength(1);
    expect(body.attribution).toMatch(/EMODnet.*UKHO/);
  });

  it('says plainly when no clear Sentinel-2 scene exists', async () => {
    const res = await onRequestGet(ctx('/api/v1/sea-layers/sentinel2?bbox=51.8,3.9,52.1,4.4'), 'sentinel2', {
      nowMs: NOW,
      fetchFn: async () => new Response(JSON.stringify({ type: 'FeatureCollection', features: [] })),
    });
    expect(await res.json()).toMatchObject({ status: 'bilinmiyor', reason: 'Son 30 günde bu alanda bulutsuz sahne yok.' });
  });

  it('builds the station layer from coverage without identities', async () => {
    const res = await onRequestGet(ctx('/api/v1/sea-layers/stations'), 'stations', {
      nowMs: NOW,
      fetchFn: fail,
      coverageFn: async () =>
        new Response(JSON.stringify({ stations: [{ station_id: 'st_1', label: 'home', station_kind: 'shore', lat: 36.123, lon: 27.456, last_seen_utc: '2026-12-16T11:30:00Z' }] })),
    });
    const body = await res.json();
    expect(body).toMatchObject({ status: 'ok', stale: false, data: [{ lat: 36.1, lon: 27.5, kind: 'shore' }] });
    expect(JSON.stringify(body)).not.toMatch(/st_1|home/);
  });
});
