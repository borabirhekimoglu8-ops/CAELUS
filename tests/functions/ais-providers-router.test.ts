import { describe, expect, it, vi } from 'vitest';
import {
  AISSTREAM_SHUTDOWN_UTC,
  TokenBucket,
  clampOpenWatersBBox,
  classifyPositionFreshness,
  createAisStreamProvider,
  createDigitrafficProvider,
  createKystverketProvider,
  createOpenWatersProvider,
  isAisStreamRetired,
  parseAisStreamFrame,
  routeAisPositions,
  type AisPosition,
  type AisProvider,
  type AisStreamSocketLike,
  type BBox,
} from '../../functions/api/v1/ais/_providers';
import { AEGEAN_MARMARA_BBOX, buildAegeanMarmaraAisPayload } from '../../functions/api/v1/ais/aegean-marmara';
import { fetchLiveAisTrafficPayload } from '../../functions/api/v1/_live_maritime_edge';
import { fetchStraitWatchPayload } from '../../functions/api/v1/_straits_watch_edge';

const NOW_ISO = '2026-12-15T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function makePos(overrides: Partial<AisPosition>): AisPosition {
  return {
    mmsi: '271044001',
    imo: '9357597',
    name: 'CORONA SEA',
    lat: 41.05,
    lon: 29.02,
    sogKn: 12.4,
    cogDeg: 25,
    headingDeg: 24,
    navStatus: 0,
    shipType: 70,
    reportedAtUtc: '2026-12-15T11:55:00.000Z',
    source: 'openwaters',
    sourceUrl: 'https://ais.openwaters.io/v1/vessels?bbox=35,23,41.6,30',
    estimated: false,
    ...overrides,
  };
}

function makeFakeProvider(
  id: AisProvider['id'],
  coversFn: (bbox: BBox) => boolean,
  fetchFn: AisProvider['fetchPositions']
): AisProvider {
  return { id, covers: coversFn, fetchPositions: fetchFn };
}

