// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { parsePhotoNoteAnswer, PHOTO_NOTE_MODEL } from '../../functions/api/v1/company/_photo_note_agent';
import { PhotoNoteDraftReplySchema, PhotoNoteReplySchema } from '../../src/contracts/photoNote';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

function client(env: Record<string, unknown>) {
  let cookie = '';
  return async (method: string, p: string, body?: unknown) => {
    const isBin = body instanceof Uint8Array;
    const req = new Request(ORIGIN + p, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body !== undefined && !isBin ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : isBin ? (body as BodyInit) : JSON.stringify(body),
    });
    const res = (await handleCompanyApi(req, env as never, p.split('?')[0]))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: (await res.json()) as any };
  };
}

async function setup(env: Record<string, unknown>) {
  const owner = client(env);
  await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Ege Denizcilik A.Ş.' })).body.company.id as string;
  const sid = (await owner('POST', `/api/v1/companies/${cid}/ships`, { imo: '9074729', name: 'EGE KARA' })).body.ship.id as string;
  const pid = (await owner('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=starboard`, JPEG)).body.photo_id as string;
  return { owner, cid, sid, pid, base: `/api/v1/companies/${cid}/ships/${sid}/photos/${pid}` };
}

describe('Prompt 27 A.8: damage or rust note from a ship photo', () => {
  it('reads the model answer only when it has a known kind and a note', () => {
    expect(parsePhotoNoteAnswer({ response: '{"kind":"rust","note":"Pas, sancak baş omuzluk."}' })).toEqual({ kind: 'rust', note: 'Pas, sancak baş omuzluk.' });
    expect(parsePhotoNoteAnswer({ choices: [{ message: { content: 'x {"kind":"damage and rust","note":"Dent and rust."}' } }] })).toEqual({ kind: 'damage_and_rust', note: 'Dent and rust.' });
    expect(parsePhotoNoteAnswer({ response: '{"kind":"crack","note":"?"}' })).toBeNull();
    expect(parsePhotoNoteAnswer({ response: '{"kind":"rust","note":""}' })).toBeNull();
    expect(parsePhotoNoteAnswer('no json here')).toBeNull();
  });

  it('drafts with Gemma 4 but stores nothing until a member confirms the note', async () => {
    const calls: Array<{ model: string; input: any }> = [];
    const AI = {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input });
        return { response: '{"kind":"rust","note":"Rust streaks under the starboard anchor pocket."}' };
      },
    };
    const env = { DB: createD1(), SHIP_PHOTOS: createKv(), AI };
    const { owner, base } = await setup(env);

    expect((await owner('GET', `${base}/note`)).body.note).toBeNull();
    expect((await owner('POST', `${base}/note-draft`, { locale: 'en', image: 'not-an-image' })).status).toBe(400);

    const draft = await owner('POST', `${base}/note-draft`, { locale: 'tr', image: DATA_URL });
    expect(draft.status).toBe(200);
    expect(PhotoNoteDraftReplySchema.parse(draft.body)).toMatchObject({ draft: { kind: 'rust' }, model: PHOTO_NOTE_MODEL, stored: false });
    expect(calls[0].model).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(JSON.stringify(calls[0].input)).toContain('Turkish');
    expect((await owner('GET', `${base}/note`)).body.note).toBeNull();

    expect((await owner('PUT', `${base}/note`, { kind: 'crack', note: 'x' })).status).toBe(422);
    expect((await owner('PUT', `${base}/note`, { kind: 'rust', note: '   ' })).status).toBe(422);
    const saved = await owner('PUT', `${base}/note`, { kind: 'rust', note: 'Rust under the starboard anchor pocket, about 1 m.', drafted_by_model: PHOTO_NOTE_MODEL });
    expect(saved.status).toBe(200);
    const note = PhotoNoteReplySchema.parse(saved.body).note!;
    expect(note).toMatchObject({ kind: 'rust', drafted_by_model: PHOTO_NOTE_MODEL, confirmed_by_name: 'Owner One' });
    expect((await owner('GET', `${base}/note`)).body.note.note).toBe('Rust under the starboard anchor pocket, about 1 m.');
  });

  it('hides the note from non-members (404, as for every company route) and answers 503 without the AI binding', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const { owner, base } = await setup(env);
    expect((await owner('POST', `${base}/note-draft`, { locale: 'en', image: DATA_URL })).status).toBe(503);
    const outsider = client(env);
    await outsider('POST', '/api/v1/auth/register', { email: 'out@x.dev', password: 'correct horse battery', display_name: 'Out' });
    expect((await outsider('GET', `${base}/note`)).status).toBe(404);
    expect((await outsider('PUT', `${base}/note`, { kind: 'none', note: 'x' })).status).toBe(404);
  });

  it('removes the note with the photo', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const { owner, cid, sid, pid, base } = await setup(env);
    await owner('PUT', `${base}/note`, { kind: 'damage', note: 'Dent on the bulwark.' });
    expect((await owner('DELETE', `/api/v1/companies/${cid}/ships/${sid}/photos/${pid}`)).status).toBe(200);
    const db = env.DB as any;
    const row = await db.prepare('SELECT COUNT(*) AS n FROM ship_photo_notes').first();
    expect(Number(row.n)).toBe(0);
  });
});
