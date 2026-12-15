// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createD1, createKv } from '../helpers/d1Sqlite';
import { handleCompanyApi } from '../../functions/api/v1/company/router';
import { handleShip3dApi } from '../../functions/api/v1/fleet/ship3d';
import { SHIP3D_JOBS_SCHEMA_SQL } from '../../functions/api/v1/fleet/_ship3d_schema';
import {
  clearOidcJwksCache,
  GITHUB_OIDC_ISSUER,
  SHIP3D_OIDC_AUDIENCE,
  SHIP3D_OIDC_REPOSITORY,
  verifyGitHubOidcJwt,
  type OidcVerifyOptions,
} from '../../functions/api/v1/fleet/_oidc';
import { downloadAndValidateServerShip3dGlb } from '../../src/data/ship3dQueueClient';
import { writeGlb } from '../../src/naval/gen3d/generativeGlbFit';
import { meshSideProfile } from '../../src/naval/gen3d/photoProfileCheck';
import { isKaggleConfigured, runKaggleOrchestrator } from '../../services/ship3d-kaggle/orchestrate.mjs';

const ORIGIN = 'https://app.caelusmaritime.dev';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function toB64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function createTestOidcKeypair(kid = 'caelus-test-kid-1') {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const pubJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & { kid?: string; alg?: string; use?: string };
  pubJwk.kid = kid;
  pubJwk.alg = 'RS256';
  pubJwk.use = 'sig';

  const signJwt = async (claims: Record<string, unknown>, headerOverrides: Record<string, unknown> = {}) => {
    const header = { alg: 'RS256', typ: 'JWT', kid, ...headerOverrides };
    const hSeg = toB64Url(new TextEncoder().encode(JSON.stringify(header)));
    const pSeg = toB64Url(new TextEncoder().encode(JSON.stringify(claims)));
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      pair.privateKey,
      new TextEncoder().encode(`${hSeg}.${pSeg}`)
    );
    return `${hSeg}.${pSeg}.${toB64Url(new Uint8Array(sigBuf))}`;
  };

  return { pair, jwks: { keys: [pubJwk] }, signJwt };
}

function buildSyntheticGlb(kind: 'ship' | 'tower'): Uint8Array {
  const pts: number[] = [];
  if (kind === 'ship') {
    const L = 1, B = 0.2, H = 0.25;
    for (let i = 0; i <= 50; i++) {
      const t = i / 50; // 0 stern .. 1 bow
      const half = (B / 2) * (t > 0.7 ? Math.max(0.03, (1 - t) / 0.3) : 1);
      const topH = H * (t < 0.28 ? 1.0 : 0.38);
      for (let j = 0; j <= 5; j++) {
        const y = (j / 5) * topH;
        for (const z of [-half, half]) pts.push((t - 0.5) * L, y, z);
      }
    }
  } else {
    // Tall central spire (completely different side profile from a ship with aft superstructure)
    for (let i = 0; i <= 50; i++) {
      const t = i / 50;
      const topH = Math.abs(t - 0.5) < 0.08 ? 1.0 : 0.05;
      for (let j = 0; j <= 5; j++) {
        const y = (j / 5) * topH;
        for (const z of [-0.1, 0.1]) pts.push(t - 0.5, y, z);
      }
    }
  }
  const pos = new Float32Array(pts);
  const count = pos.length / 3;
  const idx = new Uint32Array(Math.floor(count / 3) * 3).map((_, i) => i);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength);
  const mins = [Infinity, Infinity, Infinity];
  const maxs = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      mins[k] = Math.min(mins[k], pos[i * 3 + k]);
      maxs[k] = Math.max(maxs[k], pos[i * 3 + k]);
    }
  }
  return writeGlb(
    {
      asset: { version: '2.0', generator: 'caelus-test' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 } as never] }],
      buffers: [{ byteLength: bin.byteLength }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
        { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: mins, max: maxs } as never,
        { bufferView: 1, componentType: 5125, count: idx.length, type: 'SCALAR' } as never,
      ],
    },
    bin
  );
}

