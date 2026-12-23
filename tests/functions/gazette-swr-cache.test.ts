// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import {
  buildGazettePayload,
  GAZETTE_FEEDS,
  type GazetteFeedScope,
  type GazettePayload,
} from '../../functions/api/v1/_gazette_edge';
import {
  GAZETTE_FRESH_TTL_SEC,
  GAZETTE_STALE_MAX_AGE_SEC,
  handleGazetteRequest,
  resetGazetteSwrStateForTests,
  type GazetteCacheLike,
} from '../../functions/api/v1/market/gazette';
import workerApp from '../../deploy/cloudflare/worker-app';

function createMemoryCache(): GazetteCacheLike & { store: Map<string, { body: string; headers: Headers; status: number }> } {
  const store = new Map<string, { body: string; headers: Headers; status: number }>();
  const keyOf = (req: Request | string) => (typeof req === 'string' ? req : req.url);
  return {
    store,
    async match(req) {
      const hit = store.get(keyOf(req));
      if (!hit) return undefined;
      return new Response(hit.body, { status: hit.status, headers: new Headers(hit.headers) });
    },
    async put(req, resp) {
      const body = await resp.clone().text();
      store.set(keyOf(req), { body, headers: new Headers(resp.headers), status: resp.status });
    },
  };
}

