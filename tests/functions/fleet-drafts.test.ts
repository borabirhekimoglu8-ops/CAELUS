// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { FleetDraftsReplySchema, PortCallsReplySchema } from '../../src/contracts/fleetDrafts';
import { D1_MIGRATIONS, ensureD1Schema, migrationStatements } from '../../functions/api/_d1_migrate';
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
    return { status: res.status, body: (await res.json()) as any };
  };
}

async function setup() {
  const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
  const owner = client(env);
  const viewer = client(env);
  const outsider = client(env);
  await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Ege Denizcilik A.Ş.' })).body.company.id as string;
  const sid = (await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'EGE KARA' })).body.ship.id as string;
  const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: '' });
  await viewer('POST', '/api/v1/auth/register', { email: 'viewer@x.dev', password: 'viewer password long', display_name: 'Viewer' });
  await viewer('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
  await outsider('POST', '/api/v1/auth/register', { email: 'out@x.dev', password: 'outsider password', display_name: 'Out' });
  return { env, owner, viewer, outsider, cid, sid, base: `/api/v1/companies/${cid}/drafts` };
}

const CERT = (sid: string) => ({ kind: 'cert_renewal', ship_id: sid, payload: { certificate_kind: 'smc', certificate_title: null, expires_on: '2026-12-30' } });
const AGENCY = (sid: string) => ({
  kind: 'agency_request',
  ship_id: sid,
  payload: { port_unlocode: 'GRPIR', ais_destination: 'GR PIR', reported_at: '2026-12-21T10:00:00Z', source: 'openwaters' },
});

