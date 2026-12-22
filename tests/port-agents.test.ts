import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { firmKey, officeCell, officeCellsAround, officeRole, type Office } from '../src/domain/agents/officeRules';
import { refreshAgencyOffices, refusePack } from '../scripts/refresh-agency-offices.mjs';
import { filterAgents, mergeAgents, parseMappedOffices, parseWorking } from '../src/screens/port/portAgents';

const role = (name: string, kind: string | null = 'freight_and_cargo_service', country: string | null = null) => officeRole({ name, kind, country });
const MERSIN = { unlocode: 'TRMER', name: 'Mersin', country: 'TR', lat: 36.8, lon: 34.6333 };

describe('which listings are shipping offices', () => {
  it('knows a ship agency by its name in many languages, whatever its category says', () => {
    for (const name of ['KLC Gemi Acenteligi', 'Corten Gemi Acenteliği', 'Holland Hellenic Shipping Agencies', 'Agência Marítima Sanvictor', 'Consignataria La 28', 'Agence Maritime Delpierre', 'Rehder Schiffsmakler', 'Морское агентство Юг', 'Ναυτικό Πρακτορείο Πειραιά', '上海船舶代理有限公司']) {
      expect(role(name, 'party_and_event_planning'), name).toBe('agent');
    }
  });
  it('tells shipping companies and suppliers from agencies', () => {
    expect(role('Panama Denizcilik', 'professional_service')).toBe('maritime');
    expect(role('Gimaş Ship Supply & Services', 'storage_facility')).toBe('supply');
    expect(role('Avalon Ship Chandlers')).toBe('supply');
  });
  it('leaves out parcel counters, schools, restaurants and boat shops', () => {
    expect(role('UPS Authorized Shipping Outlet', 'shipping_center', 'US')).toBeNull();
    expect(role('Mailbox Shipping & More', 'shipping_center', 'US')).toBeNull();
    expect(role('Speedy Car Shipping', 'automotive_service', 'US')).toBeNull();
    expect(role('Denizcilik Meslek Yüksekokulu', 'college_university', 'TR')).toBeNull();
    expect(role('Nhà Hàng Hải Sản San Hô Đỏ', 'restaurant', 'VN')).toBeNull();
    expect(role('Nautica', 'clothing_store', 'TR')).toBeNull();
  });
  it('gives one firm one key under its different spellings', () => {
    expect(firmKey('MSC Gemi Acenteliği A.Ş.')).toBe(firmKey('Msc GEMİ ACENTELİĞİ'));
    expect(firmKey('Unimar Agenciamentos Marítimos Ltda.')).toBe(firmKey('UNIMAR AGENCIAMENTOS MARITIMOS LTDA'));
    expect(firmKey('Nata Gemi Acenteligi')).not.toBe(firmKey('Berk Gemi Acenteligi'));
  });
  it('finds the files around a port, also across a file border and the date line', () => {
    expect(officeCell(36.8, 34.63)).toBe('35_30');
    expect(officeCellsAround(36.8, 34.9, 30).sort()).toEqual(['35_30', '35_35']);
    expect(officeCellsAround(-18, 179.95, 30).sort()).toEqual(['-20_-180', '-20_175']);
  });
});

describe('the shipped list', () => {
  const dir = 'public/data/agency-offices';
  const index = JSON.parse(fs.readFileSync(`${dir}/index.json`, 'utf8')) as { release: string; offices: number; cells: string[] };
  it('is complete, dated and covers every inhabited continent', () => {
    const all = index.cells.flatMap((c) => JSON.parse(fs.readFileSync(`${dir}/${c}.json`, 'utf8')) as Office[]);
    expect(all).toHaveLength(index.offices);
    expect(new Set(all.map((o) => o.id)).size).toBe(all.length);
    expect(index.release).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    const near = (la: number, lo: number) => all.filter((o) => Math.abs(o.lat - la) < 0.4 && Math.abs(o.lon - lo) < 0.4).length;
    for (const [port, la, lo] of [['Mersin', 36.8, 34.6], ['Piraeus', 37.94, 23.64], ['Singapore', 1.28, 103.85], ['Santos', -23.95, -46.33], ['Durban', -29.87, 31.03], ['Sydney', -33.86, 151.2], ['New York', 40.7, -74]] as const) {
      expect(near(la, lo), port).toBeGreaterThan(5);
    }
    expect(all.every((o) => !o.web || /^https?:/i.test(o.web))).toBe(true);
  });
});

const lineup = (calls: unknown[], source: Record<string, unknown> = { ok: true, has_config: true }) => ({ ok: true, fetched_at: '2026-12-22T22:00:00Z', lineup_calls: calls, sources: [{ id: 'PORT_LINEUP_EXTRACTOR', ...source }] });
const call = (agentName: string, vesselName: string, more: Record<string, unknown> = {}) => ({ agentName, vesselName, imo: null, mmsi: null, operatorName: null, etaUtc: null, terminal: null, sourceUrl: 'https://port.example/list', ...more });

