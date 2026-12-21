// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { PublicPageSettingsReplySchema, PublicShowcaseReplySchema } from '../../src/contracts/publicShowcase';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

function client(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, p: string, body?: unknown) => {
    const req = new Request(ORIGIN + p, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = (await handleCompanyApi(req, env as never, p.split('?')[0]))!;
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
