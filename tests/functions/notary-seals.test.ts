// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import worker from '../../deploy/cloudflare/worker-app';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
// @ts-expect-error plain ESM script without types
import { ensureNotaryKey } from '../../scripts/notary-ensure-key.mjs';
import { handleNotaryApi } from '../../functions/api/v1/notary/router';
import { NotaryKeysReplySchema, NotarySealsReplySchema, SealReplySchema } from '../../src/domain/notary/api';
import { NOTARY_PUBLISHED_KEYS } from '../../src/domain/notary/publishedKeys';
import { buildNotaryRecord } from '../../src/domain/notary/record';
import { checkSealedFile, notaryKeyId, type NotaryPublicKey } from '../../src/domain/notary/seal';
import { createD1, createKv } from '../helpers/d1Sqlite';
import { twoSidedCase } from '../domain/notary/fixtures';

const ORIGIN = 'https://app.caelusmaritime.dev';
const NOW = Date.parse('2026-12-23T09:00:00.000Z');
const SECRET_TEXT = 'CONFIDENTIAL-CLAUSE-TEXT';

let secret = '';
let key: NotaryPublicKey;

beforeAll(async () => {
  const pair = (await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  secret = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
  const hex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
  key = { key_id: notaryKeyId(hex), public_key_hex: hex, valid_from_utc: '2026-12-22T00:00:00.000Z', valid_until_utc: null, compromised: false };
});

function client(env: Record<string, unknown>, keys: () => NotaryPublicKey[]) {
  let cookie = '';
  return async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const req = new Request(ORIGIN + p, {
      method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const res = (p.startsWith('/api/v1/notary')
      ? await handleNotaryApi(req, env as never, p, { nowMs: NOW, keys: keys() })
      : await handleCompanyApi(req, env as never, p))!;
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, text, body: text ? JSON.parse(text) : null };
  };
}

async function setup() {
  const env: Record<string, unknown> = { DB: createD1(), SHIP_PHOTOS: createKv(), CAELUS_NOTARY_SIGNING_KEY: secret };
  let keys = [key];
  const make = () => client(env, () => keys);
  const [owner, viewer, rival, stranger] = [make(), make(), make(), make()];
  await owner('POST', '/api/v1/auth/register', { email: 'owner@x.dev', password: 'correct horse battery', display_name: 'Owner One' });
  const cid = (await owner('POST', '/api/v1/companies', { legal_name: 'Synthetic Shipping' })).body.company.id as string;
  const inv = await owner('POST', `/api/v1/companies/${cid}/invites`, { role: 'viewer', note: '' });
  await viewer('POST', '/api/v1/auth/register', { email: 'viewer@x.dev', password: 'viewer password long', display_name: 'Viewer' });
  await viewer('POST', '/api/v1/invites/accept', { code: inv.body.invite.code });
  await rival('POST', '/api/v1/auth/register', { email: 'rival@x.dev', password: 'rival password long', display_name: 'Rival' });
  const rivalCid = (await rival('POST', '/api/v1/companies', { legal_name: 'Rival Shipping' })).body.company.id as string;
  return { env, owner, viewer, rival, stranger, cid, rivalCid, seals: `/api/v1/notary/companies/${cid}/seals`, setKeys: (k: NotaryPublicKey[]) => (keys = k) };
}

function request(vessel = 'SYNTHETIC ONE', corrects: string | null = null) {
  const laytime = twoSidedCase();
  laytime.clauses[0].text = SECRET_TEXT;
  const built = buildNotaryRecord({
    vessel: { name: vessel, imo: null, mmsi: null },
    port: { name: 'Synthetic port', unlocode: null, time_zone: 'Europe/Istanbul' },
    events: [],
    laytime,
    corrects_sha256: corrects,
  });
  if (!built.ok) throw new Error('fixture');
  return { record: built.record, confirmed_sha256: built.sha256 };
}

describe('notary seals', () => {
  it('seals what the person confirmed; the stored file checks out against the published key', async () => {
    const { owner, viewer, seals } = await setup();
    const made = await owner('POST', seals, request());
    expect(made.status).toBe(201);
    const { seal } = SealReplySchema.parse(made.body);
    expect(seal).toMatchObject({ vessel_name: 'SYNTHETIC ONE', key_id: key.key_id, sealed_by_name: 'Owner One', sealed_at_utc: new Date(NOW).toISOString() });
    const file = await viewer('GET', `${seals}/${seal.id}`);
    expect(await checkSealedFile(new TextEncoder().encode(file.text), [key])).toMatchObject({ status: 'valid', calculation: 'reproduced' });

    const again = SealReplySchema.parse((await owner('POST', seals, request())).body);
    expect(again).toMatchObject({ created: false, seal: { id: seal.id } });
    expect(NotarySealsReplySchema.parse((await viewer('GET', seals)).body).seals).toHaveLength(1);
  });

  it('answers another company with the same 404 as for a company that does not exist', async () => {
    const { owner, rival, stranger, viewer, seals, rivalCid } = await setup();
    const { id } = (await owner('POST', seals, request())).body.seal;
    const missing = await rival('GET', '/api/v1/notary/companies/cmp_doesnotexist/seals');
    expect(missing.status).toBe(404);
    for (const r of [await rival('GET', seals), await rival('GET', `${seals}/${id}`), await rival('POST', seals, request('OTHER'))]) {
      expect(r.status).toBe(404);
      expect(r.text).toBe(missing.text);
    }
    // Its own company id with the other company's seal id.
    expect((await rival('GET', `/api/v1/notary/companies/${rivalCid}/seals/${id}`)).body.error).toBe('SEAL_NOT_FOUND');
    expect((await rival('POST', `/api/v1/notary/companies/${rivalCid}/seals`, request('R', request().confirmed_sha256))).body.error).toBe('CORRECTED_RECORD_NOT_FOUND');
    expect((await stranger('GET', seals)).status).toBe(401);
    expect((await viewer('POST', seals, request('OTHER'))).status).toBe(403);
  });

  it('refuses a record that is not the confirmed one, is malformed or too large, and repeats none of its text', async () => {
    const { owner, seals } = await setup();
    const changed = request();
    changed.record.vessel.name = 'CHANGED AFTERWARDS';
    const broken = request() as unknown as { record: { laytime: { case: { clauses: Array<Record<string, unknown>> } } } };
    broken.record.laytime.case.clauses[0].number = 5;
    const dangling = request();
    dangling.record.laytime!.case.clauses.pop();
    const replies = [
      [await owner('POST', seals, changed), 409, 'NOT_THE_CONFIRMED_RECORD'],
      [await owner('POST', seals, broken), 422, 'INVALID_RECORD'],
      [await owner('POST', seals, dangling), 422, 'INVALID_RECORD'],
      [await owner('POST', seals, `{"record": "${SECRET_TEXT}`), 400, 'JSON_OBJECT_BODY_REQUIRED'],
      [await owner('POST', seals, 'x'.repeat(300 * 1024)), 413, 'RECORD_TOO_LARGE'],
      [await owner('POST', seals, request(), { Origin: 'https://evil.example' }), 403, 'CROSS_ORIGIN_WRITE_REJECTED'],
    ] as const;
    for (const [r, status, error] of replies) {
      expect([r.status, r.body.error]).toEqual([status, error]);
      expect(r.text).not.toContain(SECRET_TEXT);
    }
    expect((await owner('GET', seals)).body.seals).toEqual([]);
  });

  it('does not seal without a key, or with one that is unpublished, expired or leaked', async () => {
    const { env, owner, stranger, seals, setKeys } = await setup();
    const refused = async () => {
      expect((await owner('POST', seals, request())).body).toEqual({ ok: false, error: 'SEALING_NOT_AVAILABLE' });
      expect(NotaryKeysReplySchema.parse((await stranger('GET', '/api/v1/notary/keys')).body).sealing_available).toBe(false);
    };
    for (const keys of [[], [{ ...key, compromised: true }], [{ ...key, valid_until_utc: '2026-12-22T12:00:00.000Z' }]]) {
      setKeys(keys);
      await refused();
    }
    setKeys([key]);
    for (const bad of [undefined, 'not a key']) {
      env.CAELUS_NOTARY_SIGNING_KEY = bad;
      await refused();
    }
  });

  it('shows the public half of a stored key until it is published, and never the private one', async () => {
    const { stranger, setKeys } = await setup();
    const read = async () => {
      const { text, body } = await stranger('GET', '/api/v1/notary/keys');
      expect(text).not.toContain(secret);
      return NotaryKeysReplySchema.parse(body);
    };
    expect((await read()).unpublished_key).toBeNull();
    setKeys([]);
    expect(await read()).toMatchObject({
      sealing_available: false,
      unpublished_key: { key_id: key.key_id, public_key_hex: key.public_key_hex },
    });
  });

  it('publishes keys without an account or a database', async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/api/v1/notary/keys`), {} as never, { waitUntil: () => undefined } as never);
    expect(res.status).toBe(200);
    expect(NotaryKeysReplySchema.parse(await res.json()).keys).toEqual(NOTARY_PUBLISHED_KEYS);
    for (const k of NOTARY_PUBLISHED_KEYS) expect(k.key_id).toBe(notaryKeyId(k.public_key_hex));
  });

  it('removes the records with the company', async () => {
    const { env, owner, cid, seals } = await setup();
    await owner('POST', seals, request());
    expect((await owner('DELETE', `/api/v1/companies/${cid}`)).status).toBe(200);
    const left = (env.DB as ReturnType<typeof createD1>).raw.prepare('SELECT COUNT(*) AS n FROM notary_seals').get();
    expect(left).toMatchObject({ n: 0 });
  });

  it('the key generator makes a key the server can seal with, and shows only the public half', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notary-key-test-'));
    const out = path.join(tmpDir, `pub-${process.pid}.json`);
    try {
      const gen = spawnSync(process.execPath, ['scripts/notary-new-key.mjs'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      expect(gen.error).toBeUndefined();
      expect(gen.status).toBe(0);
      const priv = gen.stdout;
      expect(priv.trim().length).toBeGreaterThan(32);
      fs.writeFileSync(out, gen.stderr, 'utf8');
      const pub = JSON.parse(fs.readFileSync(out, 'utf8'));
      expect(pub.key_id).toBe(notaryKeyId(pub.public_key_hex));
      expect(JSON.stringify(pub)).not.toContain(priv);
      const { env, owner, seals, setKeys } = await setup();
      env.CAELUS_NOTARY_SIGNING_KEY = priv;
      setKeys([{ ...pub, valid_from_utc: key.valid_from_utc, valid_until_utc: null, compromised: false }]);
      expect((await owner('POST', seals, request())).status).toBe(201);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects mutation or deletion attempts on sealed records with 405', async () => {
    const { owner, seals } = await setup();
    const { id } = (await owner('POST', seals, request())).body.seal as { id: string };
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      expect((await owner(method, seals, {})).status).toBe(405);
      expect((await owner(method, `${seals}/${id}`, method === 'DELETE' ? undefined : {})).status).toBe(405);
    }
    expect((await owner('POST', '/api/v1/notary/keys', {})).status).toBe(405);
  });
});

describe('creating the signing key in the production build', () => {
  const PRODUCTION = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };
  const NEW_KEY = 'synthetic-private-key';

  /** Records the commands instead of running them. */
  function fakeRun(list: () => string, put: () => string = () => '') {
    const calls: { args: string[]; input?: string }[] = [];
    const run = (cmd: string, args: string[], input?: string) => {
      if (cmd !== 'npx') return NEW_KEY;
      calls.push({ args, input });
      return args.includes('list') ? list() : put();
    };
    return { calls, run, puts: () => calls.filter((c) => c.args.includes('put')) };
  }

  it('does nothing outside a production build of main', () => {
    const { calls, run } = fakeRun(() => '[]');
    for (const env of [{}, { WORKERS_CI: '1' }, { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'claude/x' }, { WORKERS_CI_BRANCH: 'main' }]) {
      expect(ensureNotaryKey(env, run)).toBe('not-production');
    }
    expect(calls).toEqual([]);
  });

  it('stores a new key through standard input when the Worker has none', () => {
    const { run, puts } = fakeRun(() => '[{"name":"OTHER","type":"secret_text"}]');
    expect(ensureNotaryKey(PRODUCTION, run)).toBe('created');
    expect(puts()).toHaveLength(1);
    expect(puts()[0].input).toBe(NEW_KEY);
    expect(puts()[0].args.join(' ')).not.toContain(NEW_KEY);
  });

  it('never overwrites a key, nor writes one when it cannot tell', () => {
    const fail = () => {
      throw new Error('no access');
    };
    const cases = [
      [() => '[{"name":"CAELUS_NOTARY_SIGNING_KEY","type":"secret_text"}]', 'exists'],
      [() => '{"error":"unexpected"}', 'failed'],
      [() => '[{}]', 'failed'],
      [() => 'not json', 'failed'],
      [fail, 'failed'],
    ] as const;
    for (const [list, result] of cases) {
      const { run, puts } = fakeRun(list);
      expect(ensureNotaryKey(PRODUCTION, run)).toBe(result);
      expect(puts()).toEqual([]);
    }
    expect(ensureNotaryKey(PRODUCTION, fakeRun(() => '[]', fail).run)).toBe('failed');
  });
});