describe('D1 0003_ship3d_jobs schema parity', () => {
  it('keeps functions/api/v1/fleet/_ship3d_schema.ts byte-identical to db/d1/0003_ship3d_jobs.sql', () => {
    const file = fs
      .readFileSync(path.join(__dirname, '../../db/d1/0003_ship3d_jobs.sql'), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(SHIP3D_JOBS_SCHEMA_SQL.replace(/\r\n/g, '\n')).toBe(file);
  });
});

describe('GitHub Actions OIDC JWT verification (keyless worker auth)', () => {
  beforeEach(() => {
    clearOidcJwksCache();
  });

  it('verifies a valid RS256 token and caches JWKS across calls', async () => {
    const { jwks, signJwt } = await createTestOidcKeypair();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(jwks), { status: 200 }));
    const nowMs = () => 1_800_000_000_000;
    const baseClaims = {
      iss: GITHUB_OIDC_ISSUER,
      aud: SHIP3D_OIDC_AUDIENCE,
      repository: SHIP3D_OIDC_REPOSITORY,
      job_workflow_ref: `${SHIP3D_OIDC_REPOSITORY}/.github/workflows/ship3d-blender.yml@refs/heads/main`,
      exp: 1_800_000_600,
      nbf: 1_799_999_900,
    };
    const token = await signJwt(baseClaims);
    const opts: OidcVerifyOptions = { fetchImpl: fetchMock as unknown as typeof fetch, nowMs };

    const r1 = await verifyGitHubOidcJwt(token, opts);
    expect(r1.ok).toBe(true);
    const r2 = await verifyGitHubOidcJwt(token, opts);
    expect(r2.ok).toBe(true);
    // JWKS cached in memory -> only one fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects wrong repository, wrong audience, wrong workflow, expired token, and tampered signature', async () => {
    const { jwks, signJwt } = await createTestOidcKeypair();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(jwks), { status: 200 }));
    const nowMs = () => 1_800_000_000_000;
    const opts: OidcVerifyOptions = { fetchImpl: fetchMock as unknown as typeof fetch, nowMs };

    const goodBase = {
      iss: GITHUB_OIDC_ISSUER,
      aud: SHIP3D_OIDC_AUDIENCE,
      repository: SHIP3D_OIDC_REPOSITORY,
      job_workflow_ref: `${SHIP3D_OIDC_REPOSITORY}/.github/workflows/ship3d-blender.yml@refs/heads/main`,
      exp: 1_800_000_600,
    };

    const wrongRepo = await verifyGitHubOidcJwt(
      await signJwt({ ...goodBase, repository: 'other-org/CAELUS' }),
      opts
    );
    expect(wrongRepo).toEqual({ ok: false, status: 403, code: 'OIDC_WRONG_REPOSITORY' });

    const wrongAud = await verifyGitHubOidcJwt(
      await signJwt({ ...goodBase, aud: 'wrong-audience' }),
      opts
    );
    expect(wrongAud).toEqual({ ok: false, status: 403, code: 'OIDC_WRONG_AUDIENCE' });

    const wrongWf = await verifyGitHubOidcJwt(
      await signJwt({
        ...goodBase,
        job_workflow_ref: `${SHIP3D_OIDC_REPOSITORY}/.github/workflows/other-workflow.yml@refs/heads/main`,
      }),
      opts
    );
    expect(wrongWf).toEqual({ ok: false, status: 403, code: 'OIDC_WRONG_WORKFLOW' });

    const expired = await verifyGitHubOidcJwt(
      await signJwt({ ...goodBase, exp: 1_799_999_990 }),
      opts
    );
    expect(expired).toEqual({ ok: false, status: 401, code: 'OIDC_TOKEN_EXPIRED' });

    // Tamper with payload segment after signing
    const validToken = await signJwt(goodBase);
    const [h, , s] = validToken.split('.');
    const tamperedPayload = toB64Url(new TextEncoder().encode(JSON.stringify({ ...goodBase, sub: 'tampered' })));
    const badSig = await verifyGitHubOidcJwt(`${h}.${tamperedPayload}.${s}`, opts);
    expect(badSig).toEqual({ ok: false, status: 401, code: 'OIDC_BAD_SIGNATURE' });
  });
});

