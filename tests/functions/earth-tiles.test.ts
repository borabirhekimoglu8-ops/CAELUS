// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleEarthTiles } from '../../functions/api/tiles/_earth';

const origin = 'https://app.caelusmaritime.dev';
const listing = '<ListBucketResult><CommonPrefixes><Prefix>tiles/2026-11-18.0/</Prefix></CommonPrefixes><CommonPrefixes><Prefix>tiles/2026-12-16.0/</Prefix></CommonPrefixes></ListBucketResult>';
const ask = (path: string, range?: string) => new Request(origin + path, range ? { headers: { Range: range } } : undefined);
const file = '/api/tiles/earth/2026-12-16.0/base.pmtiles';

describe('detailed coast tiles (Overture Maps)', () => {
  it('names the newest release', async () => {
    const res = await handleEarthTiles(ask('/api/tiles/earth'), (async () => new Response(listing)) as typeof fetch);
    expect(await res.json()).toMatchObject({ ok: true, release: '2026-12-16.0' });
  });

  it('passes one byte range on and says whose data it is', async () => {
    let asked = '';
    let sent: string | null = '';
    const res = await handleEarthTiles(ask(file, 'bytes=10-13'), (async (url: string, init: RequestInit) => {
      asked = url;
      sent = new Headers(init.headers).get('Range');
      return new Response(new Uint8Array([1, 2, 3, 4]), { status: 206, headers: { 'Content-Range': 'bytes 10-13/900', ETag: '"a"' } });
    }) as unknown as typeof fetch);
    expect(asked).toBe('https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-12-16.0/base.pmtiles');
    expect(sent).toBe('bytes=10-13');
    expect(res.status).toBe(206);
    expect(res.headers.get('Content-Range')).toBe('bytes 10-13/900');
    expect(res.headers.get('X-Tile-Attribution')).toContain('OpenStreetMap');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('never asks the source for a whole archive or another file', async () => {
    const never = (async () => { throw new Error('asked'); }) as typeof fetch;
    expect((await handleEarthTiles(ask(file), never)).status).toBe(416);
    expect((await handleEarthTiles(ask(file, 'bytes=0-'), never)).status).toBe(416);
    expect((await handleEarthTiles(ask(file, 'bytes=0-99999999'), never)).status).toBe(416);
    expect((await handleEarthTiles(ask('/api/tiles/earth/2026-12-16.0/places.pmtiles', 'bytes=0-9'), never)).status).toBe(404);
    expect((await handleEarthTiles(ask('/api/tiles/earth/..%2f/base.pmtiles', 'bytes=0-9'), never)).status).toBe(404);
  });

  it('answers 502 when the source does not', async () => {
    const down = (async () => new Response('SlowDown', { status: 503 })) as typeof fetch;
    expect((await handleEarthTiles(ask(file, 'bytes=0-9'), down)).status).toBe(502);
    expect((await handleEarthTiles(ask('/api/tiles/earth'), down)).status).toBe(502);
  });
});
