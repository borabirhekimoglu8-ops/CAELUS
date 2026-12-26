// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { PublicPageSettingsReplySchema, PublicShowcaseReplySchema } from '../../src/contracts/publicShowcase';
import type { VesselIdentityReply } from '../../src/contracts/vesselIdentity';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

/** What the official record says of each ship; anything not listed is unknown to it. */
const RECORDS: Record<number, Partial<VesselIdentityReply>> = {
  9074729: { name: 'Ege Kara', flagIso2: 'MT', buildYear: 2005, grossTonnage: 12000, loaMm: 99_949 },
  9176187: { name: 'Other Name', flagIso2: 'TR' },
};

const lookup = vi.fn(async (imo: number): Promise<VesselIdentityReply> => {
  const nothing = {
    name: null, mmsi: null, callSign: null, flagIso2: null, flagName: null, builder: null, buildYear: null,
    grossTonnage: null, shipClass: null, loaMm: null, beamMm: null, draftMm: null,
  };
  return { ok: true, imo, found: imo in RECORDS, ...nothing, ...RECORDS[imo], sources: [], fetchedAtUtc: '2026-12-26T00:00:00.000Z' };
});

function client(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, p: string, body?: unknown) => {
    const req = new Request(ORIGIN + p, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = (await handleCompanyApi(req, env as never, p.split('?')[0], undefined, lookup))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as any, headers: res.headers };
  };
}

async function setup() {
  const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
  const owner = client(env);
  const viewer = client(env);
  const visitor = client(env);
  await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Ege Denizcilik A.Ş.' })).body.company.id as string;
  // Official name and particulars, plus a hand-typed deadweight and a hand-typed builder.
  await owner('POST', `/api/v1/companies/${cid}/ships`, {
    imo: '9074729',
    name: 'EGE KARA',
    flag_iso2: 'MT',
    build_year: 2005,
    gross_tonnage: 12000,
    builder: 'Hand Typed Yard',
    deadweight_t: 9000,
    notes: 'internal note',
    field_sources: { name: 'official', flag_iso2: 'official', build_year: 'official', gross_tonnage: 'official', builder: 'manual' },
  });
  // A ship whose name was typed by hand is never listed.
  await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9176187', name: 'UNVERIFIED', flag_iso2: 'TR', field_sources: { flag_iso2: 'official' } });
  const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: '' });
  await viewer('POST', '/api/v1/auth/register', { email: 'viewer@x.dev', password: 'viewer password long', display_name: 'Viewer' });
  await viewer('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
  return { env, owner, viewer, visitor, cid, page: `/api/v1/companies/${cid}/public-page` };
}