describe('Ship 3D two-stage D1 queue, worker OIDC upload, and best-model resolution', () => {
  beforeEach(() => {
    clearOidcJwksCache();
  });

  it('enqueues idempotently, runs Stage 1 Blender & Stage 2 Pixal3D via OIDC, enforces 5 MB cap, and keeps previous model on profile rejection', async () => {
    const env = { DB: createD1(), SHIP_PHOTOS: createKv() };
    const { jwks, signJwt } = await createTestOidcKeypair();
    const nowMs = () => 1_800_000_000_000;
    const oidcOpts: OidcVerifyOptions = {
      fetchImpl: vi.fn(async () => new Response(JSON.stringify(jwks), { status: 200 })) as unknown as typeof fetch,
      nowMs,
    };
    const workerJwt = await signJwt({
      iss: GITHUB_OIDC_ISSUER,
      aud: SHIP3D_OIDC_AUDIENCE,
      repository: SHIP3D_OIDC_REPOSITORY,
      job_workflow_ref: `${SHIP3D_OIDC_REPOSITORY}/.github/workflows/ship3d-blender.yml@refs/heads/main`,
      exp: 1_800_000_600,
    });

    let cookie = '';
    const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
      const isBin = body instanceof Uint8Array;
      const req = new Request(ORIGIN + p, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined && !isBin && !headers['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : isBin ? (body as BodyInit) : JSON.stringify(body),
      });
      const pathname = p.split('?')[0];
      const res =
        (await handleCompanyApi(req, env as never, pathname)) ??
        (await handleShip3dApi(req, env as never, pathname, oidcOpts));
      expect(res).not.toBeNull();
      const sc = res!.headers.get('Set-Cookie');
      if (sc) cookie = sc.split(';')[0];
      const ct = res!.headers.get('Content-Type') ?? '';
      return {
        status: res!.status,
        headers: res!.headers,
        body: ct.includes('json') ? ((await res!.json()) as any) : new Uint8Array(await res!.arrayBuffer()),
      };
    };

    // Unauthenticated enqueue rejected
    const unauth = await call('POST', '/api/v1/fleet/ship3d/jobs', {
      imo: '9016882',
      loa_m: 99.95,
      beam_m: 16.53,
      photo_base64: Buffer.from(JPEG).toString('base64'),
    });
    expect(unauth.status).toBe(401);

    // Register user + company + ship + real photo
    await call('POST', '/api/v1/auth/register', {
      email: 'fleet@caelus.dev',
      password: 'correct horse battery',
      display_name: 'Fleet Ops',
    });
    const comp = await call('POST', '/api/v1/companies', { legal_name: 'Stolt Test Fleet', country_iso2: 'GB' });
    const cid = comp.body.company.id as string;
    const ship = await call('POST', `/api/v1/companies/${cid}/ships`, {
      imo: '9016882',
      name: 'STOLT PELICAN',
      ship_type: 'chemical tanker',
      loa_m: 99.95,
      beam_m: 16.53,
      draft_m: 6.78,
    });
    const sid = ship.body.ship.id as string;
    await call('POST', `/api/v1/companies/${cid}/ships/${sid}/photos?view=starboard`, JPEG, {
      'Content-Type': 'image/jpeg',
    });

    // Before any server model is ready, GET /:imo reports in-browser provenance
    const initial = await call('GET', '/api/v1/fleet/ship3d/9016882');
    expect(initial.status).toBe(200);
    expect(initial.body).toMatchObject({ ok: true, available: false, provenance: 'in-browser' });

    // Enqueue Stage 1 (blender) + Stage 2 (pixal3d) using the ship's real photo in D1
    const enq1 = await call('POST', '/api/v1/fleet/ship3d/jobs', {
      company_id: cid,
      imo: '9016882',
      loa_m: 99.95,
      beam_m: 16.53,
      draft_m: 6.78,
      ship_type: 'chemical tanker',
    });
    expect(enq1.status).toBe(202);
    expect(enq1.body.idempotent).toBe(false);
    const blenderJobId = enq1.body.jobs.blender.id as string;
    const pixalJobId = enq1.body.jobs.pixal3d.id as string;

    // Idempotent re-enqueue returns identical job IDs without creating duplicates
    const enq2 = await call('POST', '/api/v1/fleet/ship3d/jobs', {
      company_id: cid,
      imo: '9016882',
      loa_m: 99.95,
      beam_m: 16.53,
      draft_m: 6.78,
      ship_type: 'chemical tanker',
    });
    expect(enq2.status).toBe(200);
    expect(enq2.body.idempotent).toBe(true);
    expect(enq2.body.jobs.blender.id).toBe(blenderJobId);
    expect(enq2.body.jobs.pixal3d.id).toBe(pixalJobId);

    // Worker without OIDC token is refused
    const noOidc = await call('GET', '/api/v1/fleet/ship3d/jobs/next?stage=blender');
    expect(noOidc.status).toBe(401);

    // Worker with valid OIDC leases Blender job & downloads real photo bytes
    const lease1 = await call('GET', '/api/v1/fleet/ship3d/jobs/next?stage=blender', undefined, {
      Authorization: `Bearer ${workerJwt}`,
    });
    expect(lease1.status).toBe(200);
    expect(lease1.body.job.id).toBe(blenderJobId);
    expect(lease1.body.job.status).toBe('running');
    expect(lease1.body.job.attempts).toBe(1);

    const photoFetch = await call('GET', lease1.body.job.photo_url, undefined, {
      Authorization: `Bearer ${workerJwt}`,
    });
    expect(photoFetch.status).toBe(200);
    expect(Array.from(photoFetch.body as Uint8Array)).toEqual(Array.from(JPEG));

    // Oversize (>= 5 MB) GLB upload is refused with 413
    const huge = new Uint8Array(5 * 1024 * 1024 + 64);
    huge.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const tooBig = await call('POST', `/api/v1/fleet/ship3d/jobs/${blenderJobId}/result`, huge, {
      Authorization: `Bearer ${workerJwt}`,
      'Content-Type': 'model/gltf-binary',
    });
    expect(tooBig.status).toBe(413);

    // Valid Blender GLB upload succeeds
    const shipGlb = buildSyntheticGlb('ship');
    const upBlender = await call('POST', `/api/v1/fleet/ship3d/jobs/${blenderJobId}/result`, shipGlb, {
      Authorization: `Bearer ${workerJwt}`,
      'Content-Type': 'model/gltf-binary',
    });
    expect(upBlender.status).toBe(200);
    expect(upBlender.body).toMatchObject({ ok: true, status: 'done', provenance: 'blender-base' });

    // GET /:imo now returns blender-base + created_utc + binary GLB
    const afterBlender = await call('GET', '/api/v1/fleet/ship3d/9016882');
    expect(afterBlender.body).toMatchObject({
      ok: true,
      available: true,
      provenance: 'blender-base',
      stage: 'blender',
    });
    expect(typeof afterBlender.body.created_utc).toBe('string');

    const glbBin = await call('GET', '/api/v1/fleet/ship3d/9016882?format=glb');
    expect(glbBin.status).toBe(200);
    expect(glbBin.headers.get('X-Caelus-3D-Provenance')).toBe('blender-base');
    expect((glbBin.body as Uint8Array).byteLength).toBe(shipGlb.byteLength);

    // Stage 2 (Pixal3D) uploads a mismatched tower GLB -> client profile check rejects it & keeps blender-base!
    const leasePixal = await call('GET', '/api/v1/fleet/ship3d/jobs/next?stage=pixal3d', undefined, {
      Authorization: `Bearer ${workerJwt}`,
    });
    expect(leasePixal.body.job.id).toBe(pixalJobId);

    const towerGlb = buildSyntheticGlb('tower');
    const upPixal = await call('POST', `/api/v1/fleet/ship3d/jobs/${pixalJobId}/result`, towerGlb, {
      Authorization: `Bearer ${workerJwt}`,
      'Content-Type': 'model/gltf-binary',
    });
    expect(upPixal.status).toBe(200);
    expect((await call('GET', '/api/v1/fleet/ship3d/9016882')).body.provenance).toBe('pixal3d');

    // Compute realistic ship photo side profile from shipGlb vertices (including waterline y = 0)
    const shipAlong: number[] = [];
    const shipUp: number[] = [];
    for (let i = 0; i <= 50; i++) {
      const t = i / 50;
      shipAlong.push(t - 0.5, t - 0.5);
      shipUp.push(0, t < 0.28 ? 0.25 : 0.095);
    }
    const shipProfile = meshSideProfile(shipAlong, shipUp);

    // Client downloads Pixal3D tower GLB -> photoProfileCheck rejects it and calls /reject!
    const clientFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();
      const fullUrl = url.startsWith('http') ? url : `${ORIGIN}${url}`;
      const hdrs = new Headers(init?.headers);
      if (cookie) hdrs.set('Cookie', cookie);
      const req = new Request(fullUrl, { method, headers: hdrs, body: init?.body });
      const pathname = new URL(fullUrl).pathname;
      return (await handleShip3dApi(req, env as never, pathname, oidcOpts))!;
    }) as typeof fetch;

    const badUpgrade = await downloadAndValidateServerShip3dGlb({
      imo: '9016882',
      stage: 'pixal3d',
      jobId: pixalJobId,
      dims: { loaMeters: 99.95, beamMeters: 16.53 },
      vesselType: 'chemical tanker',
      photoSide: { profile: shipProfile, bowRightScore: 1.0 },
      fetchImpl: clientFetch,
    });
    expect(badUpgrade.ok).toBe(false);
    if (!badUpgrade.ok) {
      expect(badUpgrade.rejectedByProfileCheck).toBe(true);
      expect(badUpgrade.reason).toContain('keeping previous model');
    }

    // Server automatically reverted to blender-base and recorded the rejection reason!
    const afterReject = await call('GET', '/api/v1/fleet/ship3d/9016882');
    expect(afterReject.body.provenance).toBe('blender-base');
    expect(afterReject.body.jobs.pixal3d.status).toBe('failed');
    expect(afterReject.body.jobs.pixal3d.error).toContain('PHOTO_PROFILE_MISMATCH:');

    // Uploading a matching ship-shaped Pixal3D GLB passes profile check and fits LOA/beam!
    await call('POST', `/api/v1/fleet/ship3d/jobs/${pixalJobId}/result`, shipGlb, {
      Authorization: `Bearer ${workerJwt}`,
      'Content-Type': 'model/gltf-binary',
    });
    const goodUpgrade = await downloadAndValidateServerShip3dGlb({
      imo: '9016882',
      stage: 'pixal3d',
      jobId: pixalJobId,
      dims: { loaMeters: 99.95, beamMeters: 16.53 },
      vesselType: 'chemical tanker',
      photoSide: { profile: shipProfile, bowRightScore: 1.0 },
      fetchImpl: clientFetch,
    });
    expect(goodUpgrade.ok).toBe(true);
    if (goodUpgrade.ok) {
      expect(goodUpgrade.provenance).toBe('pixal3d');
      expect(goodUpgrade.profileAgreement).toBeGreaterThanOrEqual(0.7);
    }

    // Verify photo_base64 direct upload also works cleanly for a second IMO (Venta Maersk)
    const direct = await call('POST', '/api/v1/fleet/ship3d/jobs', {
      company_id: cid,
      imo: '9775763',
      vessel_name: 'VENTA MAERSK',
      ship_type: 'container ship',
      loa_m: 200,
      beam_m: 36,
      draft_m: 11.8,
      photo_base64: Buffer.from(PNG).toString('base64'),
    });
    expect(direct.status).toBe(202);
    expect(direct.body.jobs.blender.status).toBe('queued');
  });
});

describe('Kaggle Stage 2 graceful gating when secrets are missing', () => {
  it('logs "Kaggle not configured" and exits cleanly with 0 processed jobs', async () => {
    expect(isKaggleConfigured({})).toBe(false);
    expect(isKaggleConfigured({ KAGGLE_USERNAME: 'u' })).toBe(false);
    expect(isKaggleConfigured({ KAGGLE_USERNAME: 'u', KAGGLE_KEY: 'k' })).toBe(true);

    const logs: string[] = [];
    const res = await runKaggleOrchestrator({ env: {}, log: (m: string) => logs.push(m) });
    expect(res).toEqual({ configured: false, processed: 0 });
    expect(logs).toContain('Kaggle not configured');
  });
});
