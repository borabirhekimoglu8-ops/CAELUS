// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runVaultSelfTest } from '../../src/domain/compliance/vaultSelfTest';
import { onRequest as vaultSelfTestEdge } from '../../functions/api/v1/vault/self-test';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { onRequestGet as geoByName } from '../../functions/api/geo/[name]';
import {
  fetchShipImageBytes,
  fetchTrellisFile,
  trustedTrellisFileUrl,
} from '../../functions/api/v1/fleet/image-to-3d';
import { onRequestGet as marketImg } from '../../functions/api/v1/market/img';
import {
  resolveOrMigrateEd25519DeviceKeyPair,
  type Ed25519KeyKvAdapter,
} from '../../src/data/fleetVaultStore';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

describe('1. vault self-test (fail-closed across browser & edge)', () => {
  it('passes only after every primitive really ran (and edge endpoint returns real proof)', async () => {
    const report = await runVaultSelfTest();
    expect(report.failed_steps).toEqual([]);
    expect(report).toMatchObject({
      ok: true,
      self_test_passed: true,
      ml_kem_768_fips203: true,
      x25519_hybrid: true,
      ed25519_verified: true,
      aead_verified: true,
      roundtrip_plaintext_match: true,
      mlkem768_pk_bytes: 1184,
      mlkem768_ct_bytes: 1088,
    });

    const edgeRes = await vaultSelfTestEdge({
      request: new Request(`${ORIGIN}/api/v1/vault/self-test`, { method: 'POST' }),
      env: {},
      params: {},
    });
    expect(edgeRes.status).toBe(200);
    const edgeJson = (await edgeRes.json()) as Record<string, unknown>;
    expect(edgeJson.ok).toBe(true);
    expect(edgeJson.mode).toBe('cloudflare_edge');
    expect(edgeJson.ml_kem_768_fips203).toBe(true);
    expect(edgeJson.ed25519_verified).toBe(true);
  });

  it('fails closed when KEM or WebCrypto primitives throw or return tampered secrets', async () => {
    const kemFail = await runVaultSelfTest({
      kem: {
        keygen: () => {
          throw new Error('boom');
        },
        encapsulate: () => {
          throw new Error('boom');
        },
        decapsulate: () => {
          throw new Error('boom');
        },
      },
    });
    expect(kemFail.ok).toBe(false);
    expect(kemFail.self_test_passed).toBe(false);
    expect(kemFail.ml_kem_768_fips203).toBe(false);
    expect(kemFail.failed_steps.length).toBeGreaterThan(0);

    const brokenSubtle = {
      generateKey: () => {
        throw new Error('subtle broken');
      },
      sign: () => {
        throw new Error('subtle broken');
      },
      verify: () => {
        throw new Error('subtle broken');
      },
      deriveBits: () => {
        throw new Error('subtle broken');
      },
      importKey: () => {
        throw new Error('subtle broken');
      },
      deriveKey: () => {
        throw new Error('subtle broken');
      },
      encrypt: () => {
        throw new Error('subtle broken');
      },
      decrypt: () => {
        throw new Error('subtle broken');
      },
      digest: () => {
        throw new Error('subtle broken');
      },
    } as unknown as SubtleCrypto;
    const subtleFail = await runVaultSelfTest({ subtle: brokenSubtle });
    expect(subtleFail.ok).toBe(false);
    expect(subtleFail.ed25519_verified).toBe(false);
    expect(subtleFail.x25519_hybrid).toBe(false);
    expect(subtleFail.aead_verified).toBe(false);
  });
});

async function call(
  env: Record<string, unknown>,
  method: string,
  p: string,
  body?: unknown,
  ip = '203.0.113.7',
  cookie?: string
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'CF-Connecting-IP': ip,
  };
  if (cookie) headers.Cookie = cookie;
  const req = new Request(ORIGIN + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await handleCompanyApi(req, env as never, p))!;
}

function extractSessionCookie(res: Response): string {
  const sc = res.headers.get('set-cookie') || '';
  return sc.split(';')[0] || '';
}

