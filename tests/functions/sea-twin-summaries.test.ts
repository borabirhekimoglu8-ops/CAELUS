import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { SEA_TWIN_CONGESTION_URL, onRequestGet as getCongestion } from '../../functions/api/v1/sea-twin/congestion';
import { SEA_TWIN_WINDOWS_URL, onRequestGet as getWindows } from '../../functions/api/v1/sea-twin/windows';

const ctx = (url: string) => ({ request: new Request(url), env: {} }) as unknown as PagesContext;

describe('GET /api/v1/sea-twin/congestion and /windows', () => {
  it('stay off when sea_twin_beta is switched off', async () => {
    for (const get of [getCongestion, getWindows]) {
      const res = await get(ctx('https://x.test/api/v1/sea-twin/x?flags=sea_twin_beta=0'), async () => {
        throw new Error('must not fetch');
      });
      expect(res.status).toBe(404);
    }
  });

  it('say NOT_MEASURED_YET before the first publish', async () => {
    const res = await getWindows(ctx('https://x.test/api/v1/sea-twin/windows'), async () => new Response('', { status: 404 }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'NOT_MEASURED_YET', source_url: SEA_TWIN_WINDOWS_URL });
  });

  it('pass the published summary through and refuse an unexpected shape', async () => {
    let asked = '';
    const ok = await getCongestion(ctx('https://x.test/api/v1/sea-twin/congestion'), async (u) => {
      asked = String(u);
      return new Response(JSON.stringify({ ports: [], windowH: 24 }));
    });
    expect(asked).toBe(SEA_TWIN_CONGESTION_URL);
    expect(await ok.json()).toMatchObject({ ok: true, windowH: 24, ports: [] });
    const bad = await getWindows(ctx('https://x.test/api/v1/sea-twin/windows'), async () => new Response(JSON.stringify({ nope: 1 })));
    expect(bad.status).toBe(503);
    expect(await bad.json()).toMatchObject({ error: 'SUMMARY_UNREACHABLE' });
  });
});
