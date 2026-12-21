// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { ActivityReplySchema, ShipMessagesReplySchema, ShipTasksReplySchema } from '../../src/contracts/shipCollab';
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
  const crew = client(env);
  const outsider = client(env);
  await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Ege Denizcilik A.Ş.' })).body.company.id as string;
  const sid = (await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'EGE KARA' })).body.ship.id as string;
  const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: 'Kaptan' });
  const crewReg = await crew('POST', '/api/v1/auth/register', { email: 'crew@x.dev', password: 'crew password long', display_name: 'Crew Two' });
  await crew('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
  await outsider('POST', '/api/v1/auth/register', { email: 'out@x.dev', password: 'outsider password', display_name: 'Out' });
  return { env, owner, crew, outsider, cid, sid, crewId: crewReg.body.user.id as string, base: `/api/v1/companies/${cid}/ships/${sid}` };
}

describe('Prompt 27 A.9: ship chat, tasks and activity feed', () => {
  it('members chat on a ship; only the author or an admin deletes a message; outsiders see nothing', async () => {
    const { owner, crew, outsider, base } = await setup();
    expect((await crew('POST', `${base}/messages`, { body: '   ' })).status).toBe(422);
    const posted = await crew('POST', `${base}/messages`, { body: 'Ballast pump 2 is noisy again.' });
    expect(posted.status).toBe(201);
    const msgs = ShipMessagesReplySchema.parse(posted.body).messages;
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ author_name: 'Crew Two', body: 'Ballast pump 2 is noisy again.' });
    await owner('POST', `${base}/messages`, { body: 'Noted, I will ask the chief.' });
    const list = ShipMessagesReplySchema.parse((await owner('GET', `${base}/messages`)).body).messages;
    expect(list.map((m) => m.body)).toEqual(['Ballast pump 2 is noisy again.', 'Noted, I will ask the chief.']);

    const ownersMsg = list[1].id;
    expect((await crew('DELETE', `${base}/messages/${ownersMsg}`)).status).toBe(403);
    expect((await owner('DELETE', `${base}/messages/${list[0].id}`)).status).toBe(200);

    expect((await outsider('GET', `${base}/messages`)).status).toBe(404);
    expect((await outsider('POST', `${base}/messages`, { body: 'hi' })).status).toBe(404);
  });

  it('fleet managers assign tasks to members; the assignee can only close or reopen their own task', async () => {
    const { owner, crew, outsider, base, crewId } = await setup();
    expect((await crew('POST', `${base}/tasks`, { title: 'x' })).status).toBe(403);
    const outsiderId = (await outsider('GET', '/api/v1/auth/me')).body.user.id as string;
    expect((await owner('POST', `${base}/tasks`, { title: 'Renew SOPEP', assignee_id: outsiderId })).status).toBe(422);
    expect((await owner('POST', `${base}/tasks`, { title: 'Renew SOPEP', due_date: '21-12-2026' })).status).toBe(422);
    const created = await owner('POST', `${base}/tasks`, { title: 'Renew SOPEP', assignee_id: crewId, due_date: '2027-01-15' });
    expect(created.status).toBe(201);
    const task = ShipTasksReplySchema.parse(created.body).tasks[0];
    expect(task).toMatchObject({ title: 'Renew SOPEP', assignee_name: 'Crew Two', due_date: '2027-01-15', status: 'open' });

    expect((await crew('PATCH', `${base}/tasks/${task.id}`, { title: 'Something else' })).status).toBe(403);
    const done = await crew('PATCH', `${base}/tasks/${task.id}`, { status: 'done' });
    expect(done.status).toBe(200);
    expect(done.body.tasks[0]).toMatchObject({ status: 'done' });
    expect(done.body.tasks[0].done_at).toBeTruthy();
    expect((await owner('PATCH', `${base}/tasks/${task.id}`, {})).status).toBe(422);
    expect((await crew('DELETE', `${base}/tasks/${task.id}`)).status).toBe(403);
  });

  it('the feed shows ship work to every member but keeps invites and roles in the admin log', async () => {
    const { owner, crew, cid, sid, base } = await setup();
    await crew('POST', `${base}/messages`, { body: 'Arrived Pendik.' });
    await owner('POST', `${base}/tasks`, { title: 'Order paint' });
    const feed = ActivityReplySchema.parse((await crew('GET', `/api/v1/companies/${cid}/activity?ship=${sid}`)).body).entries;
    const actions = feed.map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['message.post', 'task.create', 'ship.create']));
    expect(actions).not.toContain('invite.create');
    expect(feed.find((e) => e.action === 'message.post')?.display_name).toBe('Crew Two');
    expect((await crew('GET', `/api/v1/companies/${cid}/audit`)).status).toBe(403);
    expect((await crew('GET', `/api/v1/companies/${cid}/activity?ship=shp_missing`)).status).toBe(404);
  });

  it('a member who leaves is taken off their open tasks; deleting the ship removes its chat and tasks', async () => {
    const { env, owner, crew, cid, base, crewId } = await setup();
    await owner('POST', `${base}/tasks`, { title: 'Check liferafts', assignee_id: crewId });
    await crew('POST', `${base}/messages`, { body: 'On it.' });
    expect((await crew('DELETE', `/api/v1/companies/${cid}/members/${crewId}`)).status).toBe(200);
    const tasks = ShipTasksReplySchema.parse((await owner('GET', `${base}/tasks`)).body).tasks;
    expect(tasks[0].assignee_id).toBeNull();
    expect((await owner('DELETE', base)).status).toBe(200);
    const db = env.DB as any;
    expect(Number((await db.prepare('SELECT COUNT(*) AS n FROM ship_messages').first()).n)).toBe(0);
    expect(Number((await db.prepare('SELECT COUNT(*) AS n FROM ship_tasks').first()).n)).toBe(0);
  });
});