describe('2 & 3. company sign-in 10-attempt/15-minute lockout, registration limits & single-use invites', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('locks account for a full 15 minutes after the 10th wrong password, then unlocks and purges expired sessions', async () => {
    vi.useFakeTimers();
    const t0 = new Date('2026-12-15T10:00:00.000Z');
    vi.setSystemTime(t0);

    const db = createD1();
    const env = { DB: db, SHIP_PHOTOS: createKv() };
    const reg = await call(env, 'POST', '/api/v1/auth/register', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
      display_name: 'Captain',
    });
    expect(reg.status).toBe(201);
    const regJson = (await reg.json()) as { user: { id: string } };

    // Insert an already-expired session row to verify login cleans expired sessions
    await db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind('expired-hash-1', regJson.user.id, '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')
      .run();

    // 9 wrong passwords spread across 12 minutes -> NOT locked yet
    for (let i = 0; i < 9; i++) {
      vi.setSystemTime(new Date(t0.getTime() + i * 80_000));
      const res = await call(env, 'POST', '/api/v1/auth/login', {
        email: 'captain@x.dev',
        password: `wrong guess ${i}`,
      });
      expect(res.status).toBe(401);
    }

    // 10th wrong password at minute 12 -> returns 401 and starts a FULL 15-minute lockout
    const tLock = new Date(t0.getTime() + 12 * 60_000);
    vi.setSystemTime(tLock);
    const tenth = await call(env, 'POST', '/api/v1/auth/login', {
      email: 'captain@x.dev',
      password: 'wrong guess 9',
    });
    expect(tenth.status).toBe(401);

    // Immediate login (even with the CORRECT password) must be blocked with 429 & full 900s (15 min) Retry-After
    const blockedNow = await call(env, 'POST', '/api/v1/auth/login', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
    });
    expect(blockedNow.status).toBe(429);
    expect(Number(blockedNow.headers.get('Retry-After'))).toBe(900);

    // At +14m59s after the 10th failure -> still locked (Retry-After === 1)
    vi.setSystemTime(new Date(tLock.getTime() + 14 * 60_000 + 59_000));
    const stillBlocked = await call(env, 'POST', '/api/v1/auth/login', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
    });
    expect(stillBlocked.status).toBe(429);
    expect(Number(stillBlocked.headers.get('Retry-After'))).toBe(1);

    // At +15m01s after the 10th failure -> lockout expired, login succeeds and expired sessions are purged
    vi.setSystemTime(new Date(tLock.getTime() + 15 * 60_000 + 1_000));
    const unlocked = await call(env, 'POST', '/api/v1/auth/login', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
    });
    expect(unlocked.status).toBe(200);
    const leftoverExpired = await db
      .prepare('SELECT token_hash FROM sessions WHERE token_hash = ?')
      .bind('expired-hash-1')
      .first();
    expect(leftoverExpired).toBeNull();
  });

  it('limits new accounts from one address (10 per hour)', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    for (let i = 0; i < 10; i++) {
      const res = await call(env, 'POST', '/api/v1/auth/register', {
        email: `user${i}@x.dev`,
        password: 'long enough password',
        display_name: `User ${i}`,
      });
      expect(res.status).toBe(201);
    }
    const extra = await call(env, 'POST', '/api/v1/auth/register', {
      email: 'user10@x.dev',
      password: 'long enough password',
      display_name: 'User 10',
    });
    expect(extra.status).toBe(429);
    const other = await call(
      env,
      'POST',
      '/api/v1/auth/register',
      { email: 'other@x.dev', password: 'long enough password', display_name: 'Other' },
      '198.51.100.9'
    );
    expect(other.status).toBe(201);
  });

  it('claims an invite code atomically so only one user can join with a single-use code', async () => {
    const db = createD1();
    const env = { DB: db, SHIP_PHOTOS: createKv() };

    const ownerReg = await call(
      env,
      'POST',
      '/api/v1/auth/register',
      { email: 'owner@fleet.dev', password: 'owner strong pass', display_name: 'Owner' },
      '203.0.113.10'
    );
    expect(ownerReg.status).toBe(201);
    const ownerCookie = extractSessionCookie(ownerReg);

    const compRes = await call(
      env,
      'POST',
      '/api/v1/companies',
      { legal_name: 'Aegean Line AS', short_code: 'AEGL', home_port_unlocode: 'TRIZM' },
      '203.0.113.10',
      ownerCookie
    );
    expect(compRes.status).toBe(201);
    const compId = ((await compRes.json()) as { company: { id: string } }).company.id;

    const invRes = await call(
      env,
      'POST',
      `/api/v1/companies/${compId}/invites`,
      { role: 'viewer', note: 'single use invite' },
      '203.0.113.10',
      ownerCookie
    );
    expect(invRes.status).toBe(201);
    const inviteCode = ((await invRes.json()) as { invite: { code: string } }).invite.code;

    const u1Reg = await call(
      env,
      'POST',
      '/api/v1/auth/register',
      { email: 'mate1@fleet.dev', password: 'mate1 strong pass', display_name: 'Mate One' },
      '203.0.113.11'
    );
    const u2Reg = await call(
      env,
      'POST',
      '/api/v1/auth/register',
      { email: 'mate2@fleet.dev', password: 'mate2 strong pass', display_name: 'Mate Two' },
      '203.0.113.12'
    );
    const c1 = extractSessionCookie(u1Reg);
    const c2 = extractSessionCookie(u2Reg);

    const [a1, a2] = await Promise.all([
      call(env, 'POST', '/api/v1/invites/accept', { code: inviteCode }, '203.0.113.11', c1),
      call(env, 'POST', '/api/v1/invites/accept', { code: inviteCode }, '203.0.113.12', c2),
    ]);
    const statuses = [a1.status, a2.status].sort((x, y) => x - y);
    expect(statuses).toEqual([200, 404]);

    const { results: members } = await db
      .prepare('SELECT user_id FROM memberships WHERE company_id = ?')
      .bind(compId)
      .all();
    // Owner + exactly 1 accepted invitee = 2 total members
    expect(members.length).toBe(2);
  });
});

