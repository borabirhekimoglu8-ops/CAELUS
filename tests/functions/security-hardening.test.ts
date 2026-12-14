// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runVaultSelfTest } from '../../src/domain/compliance/vaultSelfTest';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { trustedTrellisFileUrl } from '../../functions/api/v1/fleet/image-to-3d';
import { onRequestGet as marketImg } from '../../functions/api/v1/market/img';
import { createD1, createKv } from '../helpers/d1Sqlite';

const ORIGIN = 'https://app.caelusmaritime.dev';

describe('vault self-test', () => {
  it('passes only after every primitive really ran', async () => {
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
  });

  it('fails closed when a primitive throws', async () => {
    const report = await runVaultSelfTest({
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
    expect(report.ok).toBe(false);
    expect(report.self_test_passed).toBe(false);
    expect(report.ml_kem_768_fips203).toBe(false);
    expect(report.failed_steps.length).toBeGreaterThan(0);
  });
});

async function call(env: Record<string, unknown>, method: string, p: string, body?: unknown, ip = '203.0.113.7') {
  const req = new Request(ORIGIN + p, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await handleCompanyApi(req, env as never, p))!;
}

describe('company sign-in limits', () => {
  it('stops password guessing for an account after repeated failures', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const reg = await call(env, 'POST', '/api/v1/auth/register', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
      display_name: 'Captain',
    });
    expect(reg.status).toBe(201);

    for (let i = 0; i < 10; i++) {
      const res = await call(env, 'POST', '/api/v1/auth/login', { email: 'captain@x.dev', password: `wrong guess ${i}` });
      expect(res.status).toBe(401);
    }
    const blocked = await call(env, 'POST', '/api/v1/auth/login', {
      email: 'captain@x.dev',
      password: 'correct horse battery',
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('limits new accounts from one address', async () => {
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
});

describe('outbound fetch targets', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only trusts model files on the TRELLIS space origin', () => {
    expect(trustedTrellisFileUrl('https://trellis-community-trellis.hf.space/file=/tmp/a.glb')).not.toBeNull();
    expect(trustedTrellisFileUrl('/file=/tmp/a.glb')).not.toBeNull();
    expect(trustedTrellisFileUrl('https://example.com/a.glb')).toBeNull();
    expect(trustedTrellisFileUrl('http://trellis-community-trellis.hf.space/a.glb')).toBeNull();
    expect(trustedTrellisFileUrl('https://user@trellis-community-trellis.hf.space/a.glb')).toBeNull();
  });

  it('market image proxy refuses a redirect that lands on another host', async () => {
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
  });
});
