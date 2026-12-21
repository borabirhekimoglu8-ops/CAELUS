import { describe, expect, it } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import { SEA_TWIN_ACCURACY_URL, onRequestGet } from '../../functions/api/v1/sea-twin/accuracy';

const ctx = (url: string) => ({ request: new Request(url), env: {} }) as unknown as PagesContext;

describe('GET /api/v1/sea-twin/accuracy', () => {
  it('stays off when sea_twin_beta is switched off', async () => {
    const res = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/accuracy?flags=sea_twin_beta=0'), async () => {
      throw new Error('must not fetch');
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'FEATURE_OFF', flag: 'sea_twin_beta' });
  });

  it('is on by default since 21 Dec 2026', async () => {
    const res = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/accuracy'), async () => new Response('', { status: 404 }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'NOT_MEASURED_YET' });
  });

  it('says NOT_MEASURED_YET before the first hourly run has published', async () => {
    const res = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/accuracy?flags=sea_twin_beta'), async () => new Response('', { status: 404 }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'NOT_MEASURED_YET', source_url: SEA_TWIN_ACCURACY_URL });
  });

  it('passes the published summary through with its source', async () => {
    const body = { runs: 3, measuredHorizons: { gibraltar: [1] }, buckets: [] };
    let asked = '';
    const res = await onRequestGet(ctx('https://x.test/api/v1/sea-twin/accuracy?flags=sea_twin_beta'), async (u) => {
      asked = String(u);
      return new Response(JSON.stringify(body));
    });
    expect(asked).toBe(SEA_TWIN_ACCURACY_URL);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, runs: 3, measuredHorizons: { gibraltar: [1] } });
  });
});