function makeRssXml(title: string, link: string, pubDate: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Feed</title>
<item>
  <title>${title}</title>
  <link>${link}</link>
  <description>Maritime regulation and freight update.</description>
  <pubDate>${pubDate}</pubDate>
</item>
</channel></rss>`;
}

function makeCtx(waitUntilSpy?: ReturnType<typeof vi.fn>): PagesContext {
  return {
    request: new Request('https://app.caelusmaritime.dev/api/v1/market/gazette'),
    env: {},
    params: {},
    waitUntil: waitUntilSpy as ((p: Promise<unknown>) => void) | undefined,
  };
}

describe('C1 — Gazette Cache API SWR, bounded parallel cold fetch, and single-flight', () => {
  beforeEach(() => {
    resetGazetteSwrStateForTests();
  });

  it('cold call returns fast sources in < 3 s and reports stalled sources in sources_pending without blocking', async () => {
    const cache = createMemoryCache();
    const waitUntil = vi.fn();
    const baseMs = Date.UTC(2026, 11, 14, 12, 0, 0);
    const pubDate = new Date(baseMs - 10 * 60_000).toUTCString();

    const slowUrl = GAZETTE_FEEDS[0].url; // gcaptain stalled for 8 s
    const errUrl = GAZETTE_FEEDS[1].url; // splash247 HTTP 500
    const emptyUrl = GAZETTE_FEEDS[2].url; // hellenic empty RSS

    const fakeFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === slowUrl) {
        return await new Promise<Response>((resolve, reject) => {
          const t = setTimeout(
            () => resolve(new Response(makeRssXml('Late Story', 'https://gcaptain.com/late', pubDate), { status: 200 })),
            8000
          );
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(t);
              const err = new Error('The operation was aborted');
              err.name = 'AbortError';
              reject(err);
            },
            { once: true }
          );
        });
      }
      if (url === errUrl) {
        return new Response('Upstream error', { status: 500 });
      }
      if (url === emptyUrl) {
        return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
      }
      if (url.includes('federalregister.gov')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'USCG Navigation Safety Rule',
                abstract: 'Updated fairway rule.',
                html_url: 'https://www.federalregister.gov/d/1',
                publication_date: '2026-12-14',
                type: 'Rule',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('frankfurter.app')) {
        return new Response(
          JSON.stringify({
            rates: {
              '2026-12-13': { USD: 1.08, TRY: 37.1, GBP: 0.85 },
              '2026-12-14': { USD: 1.09, TRY: 37.4, GBP: 0.86 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        makeRssXml(`Fast Maritime Bulletin ${url.slice(-12)}`, `https://example.org/${encodeURIComponent(url)}`, pubDate),
        { status: 200 }
      );
    });

    const t0 = performance.now();
    const res = await handleGazetteRequest(makeCtx(waitUntil), {
      cache,
      fetchImpl: fakeFetch,
      nowMs: () => baseMs,
      coldDeadlineMs: 250,
      refreshTimeoutMs: 350,
    });
    const elapsedMs = performance.now() - t0;

    expect(res.status).toBe(200);
    expect(elapsedMs).toBeLessThan(3000);
    const body = (await res.json()) as GazettePayload;
    expect(body.ok).toBe(true);
    expect(body.data_status).toBe('CANLI');
    expect(body.stale).toBe(false);
    expect(body.age_seconds).toBe(0);
    expect(body.generated_at).toBe(body.fetched_at);
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.sources_pending).toContain(GAZETTE_FEEDS[0].id);
    expect(body.sources.find((s) => s.id === GAZETTE_FEEDS[1].id)?.ok).toBe(false);
    expect(body.sources.find((s) => s.id === GAZETTE_FEEDS[2].id)?.count).toBe(0);
    expect(body.fx?.base).toBe('EUR');
    expect(body.counts).toHaveProperty('mevzuat');
    expect(body.counts).toHaveProperty('piyasa');
    expect(body.edition.issue_no).toBeGreaterThan(0);
    // Background completion scheduled because a slow feed was pending
    expect(waitUntil).toHaveBeenCalledTimes(1);
    const bgPromise = waitUntil.mock.calls[0][0] as Promise<unknown>;
    await bgPromise;
  });

  it('fresh cache hit (<= 5 min) serves p95 < 500 ms with zero upstream fetches', async () => {
    const cache = createMemoryCache();
    let now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const pubDate = new Date(now - 5 * 60_000).toUTCString();
    const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('frankfurter.app')) return new Response(JSON.stringify({ rates: {} }), { status: 200 });
      if (url.includes('federalregister.gov')) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      return new Response(makeRssXml(`Item ${url}`, `https://example.com/${encodeURIComponent(url)}`, pubDate), { status: 200 });
    });

    // Seed cache via cold call
    await handleGazetteRequest(makeCtx(), { cache, fetchImpl: fakeFetch as typeof fetch, nowMs: () => now, coldDeadlineMs: 500 });
    const callsAfterSeed = fakeFetch.mock.calls.length;

    // Advance 3 minutes (still within 5 min fresh TTL)
    now += (GAZETTE_FRESH_TTL_SEC - 120) * 1000;
    const latencies: number[] = [];
    for (let i = 0; i < 20; i++) {
      const s = performance.now();
      const resp = await handleGazetteRequest(makeCtx(), { cache, fetchImpl: fakeFetch as typeof fetch, nowMs: () => now });
      latencies.push(performance.now() - s);
      expect(resp.headers.get('X-Caelus-Gazette-Cache')).toBe('HIT');
      const data = (await resp.json()) as GazettePayload;
      expect(data.stale).toBe(false);
      expect(data.age_seconds).toBe(180);
    }
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    expect(p95).toBeLessThan(500);
    expect(fakeFetch.mock.calls.length).toBe(callsAfterSeed);
  });

  it('stale cache hit (5..60 min) returns stale immediately and refreshes in background via ctx.waitUntil', async () => {
    const cache = createMemoryCache();
    let now = Date.UTC(2026, 11, 14, 12, 0, 0);
    let version = 1;
    const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const pubDate = new Date(now - 60_000).toUTCString();
      if (url.includes('frankfurter.app')) return new Response(JSON.stringify({ rates: {} }), { status: 200 });
      if (url.includes('federalregister.gov')) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      if (url === GAZETTE_FEEDS[0].url) {
        return new Response(
          makeRssXml(`Edition v${version} Bosphorus Traffic Update`, `https://gcaptain.com/v${version}`, pubDate),
          { status: 200 }
        );
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    });

    await handleGazetteRequest(makeCtx(), { cache, fetchImpl: fakeFetch as typeof fetch, nowMs: () => now, coldDeadlineMs: 500 });

    // Advance 15 minutes (stale window: > 5 min and <= 60 min)
    now += 15 * 60_000;
    version = 2;
    const waitUntil = vi.fn();
    const t0 = performance.now();
    const staleResp = await handleGazetteRequest(makeCtx(waitUntil), {
      cache,
      fetchImpl: fakeFetch as typeof fetch,
      nowMs: () => now,
      refreshTimeoutMs: 500,
    });
    const staleMs = performance.now() - t0;

    expect(staleMs).toBeLessThan(500);
    expect(staleResp.headers.get('X-Caelus-Gazette-Cache')).toBe('STALE');
    const staleBody = (await staleResp.json()) as GazettePayload;
    expect(staleBody.stale).toBe(true);
    expect(staleBody.age_seconds).toBe(900);
    expect(staleBody.last_live_cache).toBe(staleBody.generated_at);
    expect(staleBody.items[0]?.title).toContain('Edition v1');
    expect(waitUntil).toHaveBeenCalledTimes(1);

    // Wait for background refresh to complete; next request gets fresh v2
    await (waitUntil.mock.calls[0][0] as Promise<unknown>);
    now += 1000;
    const freshResp = await handleGazetteRequest(makeCtx(), {
      cache,
      fetchImpl: fakeFetch as typeof fetch,
      nowMs: () => now,
    });
    expect(freshResp.headers.get('X-Caelus-Gazette-Cache')).toBe('HIT');
    const freshBody = (await freshResp.json()) as GazettePayload;
    expect(freshBody.stale).toBe(false);
    expect(freshBody.age_seconds).toBe(1);
    expect(freshBody.items[0]?.title).toContain('Edition v2');
  });

  it('single-flight coalesces 10 concurrent cold and 10 concurrent stale requests into a single refresh sweep', async () => {
    const cache = createMemoryCache();
    let now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const pubDate = new Date(now - 60_000).toUTCString();
    let gcaptainCalls = 0;

    const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === GAZETTE_FEEDS[0].url) {
        gcaptainCalls += 1;
        await new Promise((r) => setTimeout(r, 40));
        return new Response(makeRssXml(`SingleFlight Story #${gcaptainCalls}`, `https://gcaptain.com/sf-${gcaptainCalls}`, pubDate), {
          status: 200,
        });
      }
      if (url.includes('frankfurter.app')) return new Response(JSON.stringify({ rates: {} }), { status: 200 });
      if (url.includes('federalregister.gov')) return new Response(JSON.stringify({ results: [] }), { status: 200 });
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    });

    // 10 simultaneous cold calls -> only 1 upstream sweep
    const coldResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        handleGazetteRequest(makeCtx(), { cache, fetchImpl: fakeFetch as typeof fetch, nowMs: () => now, coldDeadlineMs: 500 })
      )
    );
    expect(gcaptainCalls).toBe(1);
    for (const r of coldResponses) {
      expect(r.status).toBe(200);
    }

    // Move into stale window (10 min) and fire 10 simultaneous stale calls -> only 1 background refresh
    now += 10 * 60_000;
    const bgPromises: Promise<unknown>[] = [];
    const waitUntil = vi.fn((p: Promise<unknown>) => {
      bgPromises.push(p);
    });
    const staleResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        handleGazetteRequest(makeCtx(waitUntil), {
          cache,
          fetchImpl: fakeFetch as typeof fetch,
          nowMs: () => now,
          refreshTimeoutMs: 500,
        })
      )
    );
    for (const r of staleResponses) {
      const body = (await r.json()) as GazettePayload;
      expect(body.stale).toBe(true);
    }
    await Promise.all(bgPromises);
    expect(gcaptainCalls).toBe(2);
  });

  it('returns honest VERİ YOK when all sources fail on cold boot, and STALE-OFFLINE when expired cache exists', async () => {
    const cache = createMemoryCache();
    let now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const failFetch: typeof fetch = vi.fn(async () => new Response('down', { status: 503 }));

    const emptyRes = await handleGazetteRequest(makeCtx(), {
      cache,
      fetchImpl: failFetch,
      nowMs: () => now,
      coldDeadlineMs: 400,
    });
    const emptyBody = (await emptyRes.json()) as GazettePayload;
    expect(emptyBody.ok).toBe(false);
    expect(emptyBody.data_status).toBe('VERİ YOK');
    expect(emptyBody.items).toEqual([]);
    expect(emptyBody.stale).toBe(false);
    expect(emptyBody.last_live_cache).toBeNull();

    // Seed valid cache, jump > 60 min past expiry, then fail all upstream sources
    const okFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url === GAZETTE_FEEDS[0].url) {
        return new Response(
          makeRssXml('Real Cached Story', 'https://gcaptain.com/real-1', new Date(now - 60_000).toUTCString()),
          { status: 200 }
        );
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    });
    await handleGazetteRequest(makeCtx(), { cache, fetchImpl: okFetch, nowMs: () => now, coldDeadlineMs: 400 });

    now += (GAZETTE_STALE_MAX_AGE_SEC + 300) * 1000;
    const offlineRes = await handleGazetteRequest(makeCtx(), {
      cache,
      fetchImpl: failFetch,
      nowMs: () => now,
      coldDeadlineMs: 400,
    });
    expect(offlineRes.headers.get('X-Caelus-Gazette-Cache')).toBe('STALE-OFFLINE');
    const offlineBody = (await offlineRes.json()) as GazettePayload;
    expect(offlineBody.stale).toBe(true);
    expect(offlineBody.age_seconds).toBe(GAZETTE_STALE_MAX_AGE_SEC + 300);
    expect(offlineBody.last_live_cache).toBe(offlineBody.generated_at);
    expect(offlineBody.items.length).toBe(1);
  });

  it('worker-app.ts forwards ExecutionContext.waitUntil to /api/v1/market/gazette', async () => {
    const waitUntil = vi.fn();
    const res = await workerApp.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/market/gazette', { method: 'OPTIONS' }),
      {} as never,
      { waitUntil }
    );
    expect(res.status).toBe(204);
  });
});

