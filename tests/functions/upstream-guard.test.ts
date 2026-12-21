import { describe, expect, it, vi } from 'vitest';

import {
  createD1Counter,
  createIsolateCounter,
  guardedFetchJson,
  minuteKey,
  policyForUrl,
  type CacheLike,
  type CallCounter,
} from '../../functions/api/_upstream_guard';
import { createD1 } from '../helpers/d1Sqlite';

function memoryCache(): CacheLike & { store: Map<string, Response> } {
  const store = new Map<string, Response>();
  return {
    store,
    async match(request) {
      const hit = store.get(request.url);
      return hit ? hit.clone() : undefined;
    },
    async put(request, response) {
      store.set(request.url, response.clone());
    },
  };
}

function clock(startIso: string) {
  let t = Date.parse(startIso);
  return {
    now: () => new Date(t),
    advance: (sec: number) => {
      t += sec * 1000;
    },
  };
}

const URL_A = 'https://services9.arcgis.com/x/FeatureServer/0/query?where=1';

describe('Prompt 18.5: shared upstream cache and per-source budget', () => {
  it('maps hosts to named sources with a stated basis, and unknown hosts to a conservative default', () => {
    expect(policyForUrl('https://overpass-api.de/api/interpreter?data=x')).toMatchObject({ source: 'overpass', maxPerMinute: 4 });
    expect(policyForUrl('https://api.met.no/weatherapi/x')).toMatchObject({ source: 'met-no' });
    const other = policyForUrl('https://example.org/a');
    expect(other.source).toBe('example.org');
    expect(other.maxPerMinute).toBe(30);
    expect(other.basis).toMatch(/conservative/);
  });

  it('serves a fresh copy without calling the source', async () => {
    const cache = memoryCache();
    const c = clock('2026-12-21T06:00:00Z');
    const counter = createIsolateCounter();
    const fetcher = vi.fn(async () => ({ v: 1 }));
    const first = await guardedFetchJson(URL_A, fetcher, { freshSec: 60, deps: { cache, counter, now: c.now } });
    expect(first).toMatchObject({ data: { v: 1 }, state: 'fresh', fetchedAt: '2026-12-21T06:00:00.000Z', source: 'portwatch' });
    c.advance(30);
    const second = await guardedFetchJson(URL_A, fetcher, { freshSec: 60, deps: { cache, counter, now: c.now } });
    expect(second).toMatchObject({ data: { v: 1 }, state: 'fresh', fetchedAt: '2026-12-21T06:00:00.000Z' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('never serves an old copy when stale serving is off', async () => {
    const cache = memoryCache();
    const c = clock('2026-12-21T06:00:00Z');
    const counter = createIsolateCounter();
    let n = 0;
    const fetcher = vi.fn(async () => ({ v: ++n }));
    await guardedFetchJson(URL_A, fetcher, { freshSec: 60, deps: { cache, counter, now: c.now } });
    c.advance(61);
    const again = await guardedFetchJson(URL_A, fetcher, { freshSec: 60, deps: { cache, counter, now: c.now } });
    expect(again).toMatchObject({ data: { v: 2 }, state: 'fresh', fetchedAt: '2026-12-21T06:01:01.000Z' });
  });

  it('serves a labelled stale copy and refreshes it in the background', async () => {
    const cache = memoryCache();
    const c = clock('2026-12-21T06:00:00Z');
    const counter = createIsolateCounter();
    let n = 0;
    const fetcher = vi.fn(async () => ({ v: ++n }));
    const background: Promise<unknown>[] = [];
    const deps = { cache, counter, now: c.now, waitUntil: (p: Promise<unknown>) => void background.push(p) };
    await guardedFetchJson(URL_A, fetcher, { freshSec: 60, staleSec: 600, deps });
    c.advance(120);
    const stale = await guardedFetchJson(URL_A, fetcher, { freshSec: 60, staleSec: 600, deps });
    expect(stale).toMatchObject({ data: { v: 1 }, state: 'stale', fetchedAt: '2026-12-21T06:00:00.000Z' });
    await Promise.all(background);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const refreshed = await guardedFetchJson(URL_A, fetcher, { freshSec: 60, staleSec: 600, deps });
    expect(refreshed).toMatchObject({ data: { v: 2 }, state: 'fresh', fetchedAt: '2026-12-21T06:02:00.000Z' });
  });

  it('stops calling a source once its per-minute budget is spent, across isolates through D1', async () => {
    const db = createD1();
    const isolateA = createD1Counter(db);
    const isolateB = createD1Counter(db);
    const c = clock('2026-12-21T06:00:10Z');
    const fetcher = vi.fn(async () => ({ ok: true }));
    const url = (i: number) => `https://overpass-api.de/api/interpreter?data=${i}`;
    const results = [];
    for (let i = 0; i < 6; i++) {
      const counter: CallCounter = i % 2 === 0 ? isolateA : isolateB;
      results.push(await guardedFetchJson(url(i), fetcher, { freshSec: 60, deps: { cache: null, counter, now: c.now } }));
    }
    expect(results.map((r) => r.state)).toEqual(['fresh', 'fresh', 'fresh', 'fresh', 'rate_limited', 'rate_limited']);
    expect(fetcher).toHaveBeenCalledTimes(4);
    c.advance(60);
    const nextMinute = await guardedFetchJson(url(9), fetcher, { freshSec: 60, deps: { cache: null, counter: isolateA, now: c.now } });
    expect(nextMinute.state).toBe('fresh');
  });

  it('keeps serving the labelled stale copy while the budget is spent', async () => {
    const cache = memoryCache();
    const c = clock('2026-12-21T06:00:00Z');
    const counter = createIsolateCounter();
    const fetcher = vi.fn(async () => ({ v: 1 }));
    const deps = { cache, counter, now: c.now, waitUntil: () => undefined };
    await guardedFetchJson('https://overpass-api.de/q', fetcher, { freshSec: 60, staleSec: 3600, deps });
    for (let i = 0; i < 10; i++) await counter.add('overpass', minuteKey(new Date('2026-12-21T06:05:00Z')));
    c.advance(300);
    const r = await guardedFetchJson('https://overpass-api.de/q', fetcher, { freshSec: 60, staleSec: 3600, deps });
    expect(r).toMatchObject({ state: 'stale', data: { v: 1 }, fetchedAt: '2026-12-21T06:00:00.000Z' });
  });

  it('says unavailable, not stale, when the source fails and there is no usable copy', async () => {
    const r = await guardedFetchJson(URL_A, async () => null, {
      freshSec: 60,
      deps: { cache: memoryCache(), counter: createIsolateCounter(), now: () => new Date('2026-12-21T06:00:00Z') },
    });
    expect(r).toEqual({ data: null, fetchedAt: null, state: 'unavailable', source: 'portwatch' });
  });

  it('drops D1 counter rows older than a day', async () => {
    const db = createD1();
    const counter = createD1Counter(db);
    await counter.add('gleif', '2026-12-19T06:00');
    await counter.add('gleif', '2026-12-21T06:00');
    const rows = db.raw.prepare('SELECT minute FROM upstream_calls WHERE source = ? ORDER BY minute').all('gleif') as Array<{ minute: string }>;
    expect(rows.map((r) => r.minute)).toEqual(['2026-12-21T06:00']);
  });
});
