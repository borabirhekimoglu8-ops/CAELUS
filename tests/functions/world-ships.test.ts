import { describe, expect, it, vi } from 'vitest';
import { createIsolateCounter, type CacheLike } from '../../functions/api/_upstream_guard';
import { MAX_CELLS_ASKED, cellsForView, clipToCell, inView, parseView } from '../../src/domain/ais/worldGrid';
import { MAX_SHIPS_PER_REPLY, buildWorldShips, type WorldShipsDeps } from '../../functions/api/v1/world/ships';
import { WorldShipsReplySchema, type WorldShipsReply } from '../../src/contracts/worldData';
import worker from '../../deploy/cloudflare/worker-app';

const NOW = Date.parse('2026-12-22T18:00:00.000Z');

function memoryCache(): CacheLike {
  const store = new Map<string, Response>();
  return {
    match: async (request) => store.get(request.url)?.clone(),
    put: async (request, response) => void store.set(request.url, response.clone()),
  };
}

const feature = (mmsi: number, lat: number, lon: number, extra: Record<string, unknown> = {}) => ({
  geometry: { coordinates: [lon, lat] },
  properties: { mmsi, name: `SHIP ${mmsi}`, sog: 11, cog: 90, heading: 91, seen: '2026-12-22T17:58:00Z', ...extra },
});

const boxOf = (url: string) => (new URL(url).searchParams.get('bbox') ?? '').split(',').map(Number);

/** Answers Open Waters from `ships`; every other host fails. */
function source(ships: ReturnType<typeof feature>[], failFor: (box: number[]) => boolean = () => false, extra: object = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (!url.startsWith('https://ais.openwaters.io/') || failFor(boxOf(url))) return new Response('down', { status: 503 });
    const [s, w, n, e] = boxOf(url);
    const features = ships.filter(({ geometry: { coordinates: [lon, lat] } }) => lat >= s && lat <= n && lon >= w && lon <= e);
    return Response.json({ type: 'FeatureCollection', features, ...extra });
  });
}

function setup(fetchFn: ReturnType<typeof source>) {
  let t = NOW;
  const deps: WorldShipsDeps = {
    fetchFn: fetchFn as unknown as typeof fetch,
    nowFn: () => t,
    guard: { cache: memoryCache(), counter: createIsolateCounter(), now: () => new Date(t) },
  };
  return {
    deps,
    advance: (sec: number) => void (t += sec * 1000),
    ask: async (bbox: string): Promise<WorldShipsReply> => {
      const built = await buildWorldShips(bbox, deps);
      if (!built.ok) throw new Error(built.error);
      return WorldShipsReplySchema.parse(built.reply);
    },
  };
}

describe('the 10 degree grid', () => {
  const cells = (bbox: string) => {
    const p = parseView(bbox);
    if (!p.ok) throw new Error(p.error);
    return cellsForView(p.view).map((c) => c.id);
  };

  it('snaps a view to fixed cells on every side of the equator and of Greenwich', () => {
    expect(cells('103,1,104,2')).toEqual(['0_100']);
    expect(cells('-46.5,-24.2,-46,-23.8')).toEqual(['-30_-50']);
    expect(cells('3.5,51.5,4.5,52.5')).toEqual(['50_0']);
  });

  it('crosses the date line', () => {
    expect(cells('175,-5,-175,5').sort()).toEqual(['-10_-180', '-10_170', '0_-180', '0_170']);
    const p = parseView('175,-5,-175,5');
    expect(p.ok && inView(0, 179, p.view) && inView(0, -179, p.view) && !inView(0, 0, p.view)).toBe(true);
  });

  it('stops at the poles', () => {
    expect(cells('5,85,15,90').sort()).toEqual(['80_0', '80_10']);
    expect(cells('5,-90,9,-85')).toEqual(['-90_0']);
  });

  it('cuts a view into its cells without gap or overlap', () => {
    const view = { west: 175, south: -5, east: -175, north: 5 };
    expect(cellsForView(view).map((c) => [c.id, Object.values(clipToCell(view, c)).join()]).sort()).toEqual([
      ['-10_-180', '-180,-175,-5,0'],
      ['-10_170', '175,180,-5,0'],
      ['0_-180', '-180,-175,0,5'],
      ['0_170', '175,180,0,5'],
    ]);
    const small = { west: 103, south: 1, east: 104, north: 2 };
    expect(clipToCell(small, cellsForView(small)[0])).toEqual(small);
  });

  it('refuses a box it cannot read and a view too wide to list', () => {
    for (const bad of [null, '', '1,2,3', 'a,b,c,d', '1,,3,4', '0,10,5,10', '5,0,5,5', '-190,0,5,5', '0,-95,5,5']) {
      expect(parseView(bad)).toEqual({ ok: false, error: 'BAD_BBOX' });
    }
    expect(parseView('-180,-90,180,90')).toEqual({ ok: false, error: 'BBOX_TOO_LARGE' });
  });
});

