import { describe, expect, it } from 'vitest';
import {
  WorldCellSchema,
  WorldShipSchema,
  WorldShipsReplySchema,
  WorldSourceSchema,
  type WorldCell,
  type WorldShip,
  type WorldShipsReply,
  type WorldSource,
} from '../../src/contracts/worldData';

describe('worldData shared contract (N0)', () => {
  it('accepts a valid world ships reply with live and stale ships', () => {
    const liveShip: WorldShip = {
      mmsi: '271044123',
      imo: '9401234',
      name: 'MARMARA TRADER',
      lat: 41.015,
      lon: 28.985,
      sog_kn: 11.4,
      cog_deg: 215.5,
      heading_deg: 214,
      nav_status: 0,
      ship_type: 70,
      length_m: 148,
      beam_m: 22,
      draught_m: 7.4,
      destination: 'TRIST',
      reported_utc: '2026-12-22T00:10:00.000Z',
      freshness: 'live',
      source_id: 'openwaters',
    };

    const staleShipWithNulls: WorldShip = {
      mmsi: '244670999',
      imo: null,
      name: null,
      lat: 40.82,
      lon: 29.11,
      sog_kn: null,
      cog_deg: null,
      heading_deg: null,
      nav_status: null,
      ship_type: null,
      length_m: null,
      beam_m: null,
      draught_m: null,
      destination: null,
      reported_utc: '2026-12-21T22:30:00.000Z',
      freshness: 'stale',
      source_id: 'openwaters',
    };

    const seenCell: WorldCell = {
      cell: '40_20',
      bbox: [20, 40, 30, 50],
      status: 'seen',
      ship_count: 2,
      truncated: false,
    };

    const okSource: WorldSource = {
      id: 'openwaters',
      label: 'Open Waters AIS',
      url: 'https://ais.openwaters.io/v1/vessels',
      licence: 'Open Waters free evaluation tier',
      observed_utc: '2026-12-22T00:10:00.000Z',
      fetched_utc: '2026-12-22T00:11:00.000Z',
      stale: false,
      status: 'ok',
      reason: null,
    };

    const reply: WorldShipsReply = {
      ok: true,
      ships: [liveShip, staleShipWithNulls],
      cells: [seenCell],
      sources: [okSource],
      fetched_at_utc: '2026-12-22T00:11:00.000Z',
    };

    const parsed = WorldShipsReplySchema.safeParse(reply);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(reply);
      expect(parsed.data.ships).toHaveLength(2);
      expect(parsed.data.cells[0].ship_count).toBe(2);
      expect(parsed.data.sources[0].status).toBe('ok');
    }
  });

  it('accepts an unknown source sample and preserves unknown distinct from ok or zero', () => {
    const unknownSource: WorldSource = {
      id: 'portwatch',
      label: 'IMF PortWatch Chokepoints',
      url: 'https://portwatch.imf.org',
      licence: 'IMF non-commercial with attribution',
      observed_utc: null,
      fetched_utc: null,
      stale: false,
      status: 'unknown',
      reason: 'UPSTREAM_DOWN',
    };

    const staleSource: WorldSource = {
      id: 'openwaters',
      label: 'Open Waters AIS',
      url: 'https://ais.openwaters.io/v1/vessels',
      licence: 'Open Waters free evaluation tier',
      observed_utc: '2026-12-21T20:00:00.000Z',
      fetched_utc: '2026-12-21T20:05:00.000Z',
      stale: true,
      status: 'stale',
      reason: 'RATE_LIMITED',
    };

    const parsedSource = WorldSourceSchema.safeParse(unknownSource);
    expect(parsedSource.success).toBe(true);
    if (parsedSource.success) {
      expect(parsedSource.data.status).toBe('unknown');
      expect(parsedSource.data.observed_utc).toBeNull();
      expect(parsedSource.data.fetched_utc).toBeNull();
      expect(parsedSource.data.reason).toBe('UPSTREAM_DOWN');
    }

    const unknownReply: WorldShipsReply = {
      ok: false,
      ships: [],
      cells: [
        {
          cell: '40_20',
          bbox: [20, 40, 30, 50],
          status: 'error',
          ship_count: null,
          truncated: false,
        },
      ],
      sources: [unknownSource, staleSource],
      fetched_at_utc: '2026-12-22T00:12:00.000Z',
    };

    const parsedReply = WorldShipsReplySchema.safeParse(unknownReply);
    expect(parsedReply.success).toBe(true);
    if (parsedReply.success) {
      expect(parsedReply.data.ok).toBe(false);
      expect(parsedReply.data.sources[0].status).toBe('unknown');
      expect(parsedReply.data.sources[1].stale).toBe(true);
      expect(parsedReply.data.sources[1].reason).toBe('RATE_LIMITED');
    }
  });

  it('accepts no_reports cell with ship_count 0', () => {
    const noReportsCell: WorldCell = {
      cell: '-10_100',
      bbox: [100, -10, 110, 0],
      status: 'no_reports',
      ship_count: 0,
      truncated: false,
    };

    const parsed = WorldCellSchema.safeParse(noReportsCell);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe('no_reports');
      expect(parsed.data.ship_count).toBe(0);
      expect(parsed.data.truncated).toBe(false);
    }
  });

  it('accepts error and not_asked cells with ship_count null', () => {
    const errorCell: WorldCell = {
      cell: '50_0',
      bbox: [0, 50, 10, 60],
      status: 'error',
      ship_count: null,
      truncated: false,
    };

    const notAskedCell: WorldCell = {
      cell: '50_10',
      bbox: [10, 50, 20, 60],
      status: 'not_asked',
      ship_count: null,
      truncated: false,
    };

    const parsedError = WorldCellSchema.safeParse(errorCell);
    expect(parsedError.success).toBe(true);
    if (parsedError.success) {
      expect(parsedError.data.status).toBe('error');
      expect(parsedError.data.ship_count).toBeNull();
    }

    const parsedNotAsked = WorldCellSchema.safeParse(notAskedCell);
    expect(parsedNotAsked.success).toBe(true);
    if (parsedNotAsked.success) {
      expect(parsedNotAsked.data.status).toBe('not_asked');
      expect(parsedNotAsked.data.ship_count).toBeNull();
    }
  });

  it('rejects malformed source, ship, and cell payloads', () => {
    expect(
      WorldSourceSchema.safeParse({
        id: 'bad-url',
        label: 'Invalid Source',
        url: 'not-a-url',
        licence: 'MIT',
        observed_utc: null,
        fetched_utc: null,
        stale: false,
        status: 'unknown',
        reason: null,
      }).success
    ).toBe(false);

    expect(
      WorldSourceSchema.safeParse({
        id: 'bad-status',
        label: 'Invalid Status',
        url: 'https://example.org/feed',
        licence: 'MIT',
        observed_utc: null,
        fetched_utc: null,
        stale: false,
        status: 'degraded',
        reason: null,
      }).success
    ).toBe(false);

    expect(
      WorldShipSchema.safeParse({
        mmsi: '271000001',
        imo: null,
        name: null,
        lat: 41.0,
        lon: 29.0,
        sog_kn: null,
        cog_deg: null,
        heading_deg: null,
        nav_status: null,
        ship_type: null,
        length_m: null,
        beam_m: null,
        draught_m: null,
        destination: null,
        reported_utc: '2026-12-22T00:00:00.000Z',
        freshness: 'expired',
        source_id: 'openwaters',
      }).success
    ).toBe(false);

    expect(
      WorldCellSchema.safeParse({
        cell: '40_20',
        bbox: [20, 40, 30, 50],
        status: 'seen',
        ship_count: 1.5,
        truncated: false,
      }).success
    ).toBe(false);

    expect(
      WorldCellSchema.safeParse({
        cell: '40_20',
        bbox: [20, 40, 30],
        status: 'seen',
        ship_count: 1,
        truncated: false,
      }).success
    ).toBe(false);
  });
});
