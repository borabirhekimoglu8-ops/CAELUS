import { describe, expect, it } from 'vitest';
import { parseWorldShips, type StageShip } from '../../src/world/data/ships';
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
