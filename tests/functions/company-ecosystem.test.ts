// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { COMPANY_SCHEMA_SQL } from '../../functions/api/v1/company/_schema';
import { isValidImo, validateShipInput } from '../../src/domain/company/shipFields';
import type { VesselIdentityReply } from '../../src/contracts/vesselIdentity';
import { createD1, createKv } from '../helpers/d1Sqlite';
import { MembersResponseSchema, SessionResponseSchema, ShipsResponseSchema } from '../../src/contracts/companyApi';

const ORIGIN = 'https://app.caelusmaritime.dev';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

/** The official record these tests check a saved ship against: it knows the ships' names only. */
const officialNames = async (imo: number): Promise<VesselIdentityReply> => ({
  ok: true, imo, found: true, name: 'EGE KARA', mmsi: null, callSign: null, flagIso2: null, flagName: null, builder: null, buildYear: null,
  grossTonnage: null, shipClass: null, loaMm: null, beamMm: null, draftMm: null, sources: [], fetchedAtUtc: '2026-12-26T00:00:00.000Z',
});

function client(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const isBin = body instanceof Uint8Array;
    const req = new Request(ORIGIN + p, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined && !isBin ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isBin ? (body as BodyInit) : JSON.stringify(body),
    });
    const res = (await handleCompanyApi(req, env as never, p.split('?')[0], undefined, officialNames))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    const ct = res.headers.get('Content-Type') ?? '';
    return { status: res.status, body: ct.includes('json') ? ((await res.json()) as any) : new Uint8Array(await res.arrayBuffer()) };
  };
}

