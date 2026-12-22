import { describe, expect, it } from 'vitest';
import type { WorldShip, WorldShipsReply } from '../../src/contracts/worldData';
import { vesselClassIdFromHullCategory, vesselClassKeyFromId } from '../../src/contracts/ipcArrowContract';
import { joinParts, mergeVessels, readWorldReply, shipTypeLabel, viewToAsk } from '../../src/services/viewShips';

const ship = (extra: Partial<WorldShip> = {}): WorldShip => ({
  mmsi: '563000001', imo: null, name: null, lat: 1.2, lon: 103.8, sog_kn: null, cog_deg: null, heading_deg: null,
  nav_status: null, ship_type: null, length_m: null, beam_m: null, draught_m: null, destination: null,
  reported_utc: '2026-12-22T17:58:00.000Z', freshness: 'live', source_id: 'openwaters', ...extra,
});

const reply = (ships: WorldShip[], cell: Partial<WorldShipsReply['cells'][number]> = {}): WorldShipsReply => ({
  ok: true,
  ships,
  cells: [{ cell: '0_100', bbox: [100, 0, 110, 10], status: ships.length ? 'seen' : 'no_reports', ship_count: ships.length, truncated: false, ...cell }],
  sources: [{ id: 'openwaters', label: 'Open Waters AIS', url: 'https://openwaters.io/ais/', licence: 'x', observed_utc: null, fetched_utc: null, stale: false, status: 'ok', reason: null }],
  fetched_at_utc: '2026-12-22T18:00:00.000Z',
});

describe('ships of the map view', () => {
  it('asks for the view, across the date line too, and not for a whole ocean', () => {
    expect(viewToAsk({ west: 103.02, south: 1.04, east: 104.01, north: 2 })).toEqual({ west: 103, south: 1, east: 104.1, north: 2 });
    expect(viewToAsk({ west: 175, south: -5, east: 185, north: 5 })).toEqual({ west: 175, south: -5, east: -175, north: 5 });
    expect(viewToAsk({ west: -120, south: -60, east: 120, north: 80 })).toBeNull();
  });

  it('says what the source knows about the view', () => {
    expect(readWorldReply(reply([ship()])).coverage).toBe('full');
    expect(readWorldReply(reply([])).coverage).toBe('none');
    expect(readWorldReply(reply([ship()], { truncated: true })).coverage).toBe('part');
    expect(readWorldReply(reply([], { status: 'error', ship_count: null })).coverage).toBe('part');
    expect(readWorldReply({ ok: false }).coverage).toBe('unknown');
  });

  it('joins the parts of a view without hiding a gap', () => {
    const full = readWorldReply(reply([ship()]));
    const none = readWorldReply(reply([]));
    const down = readWorldReply(null);
    expect(joinParts([full, none], 0).coverage).toBe('full');
    expect(joinParts([none, none], 0).coverage).toBe('none');
    expect(joinParts([full], 2).coverage).toBe('part');
    expect(joinParts([none, down], 0).coverage).toBe('part');
    expect(joinParts([down, down], 0).coverage).toBe('unknown');
  });

  it('keeps an unsent speed and heading unknown', () => {
    const [v] = readWorldReply(reply([ship()])).vessels;
    expect(v).toMatchObject({ sog_known: false, heading_source: 'unknown', vessel_type: 'UNKNOWN', imo: '', destination: '', source_name: 'Open Waters AIS' });
  });

  it('shows a ship once, with its newest report', () => {
    const [old] = readWorldReply(reply([ship({ reported_utc: '2026-12-22T17:00:00.000Z' })])).vessels;
    const [fresh] = readWorldReply(reply([ship()])).vessels;
    expect(mergeVessels([old], [fresh])).toEqual([fresh]);
    expect(mergeVessels([fresh], [old])).toEqual([fresh]);
  });

  it('names AIS types so the map picks the right hull', () => {
    const classOf = (code: number | null) => vesselClassKeyFromId(vesselClassIdFromHullCategory(shipTypeLabel(code)));
    expect([classOf(40), classOf(52), classOf(65), classOf(74), classOf(80), classOf(30), classOf(null)]).toEqual([
      'hsc_catamaran', 'offshore_tug', 'ropax', 'cargo_general', 'tanker', 'unknown', 'unknown',
    ]);
  });
});
