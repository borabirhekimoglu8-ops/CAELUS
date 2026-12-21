// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  NASA_GIBS_BLACK_MARBLE_ATTRIBUTION,
  buildNasaGibsBlackMarbleUrl,
  handleNightLightsTile,
  validateTileCoords,
} from '../../functions/api/v1/sea-layers/night-lights';

const ONE_BY_ONE_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('Prompt 27 (Part A.4): NASA GIBS Black Marble tile proxy', () => {
  it('validates zoom/tile bounds strictly (0..8)', () => {
    expect(validateTileCoords('0', '0', '0')).toEqual({ z: 0, y: 0, x: 0 });
    expect(validateTileCoords('8', '255', '255')).toEqual({ z: 8, y: 255, x: 255 });
    expect(validateTileCoords('9', '0', '0')).toBeNull();
    expect(validateTileCoords('2', '4', '0')).toBeNull();
    expect(validateTileCoords('-1', '0', '0')).toBeNull();
    expect(validateTileCoords('abc', '0', '0')).toBeNull();
  });

  it('builds the keyless NASA GIBS WMTS Black Marble URL', () => {
    expect(buildNasaGibsBlackMarbleUrl({ z: 4, y: 5, x: 9 })).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/4/5/9.png'
    );
  });

  it('proxies PNG tiles with CORP same-origin, 24h cache, and attribution header', async () => {
    let seenUrl = '';
    const fakeFetch = (async (url: string | URL | Request) => {
      seenUrl = String(url);
      return new Response(ONE_BY_ONE_PNG, {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      });
    }) as typeof fetch;

    const req = new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/night-lights/3/2/4');
    const res = await handleNightLightsTile(req, '3', '2', '4', fakeFetch);
    expect(res.status).toBe(200);
    expect(seenUrl).toContain('VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/3/2/4.png');
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(res.headers.get('Cache-Control')).toContain('max-age=86400');
    expect(res.headers.get('X-Tile-Attribution')).toBe(NASA_GIBS_BLACK_MARBLE_ATTRIBUTION);
  });

  it('rejects out-of-range tiles with 400 and upstream outages with 502', async () => {
    const reqBad = new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/night-lights/9/0/0');
    expect((await handleNightLightsTile(reqBad, '9', '0', '0')).status).toBe(400);

    const failFetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
    const reqOk = new Request('https://app.caelusmaritime.dev/api/v1/sea-layers/night-lights/2/1/1');
    const res502 = await handleNightLightsTile(reqOk, '2', '1', '1', failFetch);
    expect(res502.status).toBe(502);
    const body = (await res502.json()) as { error: string; attribution: string };
    expect(body.error).toBe('NIGHT_LIGHTS_UPSTREAM_UNAVAILABLE');
    expect(body.attribution).toContain('NASA');
  });
});
