import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GNSS_SAFETY_PACK_STALE_MS,
  GNSS_SAFETY_PACK_URL,
  loadGnssSafetyEndpointPayload,
  onRequestGet,
} from '../../functions/api/v1/world/gnss-safety';
import {
  DIGITRAFFIC_LOCATIONS_URL,
  KYSTVERKET_REALTIME_URL,
  runGnssSafetyPackCli,
} from '../../scripts/build-gnss-safety-pack';

const T1_MS = Date.parse('2026-12-25T05:57:00Z');
const T2_MS = Date.parse('2026-12-25T06:00:00Z');

function buildDigitrafficSnapshot(atMs: number, jump: boolean) {
  const imos = ['9074729', '9319466', '9454436', '9778791'];
  return {
    type: 'FeatureCollection',
    features: imos.map((_, i) => ({
      type: 'Feature',
      mmsi: Number(`23050000${i}`),
      geometry: {
        type: 'Point',
        coordinates: [27.1 + i * 0.02 + (jump ? 0.24 : 0), 60.15 + i * 0.02 + (jump ? 0.12 : 0)],
      },
      properties: {
        mmsi: Number(`23050000${i}`),
        sog: 12.4,
        cog: 265,
        navStat: 0,
        timestampExternal: atMs,
      },
    })),
  };
}

function buildKystverketSnapshot(atMs: number, jump: boolean) {
  const imos = ['9074729', '9319466', '9454436', '9778791'];
  return {
    type: 'FeatureCollection',
    features: imos.map((imo, i) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [5.1 + i * 0.02 + (jump ? 0.22 : 0), 59.2 + i * 0.02 + (jump ? 0.11 : 0)],
      },
      properties: {
        mmsi: `25760000${i}`,
        imo,
        sog: 13.1,
        cog: 180,
        ship_type: 70,
        msgtime: new Date(atMs).toISOString(),
      },
    })),
  };
}

describe('K8 — `/api/v1/world/gnss-safety` Edge Endpoint & Keyless Hourly Pack Builder', () => {
  it('returns honest `overall_status: "unknown"` (never fake clean/0 anomalies) when pack is not yet published', async () => {
    const res = await loadGnssSafetyEndpointPayload({
      nowFn: () => T2_MS,
      fetchFn: (async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch,
    });
    expect(res.ok).toBe(false);
    expect(res.overall_status).toBe('unknown');
    expect(res.paired_ships).toBeNull();
    expect(res.cells).toEqual([]);
    expect(res.reason).toBe('PACK_NOT_PUBLISHED');
  });

  it('rejects malformed `?bbox=` query strings with HTTP 400 INVALID_BBOX', async () => {
    const resp = await onRequestGet({
      request: new Request('https://app.caelusmaritime.dev/api/v1/world/gnss-safety?bbox=20,50,30,10'),
      env: {},
      params: {},
    } as never);
    expect(resp.status).toBe(400);
    await expect(resp.json()).resolves.toEqual({ ok: false, error: 'INVALID_BBOX' });
  });

  it('builds an atomic two-snapshot pack, serves it via KV mirror with bbox filtering, and preserves old pack on upstream failure', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-k8-pack-'));
    const outPath = path.join(tmpDir, 'gnss_safety_cells.json');
    try {
      let call = 0;
      let clockMs = T1_MS;
      const fakeFetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        call++;
        const isSecondSnap = clockMs >= T2_MS;
        if (url === DIGITRAFFIC_LOCATIONS_URL) {
          return new Response(JSON.stringify(buildDigitrafficSnapshot(clockMs, false)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === KYSTVERKET_REALTIME_URL) {
          return new Response(JSON.stringify(buildKystverketSnapshot(clockMs, isSecondSnap)), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('unexpected', { status: 404 });
      }) as unknown as typeof fetch;

      const built = await runGnssSafetyPackCli(outPath, {
        fetchFn: fakeFetch,
        nowFn: () => clockMs,
        sleepFn: async () => {
          clockMs = T2_MS;
        },
        intervalMs: 180_000,
        ports: [],
      });

      expect(call).toBe(4);
      expect(built.wroteFile).toBe(true);
      expect(fs.existsSync(outPath)).toBe(true);
      const rawBytes = fs.readFileSync(outPath);
      expect(built.pack?.overall_status).toBe('verified_warning');
      expect(built.pack?.verified_cell_count).toBeGreaterThanOrEqual(1);

      // Serve from Cloudflare KV mirror (`files:world-data-latest/gnss_safety_cells.json`)
      const kv = {
        get: async (key: string) =>
          key === 'files:world-data-latest/gnss_safety_cells.json'
            ? rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength)
            : null,
      };

      const freshPayload = await loadGnssSafetyEndpointPayload({
        env: { CAELUS_FLAGS: kv as never },
        nowFn: () => T2_MS + 60_000,
        fetchFn: (async () => {
          throw new Error('KV mirror should prevent GitHub network call');
        }) as unknown as typeof fetch,
      });
      expect(freshPayload.ok).toBe(true);
      expect(freshPayload.stale).toBe(false);
      expect(freshPayload.overall_status).toBe('verified_warning');
      expect(freshPayload.verified_cell_count).toBeGreaterThanOrEqual(1);
      // Zero attribution / emitter fields in serialized JSON
      const serialized = JSON.stringify(freshPayload);
      expect(serialized).not.toMatch(/emitter|country|actor|jammer_origin/i);

      // Filter to Finnish Gulf bbox (only normal Digitraffic cells, excluding Norwegian jump cell)
      const finlandOnly = await loadGnssSafetyEndpointPayload({
        env: { CAELUS_FLAGS: kv as never },
        nowFn: () => T2_MS + 60_000,
        bbox: { west: 26, south: 59.5, east: 28.5, north: 61 },
        fetchFn: (async (url: RequestInfo | URL) => {
          expect(String(url)).toBe(GNSS_SAFETY_PACK_URL);
          return new Response('unreachable', { status: 503 });
        }) as unknown as typeof fetch,
      });
      expect(finlandOnly.overall_status).toBe('normal');
      expect(finlandOnly.verified_cell_count).toBe(0);

      // Ages into `stale: true` after 90 minutes (`GNSS_SAFETY_PACK_STALE_MS`)
      const agedPayload = await loadGnssSafetyEndpointPayload({
        env: { CAELUS_FLAGS: kv as never },
        nowFn: () => T2_MS + GNSS_SAFETY_PACK_STALE_MS + 5_000,
      });
      expect(agedPayload.stale).toBe(true);
      expect(agedPayload.cells.every((c) => c.stale)).toBe(true);

      // When all keyless feeds fail on a later run, existing file on disk stays untouched
      const failedRun = await runGnssSafetyPackCli(outPath, {
        fetchFn: (async () => new Response('Bad Gateway', { status: 502 })) as unknown as typeof fetch,
        nowFn: () => T2_MS + 3_600_000,
        sleepFn: async () => {},
        intervalMs: 1000,
        ports: [],
      });
      expect(failedRun.wroteFile).toBe(false);
      expect(fs.readFileSync(outPath).equals(rawBytes)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
