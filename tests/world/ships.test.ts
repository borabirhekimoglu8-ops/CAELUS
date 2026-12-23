import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCellShips, joinShips, parseStageShips, parseWorldShips, type StageShip } from '../../src/world/data/ships';
import { regionCounts } from '../../src/world/region';
import { hullPolygon, wakeLine } from '../../src/world/layers/hull';
import { cellLines } from '../../src/world/ui/cellLines';

const ship = {
  mmsi: '1',
  imo: null,
  name: null,
  lat: 1,
  lon: 103,
  sog_kn: 0,
  cog_deg: 90,
  heading_deg: null,
  nav_status: null,
  ship_type: null,
  length_m: 200,
  beam_m: 32,
  draught_m: null,
  destination: null,
  reported_utc: '2026-12-22T00:00:00Z',
  freshness: 'live',
  source_id: 'x',
};
const cell = (status: string) => ({ cell: '0_100', bbox: [100, 0, 110, 10], status, ship_count: null, truncated: false });
const reply = { ok: true, ships: [ship], cells: [cell('no_reports'), cell('error')], sources: [], fetched_at_utc: '2026-12-22T00:00:00Z' };

const stage = (sogKn: number | null, headingDeg: number | null): StageShip => ({ mmsi: '1', name: 'a', lat: 0, lon: 0, sogKn, headingDeg, reportedAt: '', source: '', lengthM: null, beamM: null, draughtM: null, destination: null, imo: null, shipType: null });

const northExtent = (p: GeoJSON.Polygon | null) => {
  const lats = p!.coordinates[0]!.map((c) => c[1]!);
  return (Math.max(...lats) - Math.min(...lats)) * 111_320;
};

describe('world ships', () => {
  it('reads the shared contract and keeps zero speed as zero', () => {
    const parsed = parseWorldShips(reply);
    expect(parsed.status === 'ok' && parsed.ships[0]).toMatchObject({ name: 'MMSI 1', sogKn: 0, headingDeg: 90, lengthM: 200 });
    expect(parseWorldShips({ ok: true, vessels: [] })).toEqual({ status: 'unknown' });
  });

  it('never reads no reports as no ships', () => {
    const parsed = parseWorldShips(reply);
    const lines = parsed.status === 'ok' ? cellLines(parsed.cells) : [];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('no receiver');
  });

  it('draws a ship only at the length and beam it reports, and otherwise not at all', () => {
    const sized = { ...stage(null, 0), lengthM: 300, beamM: 40 };
    expect(northExtent(hullPolygon(sized))).toBeCloseTo(300, 0);
    for (const gap of [{ lengthM: null }, { beamM: null }, { headingDeg: null }]) expect(hullPolygon({ ...sized, ...gap })).toBeNull();
  });

  it('gives a wake only to a moving ship with a heading, longer with speed', () => {
    expect(wakeLine(stage(0, 0))).toBeNull();
    expect(wakeLine(stage(null, 0))).toBeNull();
    expect(wakeLine(stage(10, null))).toBeNull();
    const length = (kn: number) => {
      const [a, b] = wakeLine(stage(kn, 0))!.coordinates;
      return b![1]! - a![1]!;
    };
    expect(length(20)).toBeGreaterThan(length(5));
  });
});

describe('the ships of one view', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Six 10° cells; the source answers for the one it is asked about.
  const view = { west: 100, south: 0, east: 130, north: 20 };
  const answer = (url: string) => {
    const [w, s, e, n] = new URL(url, 'http://x').searchParams.get('bbox')!.split(',').map(Number) as [number, number, number, number];
    const id = `${Math.floor(s / 10) * 10}_${Math.floor(w / 10) * 10}`;
    const ships = [{ ...ship, mmsi: id, lon: (w + e) / 2, lat: (s + n) / 2 }];
    return { ok: true, ships, cells: [{ cell: id, bbox: [w, s, e, n], status: 'seen', ship_count: 1, truncated: false }], sources: [], fetched_at_utc: '2026-12-22T00:00:00Z' };
  };

  it('asks at most four cells and names the rest as not asked', async () => {
    const fetched = vi.fn(async (url: string) => new Response(JSON.stringify(answer(url))));
    vi.stubGlobal('fetch', fetched);
    const feed = await fetchCellShips(view);
    expect(fetched).toHaveBeenCalledTimes(4);
    expect(feed.status === 'ok' && feed.ships).toHaveLength(4);
    expect(feed.status === 'ok' && feed.cells.filter((c) => c.status === 'not_asked')).toHaveLength(2);
    expect(feed.status === 'ok' && regionCounts(view, feed).seen).toBe('part');
  });

  it('is unknown when no cell answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect(await fetchCellShips(view)).toEqual({ status: 'unknown' });
  });

  it('keeps the regional ships beside the view, and alone when the view is not answered', () => {
    const region = parseStageShips({ ok: true, fetched_at: '', vessels: [{ mmsi: '9', lat: 38, lon: 25 }] });
    const world = parseWorldShips(reply);
    const both = joinShips(region, world);
    expect(both?.status === 'ok' && both.ships.map((s) => s.mmsi).sort()).toEqual(['1', '9']);
    expect(joinShips(region, { status: 'unknown' })).toBe(region);
    // Looking at the Aegean, the regional feed covers the view even though the world cells do not.
    expect(both?.status === 'ok' && regionCounts({ west: 24, south: 36, east: 28, north: 40 }, both).seen).toBe('all');
  });
});
