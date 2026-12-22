import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PagesContext } from '../../functions/api/_shared';
import workerApp from '../../deploy/cloudflare/worker-app';
import {
  NAVWARNINGS_PACK_STALE_MS,
  classifyNavWarningHttpFailure,
  parseNavWarningIssueUtc,
  parseNgaBroadcastWarningsJson,
  type NavWarningsPack,
} from '../../src/domain/navwarnings/parser';
import {
  NAVWARNING_SOURCES,
  loadNavWarningsPayload,
  onRequestGet,
  probeNavWarningSource,
} from '../../functions/api/v1/navwarnings';
import { runNavWarningsPackCli } from '../../scripts/build-navwarnings-pack';

describe('N2 — Navigational warnings diagnostics, partial status, and 3h pack', () => {
  it('parses NGA DTG issueDate timestamps into ISO UTC without dropping issue time', () => {
    expect(parseNavWarningIssueUtc('141000Z DEC 2026')).toBe('2026-12-14T10:00:00.000Z');
    expect(parseNavWarningIssueUtc('051830Z JAN 26')).toBe('2026-01-05T18:30:00.000Z');
    expect(parseNavWarningIssueUtc('2026-12-21T20:00:00Z')).toBe('2026-12-21T20:00:00.000Z');
    expect(parseNavWarningIssueUtc('not-a-date')).toBeNull();

    const items = parseNgaBroadcastWarningsJson({
      'broadcast-warn': [
        {
          navArea: 'A',
          msgYear: '2026',
          msgNumber: '2001',
          issueDate: '141000Z DEC 2026',
          text: 'NORTH ATLANTIC. UNPARSEABLE GENERAL NOTICE ONLY.',
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0].issuedUtc).toBe('2026-12-14T10:00:00.000Z');
    expect(items[0].geometry).toBeNull();
  });

  it('classifies WAF challenges, maintenance pages, timeouts, parse errors, and bad shapes distinctly', async () => {
    expect(
      classifyNavWarningHttpFailure(
        403,
        '<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>',
        'text/html; charset=UTF-8'
      )
    ).toEqual({ errorClass: 'WAF_CHALLENGE', reason: 'BLOCKED_WAF_CHALLENGE' });

    expect(
      classifyNavWarningHttpFailure(
        503,
        '<!DOCTYPE html><html><body>MSI IS CURRENTLY UNDER MAINTENANCE</body></html>',
        'text/html'
      )
    ).toEqual({ errorClass: 'MAINTENANCE', reason: 'UPSTREAM_MAINTENANCE' });

    const abortProbe = await probeNavWarningSource(
      NAVWARNING_SOURCES[0],
      async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      },
      100,
      () => Date.UTC(2026, 11, 22, 1, 0, 0)
    );
    expect(abortProbe.status).toMatchObject({
      ok: false,
      status: 'unknown',
      count: null,
      error_class: 'TIMEOUT',
      reason: 'TIMEOUT',
    });

    const parseErrProbe = await probeNavWarningSource(
      NAVWARNING_SOURCES[0],
      async () => new Response('<html>not json</html>', { status: 200 }),
      100
    );
    expect(parseErrProbe.status).toMatchObject({
      ok: false,
      status: 'unknown',
      count: null,
      http_status: 200,
      error_class: 'PARSE_ERROR',
      reason: 'INVALID_JSON',
    });

    const badShapeProbe = await probeNavWarningSource(
      NAVWARNING_SOURCES[0],
      async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      100
    );
    expect(badShapeProbe.status).toMatchObject({
      ok: false,
      status: 'unknown',
      count: null,
      http_status: 200,
      error_class: 'INVALID_SHAPE',
      reason: 'UNEXPECTED_SHAPE',
    });
  });

  it('marks one working source as partial (not complete) and preserves geometry:null warnings', async () => {
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('world-data-latest/navwarnings.json')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('msi.nga.mil')) {
        return new Response(
          JSON.stringify({
            'broadcast-warn': [
              {
                navArea: 'HYDROLANT',
                msgYear: '2026',
                msgNumber: '2201',
                issueDate: '211800Z DEC 2026',
                text: 'STRAIT OF GIBRALTAR. SUBSEA CABLE WORK IN 35-58.0N 005-35.0W.',
              },
              {
                navArea: 'HYDROLANT',
                msgYear: '2026',
                msgNumber: '2202',
                issueDate: '211700Z DEC 2026',
                text: 'NORTH ATLANTIC. WIDESPREAD GPS INTERFERENCE — NO COORDINATES GIVEN.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('sealagom.com')) {
        return new Response(
          '<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>',
          { status: 403, headers: { 'Content-Type': 'text/html; charset=UTF-8' } }
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;

    const payload = await loadNavWarningsPayload({
      fetchFn: mockFetch,
      nowFn: () => Date.UTC(2026, 11, 22, 1, 15, 0),
    });

    expect(payload.ok).toBe(true);
    expect(payload.completeness).toBe('partial');
    expect(payload.partial).toBe(true);
    expect(payload.count).toBe(2);
    expect(payload.with_geometry_count).toBe(1);
    expect(payload.without_geometry_count).toBe(1);
    expect(payload.warnings).toHaveLength(2);
    const unmapped = payload.warnings?.find((w) => w.number.includes('2202/2026'));
    expect(unmapped?.geometry).toBeNull();
    expect(unmapped?.issuedUtc).toBe('2026-12-21T17:00:00.000Z');
    expect(payload.source).toMatchObject({
      id: 'navwarnings',
      status: 'ok',
      stale: false,
      reason: 'PARTIAL_SOURCES',
      observed_utc: '2026-12-21T18:00:00.000Z',
    });
    expect(payload.sources[0]).toMatchObject({ id: 'nga-msi', ok: true, count: 2, status: 'ok', http_status: 200 });
    expect(payload.sources[1]).toMatchObject({
      id: 'sealagom-wwnws',
      ok: false,
      count: null,
      status: 'unknown',
      http_status: 403,
      error_class: 'WAF_CHALLENGE',
      reason: 'BLOCKED_WAF_CHALLENGE',
    });
  });

  it('returns warnings:null (not an empty list) when all sources fail, and [] only when a working source returns zero', async () => {
    const allFailedFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('world-data-latest/navwarnings.json')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('msi.nga.mil')) {
        return new Response('<html><body>MSI IS CURRENTLY UNDER MAINTENANCE</body></html>', {
          status: 503,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response('<html><title>Just a moment...</title></html>', {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as typeof fetch;

    const failed = await loadNavWarningsPayload({
      fetchFn: allFailedFetch,
      nowFn: () => Date.UTC(2026, 11, 22, 1, 15, 0),
    });
    expect(failed.ok).toBe(false);
    expect(failed.completeness).toBe('unknown');
    expect(failed.warnings).toBeNull();
    expect(failed.count).toBeNull();
    expect(failed.source).toMatchObject({
      status: 'unknown',
      observed_utc: null,
      fetched_utc: null,
      stale: false,
    });
    expect(failed.sources[0]).toMatchObject({
      id: 'nga-msi',
      http_status: 503,
      error_class: 'MAINTENANCE',
      reason: 'UPSTREAM_MAINTENANCE',
      count: null,
    });
    expect(failed.sources[1]).toMatchObject({
      id: 'sealagom-wwnws',
      http_status: 403,
      error_class: 'WAF_CHALLENGE',
      reason: 'BLOCKED_WAF_CHALLENGE',
      count: null,
    });

    const genuineEmptyFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('world-data-latest/navwarnings.json')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('msi.nga.mil')) {
        return new Response(JSON.stringify({ 'broadcast-warn': [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    const empty = await loadNavWarningsPayload({
      fetchFn: genuineEmptyFetch,
      nowFn: () => Date.UTC(2026, 11, 22, 1, 15, 0),
    });
    expect(empty.ok).toBe(true);
    expect(empty.completeness).toBe('complete');
    expect(empty.warnings).toEqual([]);
    expect(empty.count).toBe(0);
    expect(empty.sources[0].count).toBe(0);
    expect(empty.sources[1].count).toBe(0);
  });

  it('builder writes nothing when all sources fail and serves stale pack cleanly through worker-app.ts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-navwarn-n2-'));
    const outFile = path.join(tmpDir, 'navwarnings.json');
    const oldFetched = '2026-12-21T16:00:00.000Z';
    const oldPack: NavWarningsPack = {
      schema_version: 1,
      fetched_utc: oldFetched,
      observed_utc: '2026-12-21T15:30:00.000Z',
      completeness: 'partial',
      sources: [
        {
          id: 'nga-msi',
          label: 'NGA Maritime Safety Information (MSI)',
          url: NAVWARNING_SOURCES[0].url,
          licence: NAVWARNING_SOURCES[0].licence,
          count: 1,
          ok: true,
          status: 'ok',
          stale: false,
          observed_utc: '2026-12-21T15:30:00.000Z',
          fetched_utc: oldFetched,
          http_status: 200,
          duration_ms: 820,
          error_class: null,
          reason: null,
        },
        {
          id: 'sealagom-wwnws',
          label: 'SeaLagom WWNWS JSON Feed',
          url: NAVWARNING_SOURCES[1].url,
          licence: NAVWARNING_SOURCES[1].licence,
          count: null,
          ok: false,
          status: 'unknown',
          stale: false,
          observed_utc: null,
          fetched_utc: null,
          http_status: 403,
          duration_ms: 210,
          error_class: 'WAF_CHALLENGE',
          reason: 'BLOCKED_WAF_CHALLENGE',
        },
      ],
      warnings: [
        {
          id: 'nga-A-2026-2100',
          issuer: 'NGA Maritime Safety Information (US)',
          navarea: 'HYDROLANT',
          number: 'HYDROLANT 2100/2026',
          issuedUtc: '2026-12-21T15:30:00.000Z',
          title: 'HYDROLANT 2100/2026',
          rawText: 'EASTERN ATLANTIC. GENERAL SAFETY NOTICE.',
          rawTextUrl: 'https://msi.nga.mil/NavWarnings',
          positions: [],
          geometry: null,
          source: 'nga-msi',
        },
      ],
    };
    fs.writeFileSync(outFile, JSON.stringify(oldPack));

    try {
      const cliRes = await runNavWarningsPackCli(outFile, {
        fetchFn: async () => new Response('<html>UNDER MAINTENANCE</html>', { status: 503, headers: { 'Content-Type': 'text/html' } }),
        nowFn: () => Date.parse('2026-12-22T01:00:00.000Z'),
      });
      expect(cliRes.wroteFile).toBe(false);
      expect(cliRes.completeness).toBe('unknown');

      // Previous pack on disk is untouched
      const preserved = JSON.parse(fs.readFileSync(outFile, 'utf8')) as NavWarningsPack;
      expect(preserved.fetched_utc).toBe(oldFetched);

      // Serving that preserved pack after > 6h via KV mirror marks it stale once live probes fail too
      const kvBytes = new TextEncoder().encode(JSON.stringify(preserved)).buffer;
      const mockKv = {
        get: async (key: string, type?: string) => {
          if (key === 'files:world-data-latest/navwarnings.json' && type === 'arrayBuffer') {
            return kvBytes.slice(0);
          }
          return null;
        },
        put: async () => undefined,
        delete: async () => undefined,
        list: async () => ({ keys: [], list_complete: true }),
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        throw new Error('upstream unreachable');
      });
      try {
        const execCtx = { waitUntil: () => undefined, passThroughOnException: () => undefined };
        const workerRes = await workerApp.fetch(
          new Request('https://app.caelusmaritime.dev/api/v1/navwarnings'),
          { CAELUS_FLAGS: mockKv } as unknown as Parameters<typeof workerApp.fetch>[1],
          execCtx as unknown as Parameters<typeof workerApp.fetch>[2]
        );
        expect(workerRes.status).toBe(200);
        const body = (await workerRes.json()) as {
          ok: boolean;
          stale: boolean;
          completeness: string;
          fetched_at: string;
          source: { status: string; stale: boolean; reason: string };
          warnings: Array<{ geometry: unknown }>;
        };
        expect(body.ok).toBe(true);
        expect(body.stale).toBe(true);
        expect(body.completeness).toBe('partial');
        expect(body.fetched_at).toBe(oldFetched);
        expect(body.source).toMatchObject({ status: 'stale', stale: true, reason: 'PACK_STALE' });
        expect(body.warnings[0].geometry).toBeNull();
        expect(fetchSpy).toHaveBeenCalledTimes(NAVWARNING_SOURCES.length);

        // A stale pack must not hide a live source that answers again
        const liveRes = await onRequestGet(
          {
            request: new Request('https://app.caelusmaritime.dev/api/v1/navwarnings'),
            env: { CAELUS_FLAGS: mockKv },
          } as unknown as Parameters<typeof onRequestGet>[0],
          (async (input: RequestInfo | URL) =>
            String(input).startsWith(NAVWARNING_SOURCES[1].url)
              ? new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
              : new Response('down', { status: 503 })) as typeof fetch
        );
        const liveBody = (await liveRes.json()) as { ok: boolean; stale: boolean; count: number; warnings: unknown[] };
        expect(liveBody).toMatchObject({ ok: true, stale: false, count: 0, warnings: [] });

        // Direct onRequestGet check with clock within 6h confirms fresh pack
        const freshRes = await onRequestGet(
          {
            request: new Request('https://app.caelusmaritime.dev/api/v1/navwarnings'),
            env: { CAELUS_FLAGS: mockKv },
          } as unknown as PagesContext,
          undefined,
          () => Date.parse(oldFetched) + NAVWARNINGS_PACK_STALE_MS - 60_000
        );
        expect(freshRes.status).toBe(200);
        expect(await freshRes.json()).toMatchObject({
          ok: true,
          stale: false,
          completeness: 'partial',
          source: { status: 'ok', stale: false, reason: 'PARTIAL_SOURCES' },
        });
      } finally {
        fetchSpy.mockRestore();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