describe('Prompt 27 B.2 / 24.2: fleet draft review list', () => {
  it('stores prepared drafts once; viewers read but cannot prepare or decide; outsiders see nothing', async () => {
    const { owner, viewer, outsider, base, sid } = await setup();
    expect((await viewer('POST', base, { drafts: [CERT(sid)] })).status).toBe(403);
    const first = await owner('POST', base, { drafts: [CERT(sid), AGENCY(sid), { ...CERT('shp_notours'), ship_id: 'shp_notours' }] });
    expect(first.status).toBe(200);
    const r = FleetDraftsReplySchema.parse(first.body);
    expect(r.added).toBe(2);
    expect(r.drafts.map((d) => [d.kind, d.status, d.ship_name])).toEqual(
      expect.arrayContaining([
        ['cert_renewal', 'pending', 'EGE KARA'],
        ['agency_request', 'pending', 'EGE KARA'],
      ])
    );
    // Preparing again adds nothing while the same drafts wait.
    expect((await owner('POST', base, { drafts: [CERT(sid), AGENCY(sid)] })).body.added).toBe(0);

    const seen = FleetDraftsReplySchema.parse((await viewer('GET', base)).body).drafts;
    expect(seen).toHaveLength(2);
    expect((await viewer('POST', `${base}/${seen[0].id}/approve`, {})).status).toBe(403);
    expect((await outsider('GET', base)).status).toBe(404);
  });

  it('approving a renewal adds an open task on the ship; approving an agency request only records the decision', async () => {
    const { owner, base, sid, cid } = await setup();
    const drafts = FleetDraftsReplySchema.parse((await owner('POST', base, { drafts: [CERT(sid), AGENCY(sid)] })).body).drafts;
    const cert = drafts.find((d) => d.kind === 'cert_renewal')!;
    const agency = drafts.find((d) => d.kind === 'agency_request')!;

    expect((await owner('POST', `${base}/${cert.id}/approve`, {})).status).toBe(422);
    const approved = FleetDraftsReplySchema.parse((await owner('POST', `${base}/${cert.id}/approve`, { task_title: 'Renew SMC (ends 2026-12-30)' })).body).drafts;
    const done = approved.find((d) => d.id === cert.id)!;
    expect(done).toMatchObject({ status: 'approved', decided_by_name: 'Owner One' });
    expect(done.task_id).toMatch(/^tsk_/);
    const tasks = (await owner('GET', `/api/v1/companies/${cid}/ships/${sid}/tasks`)).body.tasks;
    expect(tasks).toEqual([expect.objectContaining({ title: 'Renew SMC (ends 2026-12-30)', due_date: '2026-12-30', status: 'open', assignee_id: null })]);

    const ag = FleetDraftsReplySchema.parse((await owner('POST', `${base}/${agency.id}/approve`, {})).body).drafts.find((d) => d.id === agency.id)!;
    expect(ag).toMatchObject({ status: 'approved', task_id: null });
    expect((await owner('POST', `${base}/${agency.id}/dismiss`, {})).status).toBe(409);
    // A decided agency request is not prepared again right away.
    expect((await owner('POST', base, { drafts: [AGENCY(sid)] })).body.added).toBe(0);
  });

  it('dismissed drafts stay dismissed, and drafts go with their ship', async () => {
    const { owner, base, sid, cid } = await setup();
    const d = FleetDraftsReplySchema.parse((await owner('POST', base, { drafts: [CERT(sid)] })).body).drafts[0];
    expect(FleetDraftsReplySchema.parse((await owner('POST', `${base}/${d.id}/dismiss`, {})).body).drafts[0].status).toBe('dismissed');
    expect((await owner('POST', base, { drafts: [CERT(sid)] })).body.added).toBe(0);
    expect((await owner('DELETE', `/api/v1/companies/${cid}/ships/${sid}`)).status).toBe(200);
    expect(FleetDraftsReplySchema.parse((await owner('GET', base)).body).drafts).toEqual([]);
  });

  it("gives a member the recorded port calls of the company's own ships only, and keeps a route proposal", async () => {
    const { env, owner, viewer, outsider, cid, sid, base } = await setup();
    await owner('PATCH', `/api/v1/companies/${cid}/ships/${sid}`, { mmsi: '271000777' });
    await ensureD1Schema(env.DB);
    const add = env.DB.raw.prepare("INSERT INTO ais_port_calls (mmsi, imo, ship_type, unlocode, arrived_utc, source) VALUES (?, ?, 60, ?, ?, 'test')");
    add.run('271000777', '9074729', 'TRIST', '2026-12-20T06:00:00Z');
    add.run('271000777', '9176187', 'TRMER', '2026-12-01T06:00:00Z'); // the same MMSI on another ship
    add.run('271000999', '9176187', 'GRPIR', '2026-12-20T06:00:00Z');
    const url = `/api/v1/companies/${cid}/port-calls`;
    expect(PortCallsReplySchema.parse((await viewer('GET', url)).body).calls).toEqual([
      { mmsi: '271000777', unlocode: 'TRIST', arrived_utc: '2026-12-20T06:00:00Z', departed_utc: null },
    ]);
    expect((await outsider('GET', url)).status).toBe(404);

    const route = {
      kind: 'route_proposal',
      ship_id: sid,
      payload: { origin_unlocode: 'TRIST', destination_unlocode: 'GRPIR', last_call_at: '2026-12-20T06:00:00Z', basis: 'own_calls', times_sailed: 2, legs_from_origin: 3 },
    };
    const kept = FleetDraftsReplySchema.parse((await owner('POST', base, { drafts: [route] })).body);
    expect(kept.drafts.map((d) => d.kind)).toEqual(['route_proposal']);
    const approved = await owner('POST', `${base}/${kept.drafts[0].id}/approve`, {});
    expect(approved.body.drafts[0]).toMatchObject({ status: 'approved', task_id: null });
  });

  it('the migration that adds route proposals keeps the drafts already stored', async () => {
    const db = createD1();
    const at = D1_MIGRATIONS.findIndex((m) => m.name === '0022_fleet_draft_routes.sql');
    for (const m of D1_MIGRATIONS.slice(0, at)) db.raw.exec(migrationStatements(m.sql).join(';\n') + ';');
    db.raw.exec('PRAGMA foreign_keys = OFF');
    db.raw.exec("INSERT INTO fleet_drafts VALUES ('drf_old1', 'cmp_1', 'shp_1', 'cert_renewal', 'k', '{}', 'pending', 'usr_1', '2026-12-22T00:00:00Z', NULL, NULL, NULL)");
    await ensureD1Schema(db);
    expect(db.raw.prepare('SELECT id, kind, status FROM fleet_drafts').all()).toEqual([{ id: 'drf_old1', kind: 'cert_renewal', status: 'pending' }]);
  });
});