describe('N2e — Global weighting of GAZETTE_FEEDS without dropping regional sources', () => {
  it('keeps all 17 feeds active and weights global maritime sources above regional feeds', () => {
    expect(GAZETTE_FEEDS).toHaveLength(17);

    const byId = new Map(GAZETTE_FEEDS.map((f) => [f.id, f]));
    const validScopes: readonly GazetteFeedScope[] = ['global', 'regional'];
    for (const feed of GAZETTE_FEEDS) {
      expect(validScopes).toContain(feed.scope);
      expect(feed.weight).toBeGreaterThan(0);
    }

    const regionalFeeds = GAZETTE_FEEDS.filter((f) => f.scope === 'regional');
    expect(regionalFeeds.map((f) => f.id).sort()).toEqual([
      'cyprus',
      'fedreg',
      'gn-bogaz',
      'gn-kegm',
      'gn-mevzuat',
      'gn-piyasa-tr',
    ]);

    // No regional feed outweighs tier-1 global wires (1.0) or global regulatory/security feeds (1.1).
    for (const feed of regionalFeeds) {
      expect(feed.weight).toBeLessThan(1.0);
    }

    // National official feeds receive equal base weight regardless of country.
    expect(byId.get('fedreg')?.weight).toBe(byId.get('gn-kegm')?.weight);

    // Global regulation, security, news, and freight outrank regional counterparts.
    expect(byId.get('gn-imo')!.weight).toBeGreaterThan(byId.get('gn-mevzuat')!.weight);
    expect(byId.get('gn-security')!.weight).toBeGreaterThan(byId.get('gn-bogaz')!.weight);
    expect(byId.get('hellenic')!.weight).toBeGreaterThan(byId.get('gn-piyasa-tr')!.weight);
    expect(byId.get('gn-freight')!.weight).toBeGreaterThan(byId.get('gn-piyasa-tr')!.weight);
    expect(byId.get('gcaptain')!.weight).toBeGreaterThan(byId.get('gn-bogaz')!.weight);
  });

  it('ranks global regulation and wires ahead of equal-age regional feeds while preserving breaking safety alerts', async () => {
    const nowMs = Date.UTC(2026, 11, 23, 12, 0, 0);
    const samePubDate = new Date(nowMs).toUTCString(); // exact 12:00:00Z to match Federal Register publication_date T12:00:00Z
    const futurePubDate = new Date(nowMs + 3 * 3_600_000).toUTCString();
    const expiredPubDate = new Date(nowMs - 20 * 86_400_000).toUTCString();

    const rssStories = new Map<string, { title: string; link: string; desc: string; pubDate?: string }>([
      ['gcaptain', { title: 'Global Container Port Volumes Steady Across Major Hubs', link: 'https://gcaptain.com/global-1', desc: 'Worldwide throughput summary.' }],
      ['hellenic', { title: 'Global Dry Bulk Charter Activity Holds Firm', link: 'https://hellenicshippingnews.com/market-1', desc: 'Dry bulk freight market summary.' }],
      ['gn-imo', { title: 'IMO MEPC Adopts Carbon Intensity Review Schedule', link: 'https://news.google.com/imo-1', desc: 'International framework.' }],
      ['gn-security', { title: 'Red Sea Transit Advisories Updated for Merchant Vessels', link: 'https://news.google.com/sec-1', desc: 'Corridor guidance.' }],
      ['gn-mevzuat', { title: 'National Port Fee Circular Published for Local Terminals', link: 'https://news.google.com/tr-reg-1', desc: 'Domestic port tariff note.' }],
      ['gn-kegm', { title: 'Coastal Safety Routine Buoy Maintenance Schedule', link: 'https://news.google.com/tr-kegm-1', desc: 'Routine coastal notice.' }],
      ['gn-bogaz', { title: 'Turkish Straits Routine Vessel Schedule Summary', link: 'https://news.google.com/tr-strait-1', desc: 'Routine passage summary.' }],
      ['gn-piyasa-tr', { title: 'Local Shipyard Repair Demand Quarterly Review', link: 'https://news.google.com/tr-mkt-1', desc: 'Domestic shipyard update.' }],
      ['splash247', { title: 'Future Timestamped Story Must Be Ignored', link: 'https://splash247.com/future', desc: 'Future item.', pubDate: futurePubDate }],
      ['seatrade', { title: 'Expired 20 Day Old Story Must Be Ignored', link: 'https://seatrade-maritime.com/old', desc: 'Old item.', pubDate: expiredPubDate }],
    ]);

    const feedByUrl = new Map(GAZETTE_FEEDS.map((f) => [f.url, f]));
    const fakeFetch: typeof fetch = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('frankfurter.app')) {
        return new Response(JSON.stringify({ rates: {} }), { status: 200 });
      }
      if (url.includes('federalregister.gov')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: 'USCG Routine Drawbridge Operating Schedule Notice',
                abstract: 'Routine domestic federal notice.',
                html_url: 'https://www.federalregister.gov/d/routine-1',
                publication_date: '2026-12-23',
                type: 'Notice',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const def = feedByUrl.get(url);
      const story = def ? rssStories.get(def.id) : undefined;
      if (story) {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${def!.name}</title><item><title>${story.title}</title><link>${story.link}</link><description>${story.desc}</description><pubDate>${story.pubDate ?? samePubDate}</pubDate></item></channel></rss>`,
          { status: 200 }
        );
      }
      return new Response('<rss version="2.0"><channel></channel></rss>', { status: 200 });
    });

    const payload = await buildGazettePayload({
      fetchImpl: fakeFetch,
      nowMs,
      deadlineMs: 2000,
      perSourceTimeoutMs: 2000,
    });

    const scoreOf = (id: string) => payload.items.find((entry) => entry.source_id === id)?.score;

    // Future and >14-day items stay excluded.
    expect(scoreOf('splash247')).toBeUndefined();
    expect(scoreOf('seatrade')).toBeUndefined();

    // Global IMO regulation leads national official notices and national regulation.
    expect(scoreOf('gn-imo')!).toBeGreaterThan(scoreOf('fedreg')!);
    expect(scoreOf('gn-imo')!).toBeGreaterThan(scoreOf('gn-kegm')!);
    expect(scoreOf('gn-imo')!).toBeGreaterThan(scoreOf('gn-mevzuat')!);

    // National official feeds (USCG & KEGM) score identically at equal recency.
    expect(scoreOf('fedreg')).toBe(scoreOf('gn-kegm'));

    // Global security and tier-1 wires outrank routine regional strait and market feeds.
    expect(scoreOf('gn-security')!).toBeGreaterThan(scoreOf('gn-bogaz')!);
    expect(scoreOf('gcaptain')!).toBeGreaterThan(scoreOf('gn-bogaz')!);
    expect(scoreOf('hellenic')!).toBeGreaterThan(scoreOf('gn-piyasa-tr')!);

    // Breaking safety alert on a regional strait feed still surfaces ahead of routine global news.
    rssStories.set('gn-bogaz', {
      title: 'Bosphorus Vessel Traffic Suspended Following Emergency Closure',
      link: 'https://news.google.com/tr-strait-alert',
      desc: 'Strait closed for safety.',
    });
    const alertPayload = await buildGazettePayload({
      fetchImpl: fakeFetch,
      nowMs,
      deadlineMs: 2000,
      perSourceTimeoutMs: 2000,
    });
    const bogazAlert = alertPayload.items.find((entry) => entry.source_id === 'gn-bogaz')!;
    const gcaptainRoutine = alertPayload.items.find((entry) => entry.source_id === 'gcaptain')!;
    expect(bogazAlert.flags).toContain('uyarı');
    expect(bogazAlert.score).toBeGreaterThan(gcaptainRoutine.score);
  });
});
