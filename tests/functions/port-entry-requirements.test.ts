import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  categorizeAisType,
  categorizeShipType,
  ecaForPort,
  evaluatePortEntryRequirements,
  type PortFacts,
  type VesselFacts,
} from '../../src/domain/portEntry/requirementsEngine';
import { onRequestGet } from '../../functions/api/v1/port-entry/requirements';

const vessel = (over: Partial<VesselFacts> = {}): VesselFacts => ({
  imo: '9074729',
  name: 'Test',
  flagIso2: 'MT',
  grossTonnage: 40_000,
  lengthMeters: 200,
  buildYear: 2005,
  category: 'bulk_carrier',
  ...over,
});
const port = (over: Partial<PortFacts> = {}): PortFacts => ({
  unlocode: 'NLRTM',
  name: 'Rotterdam',
  countryIso2: 'NL',
  lat: 51.9167,
  lon: 4.5,
  ...over,
});
const byId = (items: { id: string; status: string }[], id: string) => items.find((i) => i.id === id)?.status;

describe('port-entry requirements engine', () => {
  it('applies SOLAS/MARPOL thresholds for a large cargo ship and EU rules in Rotterdam', () => {
    const { items, eca } = evaluatePortEntryRequirements({ vessel: vessel(), port: port(), today: '2026-12-10' });
    expect(byId(items, 'csscc')).toBe('required');
    expect(byId(items, 'issc')).toBe('required');
    expect(byId(items, 'pssc')).toBe('not_required');
    expect(byId(items, 'dcs-cii')).toBe('required');
    expect(byId(items, 'eu-ets')).toBe('required');
    expect(byId(items, 'eu-psc-72h')).toBe('required'); // bulk carrier older than 12 years
    expect(byId(items, 'eu-ihm')).toBe('required');
    expect(byId(items, 'us-noa')).toBeUndefined();
    expect(eca.inside).toBe(true);
    expect(eca.area).toBe('North Sea ECA');
    for (const i of items) expect(i.sourceUrl).toMatch(/^https:\/\//);
  });

  it('returns unknown with the missing field instead of guessing when GT is not on record', () => {
    const { items } = evaluatePortEntryRequirements({ vessel: vessel({ grossTonnage: null }), port: port(), today: '2026-12-10' });
    const iapp = items.find((i) => i.id === 'iapp-iee')!;
    expect(iapp.status).toBe('unknown');
    expect(iapp.missing).toContain('grossTonnage');
    expect(byId(items, 'stcw')).toBe('required');
  });

  it('keeps tonnage-only rules decided and type rules unknown when the type is unknown', () => {
    const { items } = evaluatePortEntryRequirements({ vessel: vessel({ category: 'unknown' }), port: port(), today: '2026-12-10' });
    expect(byId(items, 'iapp-iee')).toBe('required');
    expect(byId(items, 'csscc')).toBe('unknown');
    expect(byId(items, 'smc-doc')).toBe('unknown');
  });

  it('marks small ships out of scope and passenger-only items for passenger ships', () => {
    const small = evaluatePortEntryRequirements({ vessel: vessel({ grossTonnage: 250, category: 'general_cargo', lengthMeters: 30 }), port: port(), today: '2026-12-10' });
    expect(byId(small.items, 'csscc')).toBe('not_required');
    expect(byId(small.items, 'wreck')).toBe('not_required');
    expect(byId(small.items, 'load-line')).toBe('required');
    const pax = evaluatePortEntryRequirements({ vessel: vessel({ category: 'passenger' }), port: port(), today: '2026-12-10' });
    expect(byId(pax.items, 'pssc')).toBe('required');
    expect(byId(pax.items, 'athens')).toBe('required');
  });

  it('adds US federal requirements for a US port and none of the EU ones', () => {
    const { items, eca } = evaluatePortEntryRequirements({
      vessel: vessel({ category: 'oil_tanker' }),
      port: port({ unlocode: 'USHOU', name: 'Houston', countryIso2: 'US', lat: 29.75, lon: -95.35 }),
      today: '2026-12-10',
    });
    expect(byId(items, 'us-noa')).toBe('required');
    expect(byId(items, 'us-cofr')).toBe('required');
    expect(byId(items, 'clc')).toBe('conditional');
    expect(byId(items, 'eu-ets')).toBeUndefined();
    expect(eca.area).toBe('North American ECA');
  });

  it('is date-aware for ECAs that are not yet in effect', () => {
    const r = evaluatePortEntryRequirements({
      vessel: vessel(),
      port: port({ unlocode: 'IEDUB', name: 'Dublin', countryIso2: 'IE', lat: 53.35, lon: -6.25 }),
      today: '2026-12-10',
    });
    const s = r.items.find((i) => i.id === 'eca-sulphur')!;
    expect(s.status).toBe('upcoming');
    expect(s.effectiveFrom).toBe('2028-09-01');
  });

  it('places Istanbul outside the Med ECA and flags the Turkish Straits; Mersin inside', () => {
    expect(ecaForPort(port({ unlocode: 'TRIST', countryIso2: 'TR', lat: 41.0167, lon: 28.9667 })).inside).toBe(false);
    expect(ecaForPort(port({ unlocode: 'TRMER', countryIso2: 'TR', lat: 36.7167, lon: 34.6333 })).area).toBe('Mediterranean Sea ECA (SOx)');
    const r = evaluatePortEntryRequirements({ vessel: vessel(), port: port({ unlocode: 'TRIST', countryIso2: 'TR', lat: 41.0167, lon: 28.9667 }), today: '2026-12-10' });
    expect(byId(r.items, 'tr-straits')).toBe('conditional');
    expect(byId(r.items, 'eu-ets')).toBeUndefined();
  });

  it('notes a possible domestic voyage when flag and port country match', () => {
    const r = evaluatePortEntryRequirements({ vessel: vessel({ flagIso2: 'NL' }), port: port(), today: '2026-12-10' });
    expect(r.internationalVoyage).toBe(false);
    expect(r.notes.length).toBeGreaterThan(0);
  });

  it('categorizes registry and AIS types without guessing', () => {
    expect(categorizeShipType('cruise ship')).toBe('passenger');
    expect(categorizeShipType('container ship')).toBe('container');
    expect(categorizeShipType('crude oil tanker')).toBe('oil_tanker');
    expect(categorizeShipType('tanker')).toBe('tanker');
    expect(categorizeShipType('ship')).toBe('unknown');
    expect(categorizeShipType(null)).toBe('unknown');
    expect(categorizeAisType(84)).toBe('tanker');
    expect(categorizeAisType(null)).toBe('unknown');
  });
});

describe('GET /api/v1/port-entry/requirements', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ctx = (qs: string, assets?: unknown) =>
    ({ request: new Request(`https://x/api/v1/port-entry/requirements?${qs}`), env: assets ? { ASSETS: assets } : {}, params: {} }) as never;

  it('rejects bad IMO and UN/LOCODE', async () => {
    expect((await onRequestGet(ctx('imo=1234568&unlocode=NLRTM'))).status).toBe(422);
    expect((await onRequestGet(ctx('imo=9074729&unlocode=XX'))).status).toBe(422);
  });

  it('answers for the port alone when no ship is chosen, without counting documents', async () => {
    const calls = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', calls);
    const res = await onRequestGet(ctx('unlocode=NLRTM'));
    const body = (await res.json()) as { ok: boolean; vessel: unknown; summary: unknown; port: { authority: { name: string } | null; pscRegime: { name: string } | null } };
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, vessel: null, summary: null });
    expect(body.port.authority?.name).toBeTruthy();
    expect(body.port.pscRegime?.name).toBeTruthy();
    expect(calls).not.toHaveBeenCalled();
    expect((await onRequestGet(ctx('imo=&unlocode=NLRTM'))).status).toBe(422);
  });

  it('returns null facts and unknown requirements when no registry knows the ship; manual values are tagged', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 }));
    const assets = {
      fetch: async () =>
        new Response(JSON.stringify({ ports: [{ unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.9167, lon: 4.5 }] }), {
          headers: { 'content-type': 'application/json' },
        }),
    };
    const res = await onRequestGet(ctx('imo=9074729&unlocode=NLRTM&gt=30000', assets));
    const body = (await res.json()) as {
      ok: boolean;
      vessel: { name: { value: unknown }; grossTonnage: { value: number; source: string }; category: { value: unknown } };
      port: { name: string; authority: { name: string } | null };
      requirements: Array<{ id: string; status: string }>;
    };
    expect(body.ok).toBe(true);
    expect(body.vessel.name.value).toBeNull();
    expect(body.vessel.category.value).toBeNull();
    expect(body.vessel.grossTonnage).toEqual({ value: 30000, source: 'manual' });
    expect(body.port.name).toBe('Rotterdam');
    expect(body.port.authority?.name).toMatch(/Inspectorate/);
    expect(body.requirements.find((r) => r.id === 'iapp-iee')?.status).toBe('required');
    expect(body.requirements.find((r) => r.id === 'csscc')?.status).toBe('unknown');
  });
});