describe('Prompt 27 B.5 / 24.7: public verified fleet showcase', () => {
  it('is off until an admin turns it on; viewers can read but not change the settings', async () => {
    const { owner, viewer, visitor, page } = await setup();
    const initial = PublicPageSettingsReplySchema.parse((await viewer('GET', page)).body).page;
    expect(initial).toEqual({ enabled: false, slug: null, ship_fields: [], updated_at: null });
    expect((await viewer('PUT', page, { enabled: true, slug: 'ege-denizcilik', ship_fields: [] })).status).toBe(403);
    expect((await visitor('GET', page)).status).toBe(401);

    await owner('PUT', page, { enabled: false, slug: 'ege-denizcilik', ship_fields: ['flag_iso2'] });
    // A page that is off answers exactly like a page that does not exist.
    const off = await visitor('GET', '/api/v1/public/fleet/ege-denizcilik');
    const none = await visitor('GET', '/api/v1/public/fleet/no-such-company');
    expect(off.status).toBe(404);
    expect(off.body).toEqual(none.body);
  });

  it('shows only public fields with official values, never hand-typed values, notes or unverified ships', async () => {
    const { owner, visitor, page } = await setup();
    const saved = await owner('PUT', page, {
      enabled: true,
      slug: 'ege-denizcilik',
      ship_fields: ['flag_iso2', 'build_year', 'builder', 'gross_tonnage'],
    });
    expect(saved.status).toBe(200);
    const res = await visitor('GET', '/api/v1/public/fleet/ege-denizcilik');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=300');
    const s = PublicShowcaseReplySchema.parse(res.body).showcase;
    expect(s.companyName).toBe('Ege Denizcilik A.Ş.');
    expect(s.ships).toEqual([{ imo: '9074729', fields: { name: 'EGE KARA', flag_iso2: 'MT', build_year: 2005, gross_tonnage: 12000 } }]);
    expect(JSON.stringify(res.body)).not.toMatch(/Hand Typed Yard|internal note|9000|UNVERIFIED/);
    expect(s.figures).toMatchObject({ shipCount: 1, totalGrossTonnage: 12000, grossTonnageKnownFor: 1, flags: [{ iso2: 'MT', count: 1 }] });
    expect(s.lastUpdatedUtc).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Taking a field off the public list removes it from the page.
    await owner('PUT', page, { enabled: true, slug: 'ege-denizcilik', ship_fields: ['flag_iso2'] });
    const after = PublicShowcaseReplySchema.parse((await visitor('GET', '/api/v1/public/fleet/ege-denizcilik')).body).showcase;
    expect(after.ships[0].fields).toEqual({ name: 'EGE KARA', flag_iso2: 'MT' });
    expect(after.figures.totalGrossTonnage).toBeNull();
  });

  it('rejects bad addresses and an address another company already uses', async () => {
    const { owner, env, page } = await setup();
    expect((await owner('PUT', page, { enabled: true, slug: 'Ege Denizcilik', ship_fields: [] })).status).toBe(422);
    expect((await owner('PUT', page, { enabled: true, slug: 'ab', ship_fields: [] })).status).toBe(422);
    expect((await owner('PUT', page, { enabled: true, slug: 'ege', ship_fields: ['notes'] })).status).toBe(422);
    await owner('PUT', page, { enabled: true, slug: 'ege-denizcilik', ship_fields: [] });

    const other = client(env);
    await other('POST', '/api/v1/auth/register', { email: 'other@x.dev', password: 'other password long', display_name: 'Other' });
    const cid2 = (await other('POST', '/api/v1/companies', { legal_name: 'Other Shipping' })).body.company.id as string;
    const taken = await other('PUT', `/api/v1/companies/${cid2}/public-page`, { enabled: true, slug: 'ege-denizcilik', ship_fields: [] });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toBe('SLUG_TAKEN');
  });

  it('removes the public page with the company', async () => {
    const { owner, visitor, cid, page } = await setup();
    await owner('PUT', page, { enabled: true, slug: 'ege-denizcilik', ship_fields: [] });
    expect((await visitor('GET', '/api/v1/public/fleet/ege-denizcilik')).status).toBe(200);
    expect((await owner('DELETE', `/api/v1/companies/${cid}`)).status).toBe(200);
    expect((await visitor('GET', '/api/v1/public/fleet/ege-denizcilik')).status).toBe(404);
  });
});

describe('the official mark is checked on save', () => {
  it('keeps the mark only where the record says the same, and never changes the value', async () => {
    const { owner, cid } = await setup();
    const ship = await owner('POST', `/api/v1/companies/${cid}/ships`, {
      imo: '9778791',
      name: 'NOT IN THE RECORD',
      gross_tonnage: 5000,
      field_sources: { name: 'official', gross_tonnage: 'official' },
    });
    expect(ship.body.ship).toMatchObject({ name: 'NOT IN THE RECORD', gross_tonnage: 5000 });
    expect(ship.body.ship.field_sources).toMatchObject({ name: 'manual', gross_tonnage: 'manual' });
  });

  it('looks the ship up again only when a marked value is new or changed', async () => {
    const { owner, cid } = await setup();
    const ships = (await owner('GET', `/api/v1/companies/${cid}/ships`)).body.ships as Array<{ id: string; imo: string }>;
    const url = `/api/v1/companies/${cid}/ships/${ships.find((s) => s.imo === '9074729')!.id}`;
    lookup.mockClear();

    const note = await owner('PATCH', url, { notes: 'edited', field_sources: { name: 'official' } });
    expect(note.body.ship.field_sources.name).toBe('official');
    expect(lookup).not.toHaveBeenCalled();

    const changed = await owner('PATCH', url, { gross_tonnage: 99_000, loa_m: '99.95', field_sources: { gross_tonnage: 'official', loa_m: 'official' } });
    expect(changed.body.ship.field_sources).toMatchObject({ gross_tonnage: 'manual', loa_m: 'official', name: 'official' });
    expect(lookup).toHaveBeenCalledTimes(1);

    // Another IMO number is another ship: nothing carries over.
    const other = await owner('PATCH', url, { imo: '9778791' });
    expect(Object.values(other.body.ship.field_sources)).not.toContain('official');
  });

  it('drops the mark when the record cannot be read', async () => {
    const { owner, cid } = await setup();
    lookup.mockRejectedValueOnce(new Error('down'));
    const ship = await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9778791', name: 'X SHIP', field_sources: { name: 'official' } });
    expect(ship.status).toBe(201);
    expect(ship.body.ship.field_sources.name).toBe('manual');
  });
});
