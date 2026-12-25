import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../../deploy/cloudflare/worker-app';

/**
 * The E2E preview server (scripts/serve-cloudflare-pages.mjs) keeps its own route table, so a screen
 * can pass every browser test while the deployed Worker answers 404 for the same path. This test
 * holds the Worker to that table.
 */
const previewServer = fs.readFileSync(path.resolve(__dirname, '../../scripts/serve-cloudflare-pages.mjs'), 'utf8');
const previewPaths = Array.from(new Set(Array.from(previewServer.matchAll(/\['(\/api\/[^']+)',\s*'functions\//g), (m) => m[1])));

// A method no endpoint accepts: a routed path refuses it before any source is called.
async function answer(pathname: string): Promise<{ status: number; error?: string }> {
  const env = { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };
  const ctx = { waitUntil: () => undefined };
  const res = await worker.fetch(
    new Request(`https://app.caelusmaritime.dev${pathname}`, { method: 'DELETE' }),
    env as unknown as Parameters<typeof worker.fetch>[1],
    ctx as unknown as Parameters<typeof worker.fetch>[2]
  );
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return { status: res.status, error: body.error };
}

describe('deployed Worker routes', () => {
  it('reads the preview server route table', () => {
    expect(previewPaths.length).toBeGreaterThan(10);
    expect(previewPaths).toContain('/api/v1/core/morning-brief');
    expect(previewPaths).toContain('/api/v1/world/gnss-safety');
  });

  it.each([
    ...previewPaths,
    '/api/v1/sea-layers/sentinel1-ghost-lights',
    '/api/v1/sea-layers/night-lights/3/2/4',
    '/api/v1/sea-layers/ground/3/2/4',
    '/api/tiles/earth',
    '/api/v1/fleet/imo/9778791/onboard',
    '/api/v1/fleet/imo/9778791/identity',
    '/api/v1/notary/keys',
    '/api/v1/wait-killer/companies/cmp_probe/ledger',
    '/api/v1/negotiation/rooms',
    '/api/v1/negotiation/invites/claim',
    '/api/v1/negotiation/rooms/nrm_testroom1',
    '/api/v1/desktop/station/register',
  ])(
    'the Worker knows %s',
    async (pathname) => {
      expect((await answer(pathname)).error).not.toBe('API_ROUTE_NOT_FOUND');
    }
  );

  it('still answers 404 for a path nobody serves', async () => {
    expect(await answer('/api/v1/no-such-endpoint')).toEqual({ status: 404, error: 'API_ROUTE_NOT_FOUND' });
  });
});
