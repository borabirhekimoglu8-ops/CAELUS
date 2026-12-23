import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import workerApp from '../../deploy/cloudflare/worker-app';
import {
  PORTWATCH_24_CHOKEPOINTS,
  PORTWATCH_CHOKEPOINTS_PACK_URL,
  PORTWATCH_FETCH_STALE_MS,
  PORTWATCH_OBSERVED_STALE_MS,
  PORTWATCH_SOURCE_LABEL,
  computeChokepointMetrics,
  evaluatePortWatchPackSource,
  parsePortWatchChokepointCsv,
  parseRetryAfterMs,
  type PortWatchChokepointsPack,
} from '../../src/domain/portwatch/portwatch';
import {
  loadChokepointsPackPayload,
  onRequestGet,
} from '../../functions/api/v1/traffic/chokepoints';
import {
  buildPortWatchChokepointsPack,
  runChokepointsCli,
} from '../../scripts/build-world-data';

function makeSamplePack(fetchedUtc: string, observedDate = '2026-12-13'): PortWatchChokepointsPack {
  const baseMs = Date.parse(`${observedDate}T00:00:00.000Z`);
  const chokepoints = PORTWATCH_24_CHOKEPOINTS.map((def, idx) => {
    const rows = Array.from({ length: 40 }, (_, dayIdx) => {
      const date = new Date(baseMs - (39 - dayIdx) * 86_400_000).toISOString().slice(0, 10);
      const isDrop = def.slug === 'suez' && dayIdx >= 33;
      return {
        date,
        portid: def.portid,
        portname: def.name,
        n_total: isDrop ? 20 : 50 + (idx % 5) + (dayIdx % 3),
        capacity: 3_000_000,
      };
    });
    return computeChokepointMetrics(def, rows);
  });
  return {
    schema_version: 1,
    observed_utc: `${observedDate}T00:00:00.000Z`,
    fetched_utc: fetchedUtc,
    data_last_edit_utc: '2026-12-15T17:14:12.472Z',
    estimate_label: PORTWATCH_SOURCE_LABEL,
    source_url: 'https://portwatch.imf.org',
    licence: 'IMF Copyright and Usage (non-commercial with attribution)',
    count: chokepoints.length,
    disrupted_count: chokepoints.filter((c) => c.disruption).length,
    chokepoints,
  };
}

