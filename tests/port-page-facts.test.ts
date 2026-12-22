import { describe, expect, it } from 'vitest';
import { nearestStrait, parseAgents, parseRequirements, parseSea, parseStraits, parseWarnings, shipsInFront } from '../src/screens/port/portLive';
import { portHeadline, seaTrend, curvePoints } from '../src/screens/port/portFacts';

const ship = (mmsi: string, lat: number, lon: number, sog: number | null) => ({
  mmsi, imo: null, name: `S${mmsi}`, lat, lon, sog_kn: sog, cog_deg: 90, heading_deg: 90, nav_status: null, ship_type: 70,
  length_m: 100, beam_m: 20, draught_m: 5, destination: null, reported_utc: '2026-12-22T22:00:00.000Z', source_id: 'openwaters', freshness: 'live',
});
const reply = (ships: unknown[], status = 'seen') => ({
  ok: true, ships, sources: [], fetched_at_utc: '2026-12-22T22:00:01.000Z',
  cells: [{ cell: '50_0', bbox: [0, 50, 10, 60], status, ship_count: null, truncated: false }],
});
const box = { west: 4, south: 51.8, east: 4.4, north: 52.1 };

describe('port page: ships in front of the port', () => {
  it('counts only ships inside the box and keeps an unknown speed apart from waiting', () => {
    const s = shipsInFront(reply([ship('1', 51.9, 4.1, 9), ship('2', 51.9, 4.2, 0), ship('3', 51.9, 4.3, null), ship('4', 55, 5, 9)]), box);
    expect(s).toMatchObject({ moving: 1, waiting: 1, unknownSpeed: 1 });
    expect(s?.ships).toHaveLength(3);
  });

  it('is unknown, not zero, when the cell of the port was not answered', () => {
    expect(shipsInFront(reply([], 'error'), box)).toBeNull();
    expect(shipsInFront(reply([], 'not_asked'), box)).toBeNull();
    expect(shipsInFront(null, box)).toBeNull();
    expect(shipsInFront(reply([], 'no_reports'), box)?.ships).toHaveLength(0);
  });
});

describe('port page: sources', () => {
  it('reads company records from the entities reply and tells verified from unverified', () => {
    const a = parseAgents({ ok: true, entities: [
      { id: 'a', kind: 'agent', name: 'Old BV in liquidatie', verdict: { verified: false }, evidence: [] },
      { id: 'b', kind: 'agent', name: 'Good Agency', verdict: { verified: true }, evidence: [{ source_url: 'https://example.org/b' }] },
      { id: 'c', kind: 'authority', name: 'Harbour Master', verdict: { verified: false }, evidence: [] },
    ] });
    expect(a?.agents.map((x) => x.name)).toEqual(['Good Agency', 'Old BV in liquidatie']);
    expect(a?.verified).toBe(1);
    expect(a?.authorities.map((x) => x.name)).toEqual(['Harbour Master']);
    expect(parseAgents({ ok: false })).toBeNull();
    expect(parseAgents({ ok: true, entities: [{ id: 'x', kind: 'agent', name: 'X', verdict: null, evidence: [{ source_url: 'javascript:alert(1)' }] }] })?.agents[0]?.url).toBeNull();
  });

  it('gives document counts only when a ship was named', () => {
    const port = { authority: { name: 'ILT', url: 'https://english.ilent.nl' }, pscRegime: { name: 'Paris MoU', url: null } };
    expect(parseRequirements({ ok: true, port, summary: null, requirements: [] })).toMatchObject({ required: null, authority: { name: 'ILT' }, psc: { name: 'Paris MoU' } });
    expect(parseRequirements({ ok: true, port, summary: { required: 12, conditional: 3 }, requirements: [] })?.required).toBe(12);
  });

  it('does not turn a silent warnings source into "no warnings"', () => {
    expect(parseWarnings(null)).toBeNull();
    expect(parseWarnings({ ok: false, count: 0, warnings: [] })).toBeNull();
    expect(parseWarnings({ ok: true, completeness: 'unknown', count: 0, warnings: [] })).toBeNull();
    expect(parseWarnings({ ok: true, completeness: 'complete', count: 0, warnings: [] })?.count).toBe(0);
  });

  it('names the strait nearest to the port, not the first in the list', () => {
    const straits = parseStraits({ ok: true, chokepoints: [
      { name: 'Suez Canal', lat: 30.6, lon: 32.3, avg7d: 40 },
      { name: 'Dover Strait', lat: 51, lon: 1.5, avg7d: 300 },
    ] });
    expect(nearestStrait(straits!, { lat: 51.95, lon: 4.13 })?.name).toBe('Dover Strait');
    expect(nearestStrait([], { lat: 0, lon: 0 })).toBeNull();
  });
});

describe('port page: words from the data', () => {
  const sea = parseSea({ ok: true, current: { timeUtc: '2026-12-22T22:00:00Z', waveHeightM: 1.1, windKn: 11 }, hourly: Array.from({ length: 36 }, (_, i) => ({ timeUtc: new Date(Date.UTC(2026, 11, 22, 22 + i)).toISOString(), waveHeightM: 1.1 + i * 0.05, windKn: 10 })) });

  it('writes ships first, then the sea', () => {
    expect(portHeadline('tr', { ships: { moving: 4, waiting: 21, unknownSpeed: 0 }, trend: 'rising' })).toBe('4 gemi yürüyor, 21 gemi duruyor. Deniz kabarıyor.');
    expect(portHeadline('en', { ships: { moving: 1, waiting: 0, unknownSpeed: 0 }, trend: null })).toBe('1 ship under way, none waiting.');
  });

  it('says unknown when the ships are unknown and "no report" when none reported', () => {
    expect(portHeadline('tr', { ships: null, trend: null })).toBe('Limanın önündeki gemiler şu an bilinmiyor.');
    expect(portHeadline('tr', { ships: { moving: 0, waiting: 0, unknownSpeed: 0 }, trend: null })).toBe('Limanın önünde konum bildiren gemi yok.');
  });

  it('compares the wave now with the wave a day later', () => {
    expect(seaTrend(sea)).toBe('rising');
    expect(seaTrend(parseSea({ ok: true, current: { waveHeightM: 1 }, hourly: [] }))).toBeNull();
  });

  it('breaks the curve where an hour has no value', () => {
    const p = curvePoints([1, null, 2, 3], 300, 100);
    expect(p).toHaveLength(2);
    expect(p[1]).toHaveLength(2);
  });
});
