import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { onPreviewGet } from '../../functions/api/v1/sea-layers/layer';

const PREVIEW = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/31/U/ET/2026/12/S2C_31UET_20261215_0_L2A/preview.jpg';
const ctx = (u: string, extra = '', env: Record<string, unknown> = {}) =>
  ({ request: new Request(`https://x.test/api/v1/sea-layers/sentinel2/preview?u=${encodeURIComponent(u)}${extra}`), env }) as unknown as PagesContext;

describe('GET /api/v1/sea-layers/sentinel2/preview', () => {
  it('is on by default and turns off cleanly via ?flags=-sea_layers or KV kill-switch', async () => {
    const offRes = await onPreviewGet(ctx(PREVIEW, '&flags=-sea_layers'), { fetchFn: async () => new Response('x') });
    expect(offRes.status).toBe(404);
    expect(await offRes.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_layers' });

    const kv = {
      get: async (key: string) =>
        key === 'flags:v1' ? new TextEncoder().encode('{"sea_layers":false}').buffer : null,
    };
    const kvOff = await onPreviewGet(ctx(PREVIEW, '', { CAELUS_FLAGS: kv }), { fetchFn: async () => new Response('x') });
    expect(kvOff.status).toBe(404);
    expect(await kvOff.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_layers' });
  });

  it.each([
    'https://example.com/preview.jpg',
    'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/31/U/ET/2026/12/S2C_31UET_20261215_0_L2A/B04.tif',
    `${PREVIEW}?x=1`,
    'http://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/31/U/ET/2026/12/S2C_31UET_20261215_0_L2A/preview.jpg',
    'https://sentinel-cogs.s3.us-west-2.amazonaws.com/other/preview.jpg',
  ])('refuses anything that is not a Sentinel-2 preview image: %s', async (u) => {
    let called = false;
    const res = await onPreviewGet(ctx(u), {
      fetchFn: async () => {
        called = true;
        return new Response('x');
      },
    });
    expect(res.status).toBe(400);
    expect(called).toBe(false);
  });

  it('streams the preview as a JPEG from the fixed bucket', async () => {
    const asked: string[] = [];
    const res = await onPreviewGet(ctx(PREVIEW), {
      fetchFn: async (u) => {
        asked.push(String(u));
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]));
      },
    });
    expect(asked).toEqual([PREVIEW]);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/jpeg');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('answers 502 when the bucket fails', async () => {
    const res = await onPreviewGet(ctx(PREVIEW), { fetchFn: async () => new Response('', { status: 403 }) });
    expect(res.status).toBe(502);
  });
});