describe('who works for whom', () => {
  it('groups the port’s own ship list by agent, with the firms and ships behind it', () => {
    const working = parseWorking(lineup([
      call('KLC Gemi Acenteliği A.Ş.', 'MSC VALA II', { mmsi: '255806257', operatorName: 'MSC' }),
      call('KLC GEMI ACENTELIGI AS', 'NORDIC ISTRIA', { operatorName: 'Nordic Lines' }),
      call('KLC GEMI ACENTELIGI AS', 'NORDIC ISTRIA', { operatorName: 'Nordic Lines' }),
      call('Finnlines', 'FINNECO III', { operatorName: 'Finnlines' }),
    ]));
    expect(working?.published).toBe(true);
    const [klc, finn] = mergeAgents(MERSIN, working, [], []);
    expect(klc.name).toBe('KLC Gemi Acenteliği A.Ş.');
    expect(klc.ships.map((s) => s.name)).toEqual(['MSC VALA II', 'NORDIC ISTRIA']);
    expect(klc.firms).toEqual(['MSC', 'Nordic Lines']);
    expect(finn.firms).toEqual([]);
  });
  it('tells a port that publishes no list from a list that did not answer', () => {
    expect(parseWorking(lineup([], { ok: false, has_config: false }))?.published).toBe(false);
    expect(parseWorking(lineup([], { ok: false, has_config: true }))).toBeNull();
    expect(parseWorking(null)).toBeNull();
  });
  it('joins a working agent with its office and keeps small offices the ship list never names', () => {
    const office = (id: string, name: string, lat: number, more: Partial<Office> = {}): Office => ({ id, name, role: 'agent', lat, lon: 34.63, seen: '2026-12-07', ...more });
    const agents = mergeAgents(
      MERSIN,
      parseWorking(lineup([call('KLC Gemi Acenteliği A.Ş.', 'MSC VALA II')])),
      [office('1', 'Klc Gemi Acenteligi', 36.81, { tel: '+90 324' }), office('2', 'Berk Gemi Acenteligi', 36.79), office('3', 'Far Gemi Acenteliği', 37.9), office('4', 'Ala Shipping', 36.8, { role: 'maritime' })],
      [office('5', 'BERK GEMİ ACENTELİĞİ LTD. ŞTİ.', 36.79, { web: 'https://berk.example/' })]
    );
    expect(agents.map((a) => a.name)).toEqual(['KLC Gemi Acenteliği A.Ş.', 'Berk Gemi Acenteligi', 'Ala Shipping']);
    expect(agents[0]).toMatchObject({ tel: '+90 324' });
    expect(agents[1]).toMatchObject({ web: 'https://berk.example/', ships: [] });
    expect(agents[0].nm).toBeLessThan(2);
  });
  it('does not take the port’s name in a firm’s name for another firm', () => {
    const helsinki = { ...MERSIN, unlocode: 'FIHEL', name: 'Helsingfors (Helsinki)' };
    const agents = mergeAgents(helsinki, parseWorking(lineup([call('Viking Line Abp / Helsinki', 'GABRIELLA', { operatorName: 'Viking Line Abp' }), call('Viking Line Abp', 'VIKING XPRS')])), []);
    expect(agents).toHaveLength(1);
    expect(agents[0].ships).toHaveLength(2);
    expect(agents[0].firms).toEqual([]);
  });
  it('finds an agent by a ship or a firm it works for', () => {
    const agents = mergeAgents(MERSIN, parseWorking(lineup([call('KLC', 'MSC VALA II', { operatorName: 'Nordic Lines' }), call('Berk', 'ELBMOON')])), [], []);
    expect(filterAgents(agents, 'all', 'nordic').map((a) => a.name)).toEqual(['KLC']);
    expect(filterAgents(agents, 'all', 'elbmoon').map((a) => a.name)).toEqual(['Berk']);
  });
  it('takes only offices at the port from the map and national registers', () => {
    const item = { agency_id: 'a', legal_name: 'Deniz Acente', lat: 36.8, lon: 34.6, in_port_area: true, registry_sources: ['OPENSTREETMAP_OVERPASS_30KM'], website_url: 'javascript:alert(1)', verified_at_utc: '2026-12-22T10:00:00Z', activity_label: 'office=shipping_agent' };
    const offices = parseMappedOffices({ items: [item, { ...item, agency_id: 'b', registry_sources: ['GLEIF_LEI_API_V1'] }, { ...item, agency_id: 'c', lat: null }] });
    expect(offices).toHaveLength(1);
    expect(offices?.[0].web).toBeUndefined();
    expect(offices?.[0].role).toBe('agent');
  });
});

describe('the monthly refresh', () => {
  const current = { release: '2026-12-16.0', offices: 2 };
  const pack = (release: string, offices: unknown[], cells = ['35_30']) => ({ index: { release, offices: offices.length, cells }, cells: { '35_30': offices } });
  it('takes a newer full list and refuses an older, thin or broken one', () => {
    expect(refusePack(pack('2027-01-20.0', [{}, {}]), current)).toBeNull();
    expect(refusePack(pack('2026-12-16.0', [{}, {}]), current)).toContain('as new');
    expect(refusePack(pack('2027-01-20.0', [{}]), current)).toContain('1 offices');
    expect(refusePack(pack('2027-01-20.0', [{}, {}], ['0_0']), current)).toContain('index');
    expect(refusePack({ index: { release: '2027-01-20.0', offices: 2, cells: ['../x'] }, cells: { '../x': [{}, {}] } }, current)).toContain('index');
    expect(refusePack('<html>', current)).toContain('not an office list');
  });
  it('keeps the list in the repository when the download fails', async () => {
    const before = fs.readFileSync('public/data/agency-offices/index.json', 'utf8');
    expect(await refreshAgencyOffices('.', async () => new Response('', { status: 404 }))).toContain('kept');
    expect(fs.readFileSync('public/data/agency-offices/index.json', 'utf8')).toBe(before);
  });
});