describe('ships wherever the user looks', () => {
  it('returns the ships of the view and counts the whole cell', async () => {
    const t = setup(source([feature(563000001, 1.2, 103.8), feature(563000002, 5, 107)]));
    const reply = await t.ask('103,1,104,2');
    expect(reply.ships.map((s) => s.mmsi)).toEqual(['563000001']);
    expect(reply.cells).toEqual([{ cell: '0_100', bbox: [100, 0, 110, 10], status: 'seen', ship_count: 2, truncated: false }]);
    expect(reply.sources).toMatchObject([{ id: 'openwaters', status: 'ok', reason: null, observed_utc: '2026-12-22T17:58:00.000Z' }]);
  });

  it('tells "answered with none" from "did not answer"', async () => {
    const reply = await setup(source([], ([s]) => s === 0)).ask('-35,-5,-31,5');
    expect(reply.cells.map((c) => [c.cell, c.status, c.ship_count]).sort()).toEqual([
      ['-10_-40', 'no_reports', 0],
      ['0_-40', 'error', null],
    ]);
    expect(reply.ok).toBe(true);
    expect(reply.sources[0].reason).toBe('UPSTREAM_DOWN');

    const dead = await setup(source([], () => true)).ask('-35,1,-31,5');
    expect(dead).toMatchObject({ ok: false, ships: [], sources: [{ id: 'openwaters', status: 'unknown', fetched_utc: null }] });
  });

  it('asks at most four cells and says which ones it did not ask', async () => {
    const fetchFn = source([]);
    const reply = await setup(fetchFn).ask('91,-9,129,19');
    expect(fetchFn).toHaveBeenCalledTimes(MAX_CELLS_ASKED);
    expect(reply.cells).toHaveLength(12);
    expect(reply.cells.filter((c) => c.status === 'not_asked')).toHaveLength(8);
    expect(reply.cells.slice(0, 4).every((c) => c.status === 'no_reports')).toBe(true);
  });

  it('makes one outside call a minute for everyone looking at the same cell', async () => {
    const fetchFn = source([feature(1234567, 1.2, 103.8)]);
    const t = setup(fetchFn);
    await t.ask('103,1,104,2');
    t.advance(50);
    await t.ask('105,3,106,4');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('serves the last answer marked stale while it asks again', async () => {
    const t = setup(source([feature(1234567, 1.2, 103.8)]));
    await t.ask('103,1,104,2');
    t.advance(120);
    const reply = await t.ask('103,1,104,2');
    expect(reply.sources[0]).toMatchObject({ status: 'stale', stale: true, fetched_utc: '2026-12-22T18:00:00.000Z' });
  });

  it('reports a cell over the call budget as not asked', async () => {
    const t = setup(source([]));
    t.deps.guard = { ...t.deps.guard, counter: { add: async () => 9999 } };
    const reply = await t.ask('103,1,104,2');
    expect(reply).toMatchObject({ ok: false, cells: [{ status: 'not_asked', ship_count: null }], sources: [{ reason: 'RATE_LIMITED' }] });
  });

  it('never cuts the list silently', async () => {
    const many = Array.from({ length: MAX_SHIPS_PER_REPLY + 5 }, (_, i) => feature(200000000 + i, 1.5, 103.5));
    many.push(feature(999000001, 1.5, 103.5, { imo: 9357597 }));
    const reply = await setup(source(many)).ask('103,1,104,2');
    expect(reply.ships).toHaveLength(MAX_SHIPS_PER_REPLY);
    expect(reply.ships[0].mmsi).toBe('999000001');
    expect(reply.cells[0]).toMatchObject({ truncated: true, ship_count: MAX_SHIPS_PER_REPLY + 6 });

    const cutBySource = await setup(source([feature(1234567, 1.2, 103.8)], undefined, { truncated: true })).ask('103,1,104,2');
    expect(cutBySource.cells[0].truncated).toBe(true);
  });

  it('keeps old reports out and marks late ones', async () => {
    const reply = await setup(
      source([feature(1000001, 1, 103, { seen: '2026-12-22T17:00:00Z' }), feature(1000002, 1, 103, { seen: '2026-12-22T09:00:00Z' })])
    ).ask('102,0.5,104,2');
    expect(reply.ships.map((s) => [s.mmsi, s.freshness])).toEqual([['1000001', 'stale']]);
  });

  it('is routed by the deployed Worker', async () => {
    const env = { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };
    const res = await worker.fetch(
      new Request('https://app.caelusmaritime.dev/api/v1/world/ships?bbox=-180,-90,180,90'),
      env as unknown as Parameters<typeof worker.fetch>[1],
      { waitUntil: () => undefined } as unknown as Parameters<typeof worker.fetch>[2]
    );
    expect([res.status, await res.json()]).toEqual([400, { ok: false, error: 'BBOX_TOO_LARGE' }]);
  });
});