describe('4. geo layer lookup prototype-pollution guard', () => {
  it('rejects Object.prototype property names with 404 instead of leaking inherited properties', async () => {
    for (const badName of ['__proto__', 'constructor', 'toString', 'valueOf']) {
      const res = await geoByName({
        request: new Request(`${ORIGIN}/api/geo/${badName}`),
        env: {},
        params: { name: badName },
      });
      expect(res.status).toBe(404);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe('GEO_LAYER_NOT_FOUND');
    }
  });
});

describe('5 & 6. outbound fetch targets, TRELLIS token-stripping & market image proxy guards', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only trusts model files on the TRELLIS space origin', () => {
    expect(trustedTrellisFileUrl('https://trellis-community-trellis.hf.space/file=/tmp/a.glb')).not.toBeNull();
    expect(trustedTrellisFileUrl('/file=/tmp/a.glb')).not.toBeNull();
    expect(trustedTrellisFileUrl('https://example.com/a.glb')).toBeNull();
    expect(trustedTrellisFileUrl('http://trellis-community-trellis.hf.space/a.glb')).toBeNull();
    expect(trustedTrellisFileUrl('https://user@trellis-community-trellis.hf.space/a.glb')).toBeNull();
  });

  it('fetchTrellisFile drops Authorization header on https redirect and refuses http redirects', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        seenHeaders.push({ ...(init?.headers as Record<string, string> | undefined) });
        if (seenHeaders.length === 1) {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://cdn-lfs.hf.co/model.glb' },
          });
        }
        return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), { status: 200 });
      })
    );

    const ok = await fetchTrellisFile(
      new URL('https://trellis-community-trellis.hf.space/file=/tmp/a.glb'),
      { Authorization: 'Bearer hf_secret_token_should_stay_local', Accept: '*/*' },
      new AbortController().signal
    );
    expect(ok?.status).toBe(200);
    expect(seenHeaders.length).toBe(2);
    expect(seenHeaders[0].Authorization).toBe('Bearer hf_secret_token_should_stay_local');
    expect(seenHeaders[1].Authorization).toBeUndefined();

    // Refuse insecure http:// redirect downgrade
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://evil.example/a.glb' } }))
    );
    const blocked = await fetchTrellisFile(
      new URL('https://trellis-community-trellis.hf.space/file=/tmp/a.glb'),
      { Authorization: 'Bearer hf_secret' },
      new AbortController().signal
    );
    expect(blocked).toBeNull();
  });

  it('fetchShipImageBytes rejects a redirect that lands on a disallowed host', async () => {
    const redirected = new Response(new Uint8Array(2048), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
    Object.defineProperty(redirected, 'url', { value: 'https://evil.example.com/ship.jpg' });
    vi.stubGlobal('fetch', vi.fn(async () => redirected));

    const out = await fetchShipImageBytes('https://upload.wikimedia.org/wikipedia/commons/ship.jpg', ORIGIN);
    expect(out).toBeNull();
  });

  it('market image proxy refuses redirects to disallowed hosts/http and oversize responses (413)', async () => {
    const redirected = new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
    Object.defineProperty(redirected, 'url', { value: 'https://example.com/x.jpg' });
    vi.stubGlobal('fetch', vi.fn(async () => redirected));
    const res = await marketImg({
      request: new Request(`${ORIGIN}/api/v1/market/img?u=${encodeURIComponent('https://images.wordpress.com/x.jpg')}`),
      env: {},
    } as never);
    expect(res.status).toBe(403);

    const oversize = new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
      status: 200,
      headers: {
        'content-type': 'image/jpeg',
        'content-length': String(10 * 1024 * 1024),
      },
    });
    Object.defineProperty(oversize, 'url', { value: 'https://images.wordpress.com/big.jpg' });
    vi.stubGlobal('fetch', vi.fn(async () => oversize));
    const res413 = await marketImg({
      request: new Request(`${ORIGIN}/api/v1/market/img?u=${encodeURIComponent('https://images.wordpress.com/big.jpg')}`),
      env: {},
    } as never);
    expect(res413.status).toBe(413);
  });
});

