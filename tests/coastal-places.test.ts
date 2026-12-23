import { describe, expect, it } from 'vitest';
import { cellsWithin, fromRow, nearestAgents, placeKind, saysItIsShore, searchFile, searchWords, toRow } from '../src/domain/coast/coastalPlaces';
import { abroad, agentsAtBerth, waterfront } from '../src/screens/port/portCoast';
import type { PortAgent } from '../src/screens/port/portAgents';
import { refuseCoastPack } from '../scripts/refresh-coastal-places.mjs';

const at = { lat: 36.7, lon: 28.05 };
const kind = (name: string, rest: object = {}) => placeKind({ ...at, name, kind: 'industrial', ...rest });

describe('coastal places', () => {
  it('knows what a place is from its name and tags', () => {
    expect(placeKind({ ...at, name: 'Bozburun İskelesi', kind: 'pier' })).toBe('pier');
    expect(placeKind({ ...at, name: 'Shimanzi Oil Terminal', kind: 'pier' })).toBe('terminal');
    expect(placeKind({ ...at, name: 'Likoni Ferry', kind: 'ferry_terminal' })).toBe('ferry');
    expect(kind('Tuzla Tersanesi')).toBe('shipyard');
    expect(kind('Astillero Río Santiago')).toBe('shipyard');
    expect(kind('Port Klang')).toBe('port');
    expect(kind('上港汽车滚装码头')).toBe('terminal');
    expect(kind('ميناء القراطن')).toBe('port');
    expect(kind('Anything', { use: 'port' })).toBe('port');
  });

  it('tells a passenger, cruise or fishing harbour from a marina, though the map draws both alike', () => {
    for (const name of ['Επιβατικός Λιμένας Πειραιά', 'Λιμένας Κρουαζιέρας Πειραιά', 'Karataş Balıkçı Barınağı']) expect(placeKind({ ...at, name, kind: 'marina' })).toBe('port');
    for (const name of ['Μαρίνα Ζέας', 'Mersin Marina', 'Yat Limanı']) expect(placeKind({ ...at, name, kind: 'marina' })).toBe('marina');
  });

  it('trusts a directory entry only when its name speaks of the shore', () => {
    for (const name of ['Port Bozburun', 'Karaköy İskelesi', 'Μαρίνα Ζέας', 'Marina di Portofino']) expect(saysItIsShore(name)).toBe(true);
    for (const name of ['Pacific World', 'Sunset Events']) expect(saysItIsShore(name)).toBe(false);
  });

  it('leaves out what no vessel calls at', () => {
    for (const name of ['Transports Gaye', 'CrossTimbers Exports', 'City Airport Cargo Terminal', 'Rail Terminal West II', 'Highland Bus Terminal']) expect(kind(name)).toBeNull();
    for (const name of ['Foxtrot', 'C Dock', 'A12', 'Private pier']) expect(placeKind({ ...at, name, kind: 'pier' })).toBeNull();
    expect(placeKind({ ...at, kind: 'pier' })).toBeNull();
  });

  it('survives the trip through its file', () => {
    const p = { name: 'Martı Marina', kind: 'marina' as const, lat: 36.77, lon: 28.09, tel: '+90' };
    expect(fromRow(JSON.parse(JSON.stringify(toRow(p))))).toEqual(p);
    expect(fromRow(['x', 99, 1, 2])).toBeNull();
    expect(fromRow(['x', 1, 1, 2, null, 'javascript:alert(1)'])).toEqual({ name: 'x', kind: 'shipyard', lat: 1, lon: 2 });
  });

  it('is looked up by its telling words, in any script', () => {
    expect(searchWords('Bozburun İskelesi')).toEqual(['bozburun']);
    expect(searchWords('Marina')).toEqual(['marina']);
    expect(searchFile('bozburun')).toBe('bo');
    expect(searchFile('码头')).toBe('u7801u5934');
  });

  it('finds the files around a place, across the date line too', () => {
    const known = ['35_25', '35_30', '-20_175', '-20_-180', '0_0'];
    expect(cellsWithin(known, at, 60)).toEqual(['35_25']);
    expect(cellsWithin(known, { lat: -17, lon: 179.9 }, 60)).toEqual(['-20_175', '-20_-180']);
    expect(cellsWithin(known, at, 11_000)).toHaveLength(5);
  });

  it('lists only ship agencies, the nearest first, a weak listing behind a sure one as near', () => {
    const o = (id: string, lon: number, role: 'agent' | 'maritime' = 'agent', unsure?: true) => ({ id, lat: 36.7, lon, role, ...(unsure ? { unsure } : {}) });
    const near = nearestAgents([o('far', 29), o('firm', 28.06, 'maritime'), o('weak', 28.1, 'agent', true), o('near', 28.12)], at, 3);
    expect(near.map((a) => a.id)).toEqual(['near', 'weak', 'far']);
    expect(near[0]!.nm).toBeCloseTo(3.4, 0);
  });

  it('refuses a thin, old or foreign pack', () => {
    const pack = (index: object, files: object = { '35_25.json': '[\n["a",1,1,1]\n]\n' }) => ({ index: { release: '2027-01-20.0', places: 100, cells: ['35_25'], ...index }, files });
    const now = { release: '2026-12-16.0', places: 100 };
    expect(refuseCoastPack(pack({}), now)).toBeNull();
    expect(refuseCoastPack(pack({ places: 20 }), now)).toMatch(/20/);
    expect(refuseCoastPack(pack({ release: '2026-12-16.0' }), now)).toMatch(/as new/);
    expect(refuseCoastPack(pack({}, { '../x.json': '[\n[' }), now)).toMatch(/file/);
    expect(refuseCoastPack({}, now)).toMatch(/not a list/);
  });
});

describe('a facility on the port page', () => {
  const place = (name: string, type: 'port' | 'marina' | 'terminal', lat: number, lon: number, nm: number) => ({ name, kind: type, lat, lon, nm });
  it('puts the view on the working waterfront, never between two shores', () => {
    const [a, b, c] = [place('A', 'terminal', 36.79, 34.63, 1), place('B', 'port', 36.8, 34.65, 1), place('C', 'terminal', 36.81, 34.66, 2)];
    expect(waterfront(at, [a, b, c, place('M', 'marina', 36.7, 34.5, 7)])).toEqual({ lat: 36.8, lon: 34.65 });
    expect(waterfront(at, null)).toEqual(at);
    expect(waterfront(at, [])).toEqual(at);
  });
  it('names an agent as working there only when the port list puts its ship at that berth', () => {
    const agent = (id: string, berth: string | null) => ({ id, name: id, ships: [{ name: 'ELBMOON', berth }] }) as unknown as PortAgent;
    const found = agentsAtBerth({ name: 'Tecon Santos Terminal', kind: 'terminal', ...at }, [agent('here', 'TECON SANTOS 2'), agent('elsewhere', 'SABOO'), agent('unknown', null)]);
    expect(found.map((f) => f.agent.id)).toEqual(['here']);
  });
  it('says so when the nearest agent sits in another country', () => {
    expect(abroad({ country: 'GR' }, 'TR', 'en')).toBe('Greece');
    expect(abroad({ country: 'TR' }, 'TR', 'en')).toBeNull();
    expect(abroad({}, 'TR', 'en')).toBeNull();
  });
});
