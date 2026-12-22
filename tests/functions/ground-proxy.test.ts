// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildGroundUrl, handleGroundTile } from '../../functions/api/v1/sea-layers/ground';
import { onRequestGet } from '../../functions/api/v1/sea-layers/ground/[[path]]';

const url = 'https://app.caelusmaritime.dev/api/v1/sea-layers/ground/3/2/4';
const answer = (body: BodyInit, status: number, type: string) => (async () => new Response(body, { status, headers: { 'Content-Type': type } })) as typeof fetch;

describe('satellite ground tile proxy', () => {
  it('asks NASA GIBS for the Blue Marble tile, row before column', () => {
    expect(buildGroundUrl({ z: 3, y: 2, x: 4 })).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/3/2/4.jpeg'
    );
  });

  it('serves the picture same-origin, for a month, with its credit', async () => {
    const res = await handleGroundTile(new Request(url), '3', '2', '4', answer(new Uint8Array([0xff, 0xd8]), 200, 'image/jpeg'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('Cache-Control')).toContain('max-age=2592000');
    expect(res.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(res.headers.get('X-Tile-Attribution')).toContain('NASA');
  });

  it('never passes an error off as a picture', async () => {
    for (const fetchFn of [answer('down', 503, 'text/plain'), answer('<ExceptionReport/>', 200, 'text/xml')]) {
      const res = await handleGroundTile(new Request(url), '3', '2', '4', fetchFn);
      expect(res.status).toBe(502);
      expect(((await res.json()) as { error: string }).error).toBe('GROUND_UPSTREAM_UNAVAILABLE');
    }
  });

  it('refuses tiles that do not exist', async () => {
    for (const path of ['9/0/0', '2/4/0', '2/0', 'a/b/c']) {
      const request = new Request(`https://app.caelusmaritime.dev/api/v1/sea-layers/ground/${path}`);
      expect((await onRequestGet({ request } as never)).status).toBe(400);
    }
  });
});