describe('company ecosystem API', () => {
  it('keeps the worker schema identical to the D1 migration file', () => {
    const file = fs
      .readFileSync(path.join(__dirname, '../../db/d1/0001_company_ecosystem.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(COMPANY_SCHEMA_SQL).toBe(file);
  });

  it('answers 503 when D1 is not bound, never fake data', async () => {
    const res = await handleCompanyApi(new Request(ORIGIN + '/api/v1/auth/me'), {} as never, '/api/v1/auth/me');
    expect(res!.status).toBe(503);
  });

  it('owner creates a company, enters a ship by hand, uploads photos; roles gate every write', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const owner = client(env);
    const crew = client(env);
    const outsider = client(env);

    expect((await owner('GET', '/api/v1/auth/me')).body.user).toBeNull();
    expect((await owner('POST', '/api/v1/auth/register', { email: 'o@x.dev', password: 'short', display_name: 'O' })).status).toBe(422);
    const reg = await owner('POST', '/api/v1/auth/register', { email: 'Owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
    expect(reg.status).toBe(201);
    expect((await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Dup' })).status).toBe(409);

    const created = await owner('POST', '/api/v1/companies', { legal_name: 'Ege Denizcilik A.Ş.', country_iso2: 'tr', home_port_unlocode: 'trist', brand_color: '#1e3a5f' });
    expect(created.status).toBe(201);
    const cid = created.body.company.id as string;
    expect(created.body.company.country_iso2).toBe('TR');
    expect(created.body.role).toBe('owner');

    // Manual ship entry: bad IMO rejected, good one stored with per-field sources.
    expect((await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074720', name: 'X' })).status).toBe(422);
    const ship = await owner('POST', `/api/v1/companies/${cid}/ships`, {
      imo: '9074729', name: 'EGE KARA', loa_m: '50,5', beam_m: 11.2, gross_tonnage: 950, flag_iso2: 'tr',
      field_sources: { name: 'official', loa_m: 'manual' },
    });
    expect(ship.status).toBe(201);
    const sid = ship.body.ship.id as string;
    expect(ship.body.ship.loa_m).toBe(50.5);
    expect(ship.body.ship.field_sources).toMatchObject({ name: 'official', loa_m: 'manual', beam_m: 'manual' });
    expect((await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'Dup' })).status).toBe(409);

    // Photos: only real image bytes, stored in KV, first one primary, duplicates refused.
    expect((await owner('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=starboard`, new Uint8Array([1, 2, 3]))).status).toBe(415);
    const up = await owner('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=starboard&caption=Pendik`, JPEG);
    expect(up.status).toBe(201);
    expect(up.body.photos[0]).toMatchObject({ view: 'starboard', is_primary: 1, caption: 'Pendik' });
    expect((await owner('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=port`, JPEG)).status).toBe(409);
    const img = await owner('GET', `/api/v1/companies/${cid}/ships/${sid}/photos/${up.body.photo_id}`);
    expect(Array.from(img.body as Uint8Array)).toEqual(Array.from(JPEG));

    // Invite a viewer; viewer can read but not write.
    const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: 'Kaptan' });
    expect(inv.status).toBe(201);
    await crew('POST', '/api/v1/auth/register', { email: 'crew@x.dev', password: 'another long pass', display_name: 'Crew' });
    const joined = await crew('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
    expect(joined.body.role).toBe('viewer');
    expect((await crew('POST', '/api/v1/invites/accept', { code: inv.body.invite.code })).status).toBe(404);
    expect((await crew('GET', `/api/v1/companies/${cid}/ships`)).body.ships[0]).toMatchObject({ name: 'EGE KARA', photo_count: 1 });
    expect((await crew('PATCH', `/api/v1/companies/${cid}/ships/${sid}`, { name: 'Y' })).status).toBe(403);
    expect((await crew('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer' })).status).toBe(403);

    // Promote to fleet manager: may edit ships, may not edit the company profile.
    const members = (await owner('GET', `/api/v1/companies/${cid}/members`)).body.members;
    const crewId = members.find((m: any) => m.email === 'crew@x.dev').user_id;
    expect((await owner('PATCH', `/api/v1/companies/${cid}/members/${crewId}`, { role: 'fleet_manager' })).status).toBe(200);
    expect((await crew('PATCH', `/api/v1/companies/${cid}/ships/${sid}`, { draft_m: 2.4 })).body.ship.draft_m).toBe(2.4);
    expect((await crew('PATCH', `/api/v1/companies/${cid}`, { city: 'İzmir' })).status).toBe(403);

    // The last owner cannot leave; an outsider sees nothing.
    const ownerId = members.find((m: any) => m.role === 'owner').user_id;
    expect((await owner('DELETE', `/api/v1/companies/${cid}/members/${ownerId}`)).status).toBe(409);
    await outsider('POST', '/api/v1/auth/register', { email: 'out@x.dev', password: 'outsider password', display_name: 'Out' });
    expect((await outsider('GET', `/api/v1/companies/${cid}/ships`)).status).toBe(404);

    // Cross-origin writes refused; logout ends the session.
    expect((await owner('PATCH', `/api/v1/companies/${cid}`, { city: 'x' }, { Origin: 'https://evil.example' })).status).toBe(403);
    await owner('POST', '/api/v1/auth/logout', {});
    expect((await owner('GET', `/api/v1/companies/${cid}`)).status).toBe(401);
    const back = await owner('POST', '/api/v1/auth/login', { email: 'owner@x.dev', password: 'correct horse battery' });
    expect(back.body.companies[0]).toMatchObject({ id: cid, role: 'owner', ship_count: 1 });
    expect((await owner('POST', '/api/v1/auth/login', { email: 'owner@x.dev', password: 'wrong password!' })).status).toBe(401);

    // Deleting the ship removes its photos from KV.
    expect((await owner('DELETE', `/api/v1/companies/${cid}/ships/${sid}`)).status).toBe(200);
    expect([...env.SHIP_PHOTOS.store.keys()].filter((k) => k.startsWith('ship-photo/'))).toHaveLength(0);
  });

  it('assigns ships to a team member and keeps the list honest (prompt 22.7)', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const owner = client(env);
    const crew = client(env);
    await owner('POST', '/api/v1/auth/register', { email: 'own@x.dev', password: 'correct horse battery', display_name: 'Own' });
    const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Ege Hat A.Ş.', country_iso2: 'TR' })).body.company.id as string;
    const s1 = (await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'EGE KARA' })).body.ship.id as string;
    const other = (await owner('POST', '/api/v1/companies', { legal_name: 'Başka Hat A.Ş.', country_iso2: 'TR' })).body.company.id as string;
    const foreign = (await owner('POST', `/api/v1/companies/${other}/ships`, { imo: '9074729', name: 'BAŞKA' })).body.ship.id as string;

    const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer' });
    await crew('POST', '/api/v1/auth/register', { email: 'c@x.dev', password: 'another long pass', display_name: 'Crew' });
    await crew('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
    let members = (await owner('GET', `/api/v1/companies/${cid}/members`)).body.members;
    const crewId = members.find((m: any) => m.email === 'c@x.dev').user_id as string;
    expect(members.every((m: any) => Array.isArray(m.ships) && m.ships.length === 0)).toBe(true);

    const url = `/api/v1/companies/${cid}/members/${crewId}/ships`;
    expect((await crew('PUT', url, { ship_ids: [s1] })).status).toBe(403);
    expect((await owner('PUT', url, { ship_ids: 'x' })).status).toBe(422);
    expect((await owner('PUT', url, { ship_ids: [foreign] })).body.error).toBe('SHIP_NOT_IN_COMPANY');
    expect((await owner('PUT', `/api/v1/companies/${cid}/members/nobody1/ships`, { ship_ids: [] })).status).toBe(404);

    const set = await owner('PUT', url, { ship_ids: [s1, s1] });
    expect(set.status).toBe(200);
    expect(set.body.members.find((m: any) => m.user_id === crewId).ships).toEqual([{ id: s1, name: 'EGE KARA', imo: '9074729' }]);
    members = (await crew('GET', `/api/v1/companies/${cid}/members`)).body.members;
    expect(members.find((m: any) => m.user_id === crewId).ships).toHaveLength(1);

    // Deleting the ship clears its assignments; removing the member clears the rest.
    const s2 = (await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9176187', name: 'EGE MAVİ' })).body.ship.id as string;
    await owner('PUT', url, { ship_ids: [s1, s2] });
    expect((await owner('DELETE', `/api/v1/companies/${cid}/ships/${s2}`)).status).toBe(200);
    members = (await owner('GET', `/api/v1/companies/${cid}/members`)).body.members;
    expect(members.find((m: any) => m.user_id === crewId).ships.map((x: any) => x.id)).toEqual([s1]);
    expect((await owner('DELETE', `/api/v1/companies/${cid}/members/${crewId}`)).status).toBe(200);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM ship_responsibles').first<{ n: number }>();
    expect(left?.n).toBe(0);
  });

  it('answers in the shape of the shared Zod contract (prompt 18.2)', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const owner = client(env);
    expect(SessionResponseSchema.safeParse((await owner('GET', '/api/v1/auth/me')).body).success).toBe(true);
    await owner('POST', '/api/v1/auth/register', { email: 'contract@x.dev', password: 'correct horse battery', display_name: 'Contract Owner' });
    const created = await owner('POST', '/api/v1/companies', { legal_name: 'Sözleşme A.Ş.', country_iso2: 'TR' });
    expect(created.body).toMatchObject({ ok: true });
    const cid = created.body.company.id as string;
    await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'EGE KARA', field_sources: { name: 'official' } });
    expect(SessionResponseSchema.safeParse((await owner('GET', '/api/v1/auth/me')).body).error).toBeUndefined();
    const members = (await owner('GET', `/api/v1/companies/${cid}/members`)).body;
    expect(MembersResponseSchema.safeParse(members).error).toBeUndefined();
    expect(ShipsResponseSchema.safeParse((await owner('GET', `/api/v1/companies/${cid}/ships`)).body).error).toBeUndefined();
    // The server rejects a body the contract rejects.
    const uid = members.members[0].user_id as string;
    expect((await owner('PUT', `/api/v1/companies/${cid}/members/${uid}/ships`, { ship_ids: ['x'] })).body.error).toBe('INVALID_SHIP_IDS');
  });

  it('validates ship fields', () => {
    expect(isValidImo('9074729')).toBe(true);
    expect(isValidImo('9074720')).toBe(false);
    const v = validateShipInput({ imo: 'IMO 9074729', name: 'A', mmsi: '12', build_year: 1700 }, false);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors).toEqual({ mmsi: 'INVALID_MMSI', build_year: 'OUT_OF_RANGE' });
  });
});
