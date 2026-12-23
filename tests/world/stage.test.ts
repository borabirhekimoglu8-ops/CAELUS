import { describe, expect, it } from 'vitest';
import { parseStageShips } from '../../src/world/data/ships';
import { createFlights } from '../../src/world/flight';
import { hullPolygon } from '../../src/world/layers/hull';

const vessel = { mmsi: '1', name: 'A', lat: 40, lon: 26, sog_knots: 0, heading_deg: 90, heading_source: 'unknown', reported_at_utc: 'x', source_name: 'S' };

describe('stage ships', () => {
  it('keeps unknown values unknown and drops rows without a usable position', () => {
    const parsed = parseStageShips({ ok: true, fetched_at: 'now', vessels: [vessel, { ...vessel, mmsi: '2', lat: 999 }, { ...vessel, mmsi: '' }] });
    expect(parsed).toMatchObject({ status: 'ok', ships: [{ mmsi: '1', sogKn: null, headingDeg: null }] });
    expect(parsed.status === 'ok' && parsed.ships).toHaveLength(1);
  });

  it('reads a failed or odd reply as unknown, not as no ships', () => {
    for (const body of [null, {}, { ok: false, vessels: [] }, { ok: true }]) expect(parseStageShips(body)).toEqual({ status: 'unknown' });
  });
});

describe('ship sizes', () => {
  const size = (extra: object) => {
    const parsed = parseStageShips({ ok: true, fetched_at: 'now', vessels: [{ ...vessel, ...extra }] });
    return parsed.status === 'ok' ? parsed.ships[0] : null;
  };

  it('reads the regional feed’s size and type, and refuses impossible ones', () => {
    expect(size({ length_m: 334, beam_m: 42, draught_m: 12.5, ship_type_code: 71 })).toMatchObject({ lengthM: 334, beamM: 42, draughtM: 12.5, shipType: 71 });
    expect(size({})).toMatchObject({ lengthM: null, beamM: null, draughtM: null, shipType: null });
    expect(size({ length_m: 1022, beam_m: 42 })).toMatchObject({ lengthM: null, beamM: 42 });
    // Swapped or mistyped: neither can be trusted.
    expect(size({ length_m: 20, beam_m: 100 })).toMatchObject({ lengthM: null, beamM: null });
  });
});

describe('hull', () => {
  it('points its bow along the heading at its own length', () => {
    const ring = hullPolygon({ lat: 0, lon: 0, headingDeg: 90, lengthM: 200, beamM: 30 })!.coordinates[0]!;
    const east = ring.map(([lon]) => lon! * 111_320);
    expect(Math.max(...east) - Math.min(...east)).toBeCloseTo(200, 0);
    expect(Math.max(...east)).toBeCloseTo(100, 0);
    expect(ring[0]).toEqual(ring.at(-1));
  });
});

describe('flights', () => {
  const planet = { lon: 0, lat: 0, zoom: 2, pitch: 0, bearing: 0 };
  const ship = { lon: 26, lat: 40, zoom: 16, pitch: 60, bearing: 50 };
  function rig() {
    let at = planet;
    let next: ((now: number) => void) | null = null;
    const flights = createFlights({ read: () => at, write: (c) => (at = c) }, (step) => ((next = step), 1), () => (next = null));
    const tick = (now: number) => {
      const step = next;
      next = null;
      step?.(now);
    };
    return { flights, tick, at: () => at, waiting: () => next !== null };
  }

  it('arrives in steps and then stops asking for frames', () => {
    const r = rig();
    r.flights.fly(ship, 100);
    r.tick(1000);
    r.tick(1050);
    expect(r.at().zoom).toBeGreaterThan(2);
    expect(r.at().zoom).toBeLessThan(16);
    r.tick(1100);
    expect(r.at()).toEqual(ship);
    expect(r.waiting()).toBe(false);
  });

  it('jumps when no time is given and replaces a flight already under way', () => {
    const r = rig();
    r.flights.fly(ship, 100);
    r.flights.fly(planet, 0);
    expect(r.waiting()).toBe(false);
    expect(r.at()).toEqual(planet);
  });
});