describe('8. non-extractable WebCrypto Ed25519 device key & legacy JWK migration', () => {
  function makeMemoryKv(initial?: Record<string, unknown>): {
    kv: Ed25519KeyKvAdapter;
    map: Map<string, unknown>;
  } {
    const map = new Map<string, unknown>(Object.entries(initial ?? {}));
    return {
      map,
      kv: {
        get: async <T,>(k: string) => map.get(k) as T | undefined,
        set: async (k: string, v: unknown) => {
          map.set(k, v);
        },
        del: async (k: string) => {
          map.delete(k);
        },
      },
    };
  }

  it('generates a non-extractable Ed25519 private CryptoKey and refuses JWK export', async () => {
    const { kv, map } = makeMemoryKv();
    const pair = await resolveOrMigrateEd25519DeviceKeyPair(kv);
    expect(pair.privateKey.extractable).toBe(false);
    expect(pair.publicKeyHex).toMatch(/^[a-f0-9]{64}$/);
    await expect(crypto.subtle.exportKey('jwk', pair.privateKey)).rejects.toThrow();
    expect(map.has('ed25519_device_cryptokey_v2')).toBe(true);
    expect(map.has('ed25519_device_jwk_v1')).toBe(false);
  });

  it('migrates legacy exportable JWK to non-extractable CryptoKey and deletes the legacy slot', async () => {
    const legacyPair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const privateJwk = await crypto.subtle.exportKey('jwk', legacyPair.privateKey);
    const publicJwk = await crypto.subtle.exportKey('jwk', legacyPair.publicKey);
    const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', legacyPair.publicKey));
    const expectedPubHex = Array.from(rawPub)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const { kv, map } = makeMemoryKv({
      ed25519_device_jwk_v1: { privateJwk, publicJwk },
    });

    const migrated = await resolveOrMigrateEd25519DeviceKeyPair(kv);
    expect(migrated.privateKey.extractable).toBe(false);
    expect(migrated.publicKeyHex).toBe(expectedPubHex);
    expect(map.has('ed25519_device_cryptokey_v2')).toBe(true);
    expect(map.has('ed25519_device_jwk_v1')).toBe(false);

    const msg = new TextEncoder().encode('CAELUS_MIGRATION_CHECK');
    const sig = await crypto.subtle.sign('Ed25519', migrated.privateKey, msg);
    const valid = await crypto.subtle.verify('Ed25519', migrated.publicKey, sig, msg);
    expect(valid).toBe(true);
  });
});

describe('9. GitHub Actions workflow input injection & advisory scan guards', () => {
  it('core-eval.yml passes inputs via env (never inline in run:) and caelus-ci.yml includes advisory scans', () => {
    const root = process.cwd();
    const coreEval = fs.readFileSync(path.join(root, '.github/workflows/core-eval.yml'), 'utf8');
    expect(coreEval).toContain("CAELUS_URL: ${{ inputs.url || 'https://app.caelusmaritime.dev' }}");
    expect(coreEval).toContain('CAELUS_CORE_MODEL: ${{ inputs.model }}');
    expect(coreEval).not.toMatch(/^\s*run:.*\$\{\{\s*inputs\./m);

    const ci = fs.readFileSync(path.join(root, '.github/workflows/caelus-ci.yml'), 'utf8');
    expect(ci).toContain('check advisories');
    expect(ci).toContain('npm audit --omit=dev');
  });
});