describe('AIS Multi-Provider Router & Freshness Rules (Task 02)', () => {
  it('filters providers by static geographic coverage (bbox)', async () => {
    const called: string[] = [];
    const ow = createOpenWatersProvider({
      tokenBucket: new TokenBucket(10, 10, () => NOW_MS),
      fetchFn: vi.fn(async () => {
        called.push('openwaters');
        return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const dt = createDigitrafficProvider({
      nowFn: () => NOW_MS,
      fetchFn: vi.fn(async () => {
        called.push('digitraffic');
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const kv = createKystverketProvider({
      fetchFn: vi.fn(async () => {
        called.push('kystverket');
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });

    // Aegean / Marmara: only Open Waters covers 35..41.6N, 23..30E
    await routeAisPositions(
      { bbox: AEGEAN_MARMARA_BBOX },
      { providers: [dt, kv, ow], nowFn: () => NOW_MS }
    );
    expect(called).toEqual(['openwaters']);

    // Norwegian Sea: Open Waters + Kystverket cover 62..68N, 2..15E (Digitraffic also overlaps 8..15E, 62..67N)
    called.length = 0;
    await routeAisPositions(
      { bbox: { minLat: 68.0, maxLat: 72.0, minLon: 10.0, maxLon: 25.0 } },
      { providers: [dt, kv, ow], nowFn: () => NOW_MS }
    );
    expect(called.sort()).toEqual(['kystverket', 'openwaters']);
  });

  it('merges duplicate MMSIs keeping the newest report and breaks timestamp ties by priority', async () => {
    const olderOpenWaters = makePos({
      mmsi: '248132000',
      name: 'LUCKY SAILOR',
      lat: 38.1,
      lon: 26.2,
      reportedAtUtc: '2026-12-15T11:50:00.000Z',
      source: 'openwaters',
    });
    const newerDigitraffic = makePos({
      mmsi: '248132000',
      name: 'LUCKY SAILOR',
      lat: 38.15,
      lon: 26.25,
      reportedAtUtc: '2026-12-15T11:58:00.000Z',
      source: 'digitraffic',
      sourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/locations',
    });

    // Equal timestamp tie-breaker: openwaters has higher priority than kystverket
    const tieOw = makePos({
      mmsi: '257000001',
      lat: 60.0,
      lon: 5.0,
      reportedAtUtc: '2026-12-15T11:59:00.000Z',
      source: 'openwaters',
    });
    const tieKv = makePos({
      mmsi: '257000001',
      lat: 60.01,
      lon: 5.01,
      reportedAtUtc: '2026-12-15T11:59:00.000Z',
      source: 'kystverket',
      sourceUrl: 'https://kystdatahuset.kystverket.no/ws/api/ais/realtime/geojson',
    });

    const pKv = makeFakeProvider('kystverket', () => true, async () => [tieKv]);
    const pDt = makeFakeProvider('digitraffic', () => true, async () => [newerDigitraffic]);
    const pOw = makeFakeProvider('openwaters', () => true, async () => [olderOpenWaters, tieOw]);

    // Intentionally pass out of priority order; router must enforce DEFAULT_PROVIDER_PRIORITY
    const result = await routeAisPositions(
      { bbox: { minLat: 35, maxLat: 70, minLon: 0, maxLon: 32 } },
      { providers: [pKv, pDt, pOw], nowFn: () => NOW_MS }
    );

    expect(result.positions).toHaveLength(2);
    const merged248 = result.positions.find((p) => p.mmsi === '248132000');
    expect(merged248?.source).toBe('digitraffic');
    expect(merged248?.lat).toBe(38.15);

    const merged257 = result.positions.find((p) => p.mmsi === '257000001');
    expect(merged257?.source).toBe('openwaters');
    expect(merged257?.lat).toBe(60.0);

    expect(result.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'digitraffic', count: 1, newestUtc: '2026-12-15T11:58:00.000Z' }),
        expect.objectContaining({ id: 'openwaters', count: 1, newestUtc: '2026-12-15T11:59:00.000Z' }),
      ])
    );
  });

  it('enforces freshness rules: <=15m live, 15m..6h stale, >6h excluded (never interpolated)', async () => {
    expect(classifyPositionFreshness('2026-12-15T11:50:00.000Z', NOW_MS).freshness).toBe('live');
    expect(classifyPositionFreshness('2026-12-15T11:30:00.000Z', NOW_MS).freshness).toBe('stale');
    expect(classifyPositionFreshness('2026-12-15T05:59:00.000Z', NOW_MS).freshness).toBe('expired');

    const pOw = makeFakeProvider('openwaters', () => true, async () => [
      makePos({ mmsi: '111111111', reportedAtUtc: '2026-12-15T11:52:00.000Z' }), // 8 min -> live
      makePos({ mmsi: '222222222', reportedAtUtc: '2026-12-15T11:20:00.000Z' }), // 40 min -> stale
      makePos({ mmsi: '333333333', reportedAtUtc: '2026-12-15T05:00:00.000Z' }), // 7 h -> expired (dropped)
    ]);

    const res = await routeAisPositions(
      { bbox: AEGEAN_MARMARA_BBOX },
      { providers: [pOw], nowFn: () => NOW_MS }
    );

    expect(res.droppedExpiredCount).toBe(1);
    expect(res.positions.map((p) => p.mmsi)).toEqual(['111111111', '222222222']);
    expect(res.positions[0].freshness).toBe('live');
    expect(res.positions[0].stale).toBe(false);
    expect(res.positions[0].estimated).toBe(false);
    expect(res.positions[1].freshness).toBe('stale');
    expect(res.positions[1].stale).toBe(true);
    expect(res.positions[1].ageSeconds).toBe(2400);
    expect(res.positions[1].estimated).toBe(false);
  });

  it('date-gates aisstream.io after 2026-12-31T00:00:00Z with zero network/socket calls', async () => {
    const beforeShutdownMs = Date.parse('2026-12-30T23:59:59Z');
    const atShutdownMs = Date.parse(AISSTREAM_SHUTDOWN_UTC);
    const afterShutdownMs = Date.parse('2027-01-01T00:00:00Z');

    expect(isAisStreamRetired(beforeShutdownMs)).toBe(false);
    expect(isAisStreamRetired(atShutdownMs)).toBe(true);
    expect(isAisStreamRetired(afterShutdownMs)).toBe(true);

    const createSocketAfter = vi.fn(() => {
      throw new Error('must never be called after shutdown date');
    });
    const retiredProvider = createAisStreamProvider({
      apiKey: 'legacy-key',
      nowFn: () => afterShutdownMs,
      createSocket: createSocketAfter,
    });
    expect(retiredProvider.covers(AEGEAN_MARMARA_BBOX)).toBe(false);
    const retiredPositions = await retiredProvider.fetchPositions(
      { bbox: AEGEAN_MARMARA_BBOX },
      new AbortController().signal
    );
    expect(retiredPositions).toEqual([]);
    expect(createSocketAfter).not.toHaveBeenCalled();

    // Before shutdown date: parses PositionReport frame cleanly
    const listeners = new Map<string, Array<(ev: { data?: unknown }) => void>>();
    const fakeSocket: AisStreamSocketLike = {
      addEventListener(type, fn) {
        const arr = listeners.get(type) ?? [];
        arr.push(fn);
        listeners.set(type, arr);
      },
      send() {
        const sample = JSON.stringify({
          MetaData: {
            MMSI: 271000999,
            ShipName: 'AEGEAN TEST',
            latitude: 38.4,
            longitude: 26.8,
            time_utc: '2026-12-30 23:55:00 +0000 UTC',
          },
          Message: {
            PositionReport: {
              Sog: 11.2,
              Cog: 182.5,
              TrueHeading: 180,
              NavigationalStatus: 0,
              Latitude: 38.4,
              Longitude: 26.8,
            },
          },
        });
        for (const fn of listeners.get('message') ?? []) fn({ data: sample });
        for (const fn of listeners.get('close') ?? []) fn({});
      },
      close() {},
    };
    const activeProvider = createAisStreamProvider({
      apiKey: 'legacy-key',
      nowFn: () => beforeShutdownMs,
      windowMs: 500,
      createSocket: () => {
        queueMicrotask(() => {
          for (const fn of listeners.get('open') ?? []) fn({});
        });
        return fakeSocket;
      },
    });
    expect(activeProvider.covers(AEGEAN_MARMARA_BBOX)).toBe(true);
    const liveRes = await activeProvider.fetchPositions(
      { bbox: AEGEAN_MARMARA_BBOX },
      new AbortController().signal
    );
    expect(liveRes).toHaveLength(1);
    expect(liveRes[0].mmsi).toBe('271000999');
    expect(liveRes[0].reportedAtUtc).toBe('2026-12-30T23:55:00.000Z');
  });

  it('isolates provider timeout and errors without failing the overall request', async () => {
    let sawAbort = false;
    const hangingProvider = makeFakeProvider('digitraffic', () => true, (_q, signal) => {
      return new Promise<AisPosition[]>((resolve) => {
        signal.addEventListener('abort', () => {
          sawAbort = true;
          resolve([]);
        });
      });
    });
    const crashingProvider = makeFakeProvider('kystverket', () => true, async () => {
      throw new Error('upstream 503');
    });
    const healthyProvider = makeFakeProvider('openwaters', () => true, async () => [
      makePos({ mmsi: '271044001', reportedAtUtc: '2026-12-15T11:58:00.000Z' }),
    ]);

    const res = await routeAisPositions(
      { bbox: AEGEAN_MARMARA_BBOX },
      { providers: [hangingProvider, crashingProvider, healthyProvider], timeoutMs: 60, nowFn: () => NOW_MS }
    );

    expect(sawAbort).toBe(true);
    expect(res.positions).toHaveLength(1);
    expect(res.positions[0].mmsi).toBe('271044001');
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].id).toBe('openwaters');
  });

  it('clamps Open Waters bbox to <= 10x10 deg and enforces per-isolate token bucket', async () => {
    const clamped = clampOpenWatersBBox({ minLat: 20, maxLat: 50, minLon: 10, maxLon: 40 });
    expect(clamped.maxLat - clamped.minLat).toBeLessThanOrEqual(10);
    expect(clamped.maxLon - clamped.minLon).toBeLessThanOrEqual(10);

    let clock = NOW_MS;
    const bucket = new TokenBucket(1, 0.5, () => clock);
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              geometry: { coordinates: [29.02, 41.05] },
              properties: { mmsi: 271044001, name: 'TEST SHIP', sog: 9.1, cog: 10, seen: NOW_ISO },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const ow = createOpenWatersProvider({
      fetchFn: mockFetch as unknown as typeof fetch,
      tokenBucket: bucket,
    });

    const first = await ow.fetchPositions({ bbox: AEGEAN_MARMARA_BBOX }, new AbortController().signal);
    const secondThrottled = await ow.fetchPositions({ bbox: AEGEAN_MARMARA_BBOX }, new AbortController().signal);
    expect(first).toHaveLength(1);
    expect(secondThrottled).toHaveLength(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    clock += 2500; // refills > 1 token
    const third = await ow.fetchPositions({ bbox: AEGEAN_MARMARA_BBOX }, new AbortController().signal);
    expect(third).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('parses Kystverket keyless GeoJSON LineString & sentinel heading/cog values accurately', async () => {
    const kvFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [13.60284, 66.90885],
                  [13.60281, 66.9091],
                ],
              },
              properties: {
                mmsi: 257137700,
                imo: 0,
                ship_name: 'OKSOEY',
                speed: 0.2,
                cog: 360,
                true_heading: 511,
                status: 5,
                ship_type: 60,
                destination: 'REIPAA',
                date_time_utc: '2026-12-15T11:57:00',
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const kv = createKystverketProvider({ fetchFn: kvFetch as unknown as typeof fetch });
    const rows = await kv.fetchPositions(
      { bbox: { minLat: 65, maxLat: 68, minLon: 12, maxLon: 15 } },
      new AbortController().signal
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].lat).toBe(66.9091);
    expect(rows[0].lon).toBe(13.60281);
    expect(rows[0].imo).toBeNull();
    expect(rows[0].cogDeg).toBeNull();
    expect(rows[0].headingDeg).toBeNull();
    expect(rows[0].reportedAtUtc).toBe('2026-12-15T11:57:00.000Z');
    expect(rows[0].source).toBe('kystverket');
  });

  it('keeps Aegean/Marmara, live traffic, and straits watch working from Open Waters after aisstream shutdown', async () => {
    const postShutdownMs = Date.parse('2027-01-05T12:00:00.000Z');
    const owLiveIso = '2027-01-05T11:56:00.000Z';

    const owProvider = makeFakeProvider('openwaters', () => true, async () => [
      makePos({
        mmsi: '271001122',
        imo: '9464352',
        name: 'BOSPHORUS TRADER',
        lat: 41.119,
        lon: 29.07,
        sogKn: 10.5,
        cogDeg: 20,
        headingDeg: 22,
        navStatus: 0,
        shipType: 70,
        destination: 'TRIST',
        reportedAtUtc: owLiveIso,
      }),
    ]);

    const aegean = await buildAegeanMarmaraAisPayload(
      { AISSTREAM_API_KEY: 'retired-key' },
      { providers: [owProvider], nowFn: () => postShutdownMs }
    );
    expect(aegean.ok).toBe(true);
    expect(aegean.vessel_count).toBe(1);
    expect(aegean.optional_streams.aisstream_retired).toBe(true);
    expect(aegean.optional_streams.aisstream_configured).toBe(false);
    expect(aegean.sources).toEqual([
      expect.objectContaining({ id: 'openwaters', count: 1, newestUtc: owLiveIso }),
    ]);

    const live = await fetchLiveAisTrafficPayload(
      { AISSTREAM_API_KEY: 'retired-key' },
      { providers: [owProvider], nowFn: () => postShutdownMs }
    );
    expect(live.ok).toBe(true);
    expect(live.vessel_count).toBe(1);
    expect(live.sources[0]?.id).toBe('openwaters');

    // Mock global fetch for Open-Meteo met calls inside fetchStraitWatchPayload so test is 100% offline
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ current: {} }), { status: 200 })) as unknown as typeof fetch;
    try {
      const straits = await fetchStraitWatchPayload(
        { AISSTREAM_API_KEY: 'retired-key' },
        { providers: [owProvider], nowFn: () => postShutdownMs }
      );
      expect(straits.ok).toBe(true);
      expect(straits.vessels.length).toBeGreaterThanOrEqual(1);
      expect(straits.vessels[0].source).toBe('openwaters');
      expect(straits.sources[0]?.id).toBe('openwaters');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('parses shared aisstream-compatible frame helper cleanly', () => {
    const parsed = parseAisStreamFrame(
      JSON.stringify({
        MetaData: { MMSI: '271000123', ShipName: 'MARMARA STAR', time_utc: '2026-12-15T11:59:00Z' },
        Message: { PositionReport: { Latitude: 40.8, Longitude: 28.9, Sog: 8.5, Cog: 95, TrueHeading: 511, NavigationalStatus: 0 } },
      }),
      'openwaters',
      'wss://ais.openwaters.io/'
    );
    expect(parsed).toMatchObject({
      mmsi: '271000123',
      name: 'MARMARA STAR',
      lat: 40.8,
      lon: 28.9,
      sogKn: 8.5,
      cogDeg: 95,
      headingDeg: null,
      source: 'openwaters',
    });
  });
});