describe('N1 — IMF PortWatch chokepoints daily pack & endpoint', () => {
  it('parses Retry-After from HTTP headers and ArcGIS JSON 429 error details', () => {
    expect(parseRetryAfterMs('45', null)).toBe(45_000);
    const now = Date.UTC(2026, 11, 21, 22, 0, 0);
    expect(parseRetryAfterMs('Mon, 21 Dec 2026 22:00:30 GMT', null, now)).toBe(30_000);
    expect(
      parseRetryAfterMs(null, {
        code: 429,
        message: 'Unable to perform query. Too many requests.',
        details: ['API calls quota exceeded (6592 request units)! Retry after 60 sec.'],
      })
    ).toBe(60_000);
    expect(parseRetryAfterMs(null, null)).toBeNull();
  });

  it('builds all 24 chokepoints sequentially with pauses and honours HTTP + ArcGIS 429 Retry-After', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let queryCalls = 0;
    const sleeps: number[] = [];

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (url.includes('FeatureServer/0?f=json')) {
          return new Response(
            JSON.stringify({ editingInfo: { dataLastEditDate: Date.UTC(2026, 11, 15, 17, 14, 12) } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        queryCalls += 1;
        // Simulate HTTP 429 with Retry-After on first query
        if (queryCalls === 1) {
          return new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '4' } });
        }
        // Simulate ArcGIS HTTP 200 JSON code 429 with Retry after 12 sec on third call
        if (queryCalls === 3) {
          return new Response(
            JSON.stringify({
              error: {
                code: 429,
                message: 'Unable to perform query. Too many requests.',
                details: ['API calls quota exceeded! Retry after 12 sec.'],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const where = new URL(url).searchParams.get('where') ?? '';
        const ids = Array.from(where.matchAll(/'(chokepoint\d+)'/g), (m) => m[1]);
        const features = ids.flatMap((portid) =>
          Array.from({ length: 35 }, (_, dayIdx) => ({
            attributes: {
              date: Date.UTC(2026, 10, 10) + dayIdx * 86_400_000,
              portid,
              n_total: 42,
              capacity: 2_500_000,
            },
          }))
        );
        return new Response(JSON.stringify({ features }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      } finally {
        inFlight -= 1;
      }
    }) as typeof fetch;

    const result = await buildPortWatchChokepointsPack({
      fetchFn: mockFetch,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      nowFn: () => Date.UTC(2026, 11, 21, 22, 30, 0),
      pauseMs: 500,
      batchSize: 6,
      maxRetries: 2,
    });

    expect(maxInFlight).toBe(1);
    expect(result.pack.count).toBe(24);
    expect(result.pack.chokepoints).toHaveLength(24);
    expect(result.pack.chokepoints.every((c) => c.latestDate === '2026-12-14')).toBe(true);
    expect(result.pack.observed_utc).toBe('2026-12-14T00:00:00.000Z');
    expect(result.pack.fetched_utc).toBe('2026-12-21T22:30:00.000Z');
    expect(result.pack.data_last_edit_utc).toBe('2026-12-15T17:14:12.000Z');
    expect(result.retries).toBe(2);
    // Retries honoured Retry-After (4s + 2s buffer = 6s; 12s + 2s buffer = 14s) alongside 500ms inter-batch pauses
    expect(sleeps).toContain(6_000);
    expect(sleeps).toContain(14_000);
    expect(sleeps).toContain(500);
    expect(result.sourceMode).toBe('featureserver');
  });

  it('parses official ArcGIS Hub CSV without timezone drift and falls back when FeatureServer stays 429', async () => {
    const csvLines = [
      'date,year,month,day,portid,portname,n_total,capacity',
      '2024/01/01,2024,1,1,chokepoint1,"Suez Canal",60,4000000',
      '2026/12/13,2026,12,13,chokepoint28,"Kerch Strait",5,100000',
      ...PORTWATCH_24_CHOKEPOINTS.map(
        (cp) => `2026/12/13,2026,12,13,${cp.portid},"${cp.name}",44,3200000`
      ),
    ].join('\n');

    const parsedRows = parsePortWatchChokepointCsv(csvLines, '2025-12-16');
    expect(parsedRows).toHaveLength(24);
    expect(parsedRows[0]).toMatchObject({
      date: '2026-12-13',
      portid: 'chokepoint1',
      portname: 'Suez Canal',
      n_total: 44,
      capacity: 3_200_000,
    });

    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('FeatureServer/0?f=json')) {
        return new Response(JSON.stringify({ editingInfo: { dataLastEditDate: Date.UTC(2026, 11, 15, 17, 14, 12) } }), { status: 200 });
      }
      if (url.includes('Daily_Chokepoints_Data/FeatureServer/0/query')) {
        return new Response(
          JSON.stringify({ error: { code: 429, message: 'Too many requests', details: ['Retry after 60 sec.'] } }),
          { status: 200 }
        );
      }
      if (url.includes('/api/download/v1/items/3da2b9ca97684916b75c4013f95d18ab/csv')) {
        return new Response(
          JSON.stringify({
            status: 'Completed',
            cacheStatus: 'ready',
            resultUrl: 'https://hub.arcgis.com/api/v3/datasets/3da2b9ca97684916b75c4013f95d18ab_0/downloads/data?format=csv',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/downloads/data?format=csv')) {
        return new Response(csvLines, { status: 200, headers: { 'Content-Type': 'text/csv' } });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const result = await buildPortWatchChokepointsPack({
      fetchFn: mockFetch,
      sleepFn: async () => undefined,
      nowFn: () => Date.UTC(2026, 11, 21, 22, 30, 0),
      pauseMs: 0,
      maxRetries: 1,
    });

    expect(result.sourceMode).toBe('arcgis-hub-csv');
    expect(result.pack.count).toBe(24);
    expect(result.pack.observed_utc).toBe('2026-12-13T00:00:00.000Z');
    expect(result.pack.chokepoints.every((c) => c.latestDate === '2026-12-13' && c.avg7d === 44)).toBe(true);
  });

  it('on persistent simulated 429, writes nothing so the old pack stays untouched and ages into stale:true', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-pw-n1-'));
    const outFile = path.join(tmpDir, 'portwatch_chokepoints.json');
    const oldPack = makeSamplePack('2026-12-19T05:19:00.000Z', '2026-12-13');
    fs.writeFileSync(outFile, JSON.stringify(oldPack));

    const rateLimitedFetch = (async () =>
      new Response(
        JSON.stringify({
          error: { code: 429, message: 'Too many requests', details: ['Retry after 60 sec.'] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    try {
      await expect(
        runChokepointsCli(outFile, {
          fetchFn: rateLimitedFetch,
          sleepFn: async () => undefined,
          nowFn: () => Date.UTC(2026, 11, 21, 5, 19, 0),
          pauseMs: 0,
          maxRetries: 1,
        })
      ).rejects.toThrow(/RATE_LIMITED/);

      // Old pack on disk is completely unchanged
      const kept = JSON.parse(fs.readFileSync(outFile, 'utf8')) as PortWatchChokepointsPack;
      expect(kept.fetched_utc).toBe('2026-12-19T05:19:00.000Z');
      expect(kept.observed_utc).toBe('2026-12-13T00:00:00.000Z');

      // Serving that preserved old pack 48 h later marks it stale with its original timestamps
      const served = await loadChokepointsPackPayload(null, {
        fetchFn: async () => new Response(JSON.stringify(kept), { status: 200 }),
        nowFn: () => Date.parse('2026-12-21T05:19:00.000Z'),
      });
      expect(served.ok).toBe(true);
      expect(served.stale).toBe(true);
      expect(served.fetched_at).toBe('2026-12-19T05:19:00.000Z');
      expect(served.observed_at).toBe('2026-12-13T00:00:00.000Z');
      expect(served.source).toMatchObject({
        id: 'portwatch-chokepoints',
        observed_utc: '2026-12-13T00:00:00.000Z',
        fetched_utc: '2026-12-19T05:19:00.000Z',
        stale: true,
        status: 'stale',
        reason: 'PACK_STALE',
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('separates observed_utc from fetched_utc and flags DATA_BEHIND_SCHEDULE after 14 days', () => {
    const now = Date.parse('2026-12-21T22:00:00.000Z');
    // 8-day data lag (within weekly Tuesday schedule) + fetched 2h ago -> fresh ok
    const freshPack = makeSamplePack(new Date(now - 2 * 3_600_000).toISOString(), '2026-12-13');
    const freshSource = evaluatePortWatchPackSource(freshPack, now);
    expect(freshSource).toMatchObject({
      status: 'ok',
      stale: false,
      reason: null,
      observed_utc: '2026-12-13T00:00:00.000Z',
    });

    // Fetched > 36h ago -> PACK_STALE
    const oldFetchPack = makeSamplePack(
      new Date(now - PORTWATCH_FETCH_STALE_MS - 60_000).toISOString(),
      '2026-12-13'
    );
    expect(evaluatePortWatchPackSource(oldFetchPack, now)).toMatchObject({
      status: 'stale',
      stale: true,
      reason: 'PACK_STALE',
    });

    // Fresh fetch, but observed data older than 14 days -> DATA_BEHIND_SCHEDULE
    const oldDataDate = new Date(now - PORTWATCH_OBSERVED_STALE_MS - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const oldDataPack = makeSamplePack(new Date(now - 3_600_000).toISOString(), oldDataDate);
    expect(evaluatePortWatchPackSource(oldDataPack, now)).toMatchObject({
      status: 'stale',
      stale: true,
      reason: 'DATA_BEHIND_SCHEDULE',
    });
  });

  it('serves GET /api/v1/traffic/chokepoints from the pack with ?id= filter and never calls PortWatch', async () => {
    const pack = makeSamplePack('2026-12-21T21:00:00.000Z', '2026-12-13');
    const requestedUrls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      expect(url).not.toContain('arcgis.com');
      expect(url).not.toContain('portwatch.imf.org');
      expect(url).toBe(PORTWATCH_CHOKEPOINTS_PACK_URL);
      return new Response(JSON.stringify(pack), { status: 200 });
    }) as typeof fetch;

    const ctx = {
      request: new Request('https://app.caelusmaritime.dev/api/v1/traffic/chokepoints?id=suez'),
      env: {},
    } as unknown as PagesContext;

    const res = await onRequestGet(ctx, mockFetch, () => Date.parse('2026-12-21T22:00:00.000Z'));
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).toMatchObject({
      ok: true,
      rate_limited: false,
      estimate_label: PORTWATCH_SOURCE_LABEL,
      source_url: 'https://portwatch.imf.org',
      fetched_at: '2026-12-21T21:00:00.000Z',
      observed_at: '2026-12-13T00:00:00.000Z',
      stale: false,
      count: 1,
      chokepoint_count: 1,
      disrupted_count: 1,
      source: {
        id: 'portwatch-chokepoints',
        status: 'ok',
        stale: false,
        observed_utc: '2026-12-13T00:00:00.000Z',
        fetched_utc: '2026-12-21T21:00:00.000Z',
        reason: null,
      },
    });
    expect(requestedUrls).toEqual([PORTWATCH_CHOKEPOINTS_PACK_URL]);
  });

  it('returns status unknown and null metrics when the pack has not been built yet (404)', async () => {
    const payload = await loadChokepointsPackPayload(null, {
      fetchFn: async () => new Response('Not Found', { status: 404 }),
      nowFn: () => Date.parse('2026-12-21T22:00:00.000Z'),
    });
    expect(payload.ok).toBe(false);
    expect(payload.chokepoints).toHaveLength(24);
    expect(payload.chokepoints.every((c) => c.avg7d === null && c.latestDate === null)).toBe(true);
    expect(payload.source).toMatchObject({
      status: 'unknown',
      stale: false,
      observed_utc: null,
      fetched_utc: null,
      reason: 'PACK_NOT_BUILT',
    });
  });

  it('routes /api/v1/traffic/chokepoints through worker-app.ts using KV mirror with zero outbound fetches', async () => {
    const pack = makeSamplePack('2026-12-21T21:30:00.000Z', '2026-12-13');
    const kvBytes = new TextEncoder().encode(JSON.stringify(pack)).buffer;
    const mockKv = {
      get: async (key: string, type?: string) => {
        if (key === 'files:world-data-latest/portwatch_chokepoints.json' && type === 'arrayBuffer') {
          return kvBytes.slice(0);
        }
        return null;
      },
      put: async () => undefined,
      delete: async () => undefined,
      list: async () => ({ keys: [], list_complete: true }),
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      throw new Error('Worker must not hit network when KV mirror holds the pack');
    });
    try {
      const execCtx = { waitUntil: () => undefined, passThroughOnException: () => undefined };
      const res = await workerApp.fetch(
        new Request('https://app.caelusmaritime.dev/api/v1/traffic/chokepoints'),
        { CAELUS_FLAGS: mockKv } as unknown as Parameters<typeof workerApp.fetch>[1],
        execCtx as unknown as Parameters<typeof workerApp.fetch>[2]
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        ok: boolean;
        count: number;
        source: { status: string; observed_utc: string; fetched_utc: string };
      };
      expect(body.ok).toBe(true);
      expect(body.count).toBe(24);
      expect(body.source.observed_utc).toBe('2026-12-13T00:00:00.000Z');
      expect(body.source.fetched_utc).toBe('2026-12-21T21:30:00.000Z');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
