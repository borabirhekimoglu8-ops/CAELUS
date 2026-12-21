/**
 * CAELUS 3D ship model API (`/api/v1/fleet/ship3d*`).
 *
 * Keeps the existing Modal TRELLIS.2 proxy (`POST /api/v1/fleet/ship3d`, `GET /api/v1/fleet/ship3d?job=<id>`)
 * intact when `CAELUS_SHIP3D_URL` is configured, and adds the two-stage free job queue backed by D1 + KV:
 *
 *  - `POST /api/v1/fleet/ship3d/jobs`              (signed-in company member) enqueue Blender + Pixal3D jobs (idempotent per IMO + photo hash)
 *  - `GET  /api/v1/fleet/ship3d/jobs/next?stage=`  (GitHub Actions OIDC, aud `caelus-ship3d`) lease next queued job
 *  - `GET  /api/v1/fleet/ship3d/jobs/:id/photo`    (GitHub Actions OIDC) fetch job's real photo bytes from KV
 *  - `POST /api/v1/fleet/ship3d/jobs/:id/result`   (GitHub Actions OIDC) upload `< 5 MB` GLB or record failure
 *  - `POST /api/v1/fleet/ship3d/jobs/:id/reject`   (signed-in company member) record client photo-profile mismatch on Pixal3D upgrade
 *  - `GET  /api/v1/fleet/ship3d/:imo`              best available model metadata (`pixal3d` | `blender-base` | `in-browser`) + `created_utc`
 *  - `GET  /api/v1/fleet/ship3d/:imo?format=glb`   (or `/api/v1/fleet/ship3d/:imo/model.glb`) stream best GLB binary from KV
 */
import { jsonResponse, type D1DatabaseLike, type KvNamespaceLike, type PagesContext, type PagesEnv } from '../../_shared';
import { guardPaidEndpoint } from '../../_paid_guard';
import {
  HttpError,
  assertSameOrigin,
  requireDb,
  requireMember,
  requireUser,
  sha256Hex,
} from '../company/_auth';
import { isValidImo } from '../../../../src/domain/company/shipFields';
import {
  EnqueueShip3dJobBodySchema,
  RejectShip3dJobBodySchema,
  type EnqueueShip3dJobReply,
  type RejectShip3dJobReply,
  type Ship3dModelStatusReply,
} from '../../../../src/contracts/fleet';
import { ensureShip3dSchema } from './_ship3d_schema';
import { verifyGitHubOidcRequest, type OidcVerifyOptions } from './_oidc';

const MAX_CUTOUT_BYTES = 12 * 1024 * 1024;
const MAX_JOB_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_GLB_BYTES = 5 * 1024 * 1024; // 5 MB target limit (KV limit is 25 MiB)
const STALE_RUNNING_MS = 30 * 60 * 1000;
const MAX_JOB_ATTEMPTS = 3;
const JOB_ID = /^fc-[A-Za-z0-9]{8,60}$/;
const QUEUE_JOB_ID = /^s3d_(blender|pixal3d)_\d{7}_[a-f0-9]{16}$/;
const PNG_BASE64_PREFIX = 'iVBORw0KGgo';
const GLB_MAGIC = 0x46546c67;

export type Ship3dStage = 'blender' | 'pixal3d';
export type Ship3dStatus = 'queued' | 'running' | 'done' | 'failed';
export type Ship3dProvenance = 'pixal3d' | 'blender-base' | 'in-browser';

export interface Ship3dJobRow {
  id: string;
  imo: string;
  stage: Ship3dStage;
  status: Ship3dStatus;
  input_json: string;
  photo_keys: string;
  result_key: string | null;
  error: string | null;
  created_utc: string;
  updated_utc: string;
  attempts: number;
}

export interface Ship3dJobInput {
  imo: string;
  vessel_name: string | null;
  ship_type: string | null;
  loa_m: number;
  beam_m: number;
  draft_m: number | null;
  draft_official: boolean;
  bow_side: 'auto' | 'left' | 'right';
  photo_view: 'starboard' | 'port';
  photo_hash: string;
  company_id: string;
  requested_by: string;
}

// ---------------------------------------------------------------------------
// Legacy Modal TRELLIS.2 pass-through (`/api/v1/fleet/ship3d`, kept intact)
// ---------------------------------------------------------------------------

export function ship3dServiceUrl(env: PagesContext['env']): string | null {
  const raw = (env?.CAELUS_SHIP3D_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(raw)) return null;
  return raw;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'ship3d');
  if (blocked) return blocked;
  const base = ship3dServiceUrl(context.env);
  if (!base) return jsonResponse({ ok: false, error: 'SHIP3D_NOT_CONFIGURED' }, 503);
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON_PAYLOAD' }, 400);
  }
  const png = typeof body.cutoutPngBase64 === 'string' ? body.cutoutPngBase64 : '';
  if (!png.startsWith(PNG_BASE64_PREFIX) || !/^[A-Za-z0-9+/]+={0,2}$/.test(png)) {
    return jsonResponse({ ok: false, error: 'CUTOUT_NOT_PNG' }, 400);
  }
  if ((png.length * 3) / 4 > MAX_CUTOUT_BYTES) return jsonResponse({ ok: false, error: 'CUTOUT_TOO_LARGE' }, 413);
  const resolution = body.resolution === '512' || body.resolution === '1536' ? body.resolution : '1024';
  const upstream = await fetch(`${base}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_png_base64: png, resolution, seed: 0, faces: 120000, texture: 1024 }),
  }).catch(() => null);
  if (!upstream) return jsonResponse({ ok: false, error: 'SHIP3D_UNREACHABLE' }, 502);
  const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  if (upstream.status === 429) return jsonResponse({ ok: false, error: 'SHIP3D_DAILY_LIMIT', limit: data?.limit ?? null }, 429);
  if (!upstream.ok || !data || typeof data.job !== 'string' || !JOB_ID.test(data.job)) {
    return jsonResponse({ ok: false, error: 'SHIP3D_REJECTED', status: upstream.status, detail: data?.error ?? null }, 502);
  }
  return jsonResponse({ ok: true, job: data.job, runsToday: data.runs_today ?? null, limit: data.limit ?? null }, 202);
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const base = ship3dServiceUrl(context.env);
  if (!base) return jsonResponse({ ok: false, error: 'SHIP3D_NOT_CONFIGURED' }, 503);
  const job = new URL(context.request.url).searchParams.get('job') || '';
  if (!JOB_ID.test(job)) return jsonResponse({ ok: false, error: 'INVALID_JOB' }, 400);
  const upstream = await fetch(`${base}/jobs/${job}`).catch(() => null);
  if (!upstream) return jsonResponse({ ok: false, error: 'SHIP3D_UNREACHABLE' }, 502);
  if (upstream.status === 202) return jsonResponse({ ok: true, status: 'running' }, 202);
  const type = upstream.headers.get('content-type') || '';
  if (upstream.ok && type.startsWith('model/gltf-binary') && upstream.body) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'no-store',
        'X-Caelus-3D-Engine': 'microsoft-trellis2-4b',
        'X-Caelus-3D-License': 'MIT',
        'X-Caelus-3D-Seconds': upstream.headers.get('x-caelus-seconds') || '',
      },
    });
  }
  const data = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  return jsonResponse({ ok: false, error: 'SHIP3D_JOB_FAILED', status: upstream.status, detail: data?.error ?? null }, 502);
}

// ---------------------------------------------------------------------------
// Two-stage D1 + KV queue helpers
// ---------------------------------------------------------------------------

function sniffImageContentType(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function isValidGlbBinary(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 28) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return dv.getUint32(0, true) === GLB_MAGIC && dv.getUint32(4, true) === 2;
}

function decodeBase64Bytes(raw: string): Uint8Array | null {
  const cleaned = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
  try {
    const bin = atob(cleaned);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function parseFinitePositive(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw.trim().replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function requireKv(env: PagesEnv): KvNamespaceLike {
  if (!env.SHIP_PHOTOS) throw new HttpError(503, 'SHIP3D_STORAGE_NOT_CONFIGURED');
  return env.SHIP_PHOTOS;
}

function summarizeJob(row: Ship3dJobRow | null) {
  if (!row) return null;
  return {
    id: row.id,
    imo: row.imo,
    stage: row.stage,
    status: row.status,
    result_key: row.result_key,
    error: row.error,
    attempts: row.attempts,
    created_utc: row.created_utc,
    updated_utc: row.updated_utc,
  };
}

function stageToProvenance(stage: Ship3dStage | null): Ship3dProvenance {
  if (stage === 'pixal3d') return 'pixal3d';
  if (stage === 'blender') return 'blender-base';
  return 'in-browser';
}

async function resolveCompanyForUser(
  db: D1DatabaseLike,
  user: { id: string; email: string; display_name: string },
  requestedCompanyId: unknown
): Promise<string> {
  if (typeof requestedCompanyId === 'string' && requestedCompanyId.trim()) {
    const cid = requestedCompanyId.trim();
    await requireMember(db, user, cid, 'viewer');
    return cid;
  }
  const membership = await db
    .prepare('SELECT company_id FROM memberships WHERE user_id = ? ORDER BY created_at LIMIT 1')
    .bind(user.id)
    .first<{ company_id: string }>();
  if (!membership) throw new HttpError(403, 'COMPANY_MEMBERSHIP_REQUIRED');
  return membership.company_id;
}

async function enqueueShip3dJobs(request: Request, env: PagesEnv): Promise<Response> {
  assertSameOrigin(request);
  const db = await requireDb(env);
  await ensureShip3dSchema(db);
  const kv = requireKv(env);
  const user = await requireUser(db, request);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    throw new HttpError(400, 'INVALID_JSON_PAYLOAD');
  }
  const parsedBody = EnqueueShip3dJobBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    throw new HttpError(422, 'INVALID_SHIP3D_JOB_BODY', { issues: parsedBody.error.issues.slice(0, 5) });
  }
  const body = parsedBody.data;

  const companyId = await resolveCompanyForUser(db, user, body.company_id);
  const imo = String(body.imo ?? '').replace(/\D/g, '').trim();
  if (!isValidImo(imo)) throw new HttpError(422, 'INVALID_IMO');

  // Official particulars: use explicitly supplied values or the company's verified ship record.
  const shipRow = await db
    .prepare('SELECT id, name, ship_type, loa_m, beam_m, draft_m FROM ships WHERE company_id = ? AND imo = ? LIMIT 1')
    .bind(companyId, imo)
    .first<{
      id: string;
      name: string | null;
      ship_type: string | null;
      loa_m: number | null;
      beam_m: number | null;
      draft_m: number | null;
    }>();

  const loaM = parseFinitePositive(body.loa_m) ?? shipRow?.loa_m ?? null;
  const beamM = parseFinitePositive(body.beam_m) ?? shipRow?.beam_m ?? null;
  const draftM = parseFinitePositive(body.draft_m) ?? shipRow?.draft_m ?? null;
  if (!loaM || loaM < 5 || loaM > 500) throw new HttpError(422, 'INVALID_LOA_M');
  if (!beamM || beamM < 1 || beamM > 120) throw new HttpError(422, 'INVALID_BEAM_M');
  if (draftM !== null && (draftM < 0.3 || draftM > 35)) throw new HttpError(422, 'INVALID_DRAFT_M');

  const vesselName =
    typeof body.vessel_name === 'string' && body.vessel_name.trim()
      ? body.vessel_name.trim().slice(0, 120)
      : shipRow?.name ?? null;
  const shipType =
    typeof body.ship_type === 'string' && body.ship_type.trim()
      ? body.ship_type.trim().slice(0, 80)
      : shipRow?.ship_type ?? null;
  const bowSide: 'auto' | 'left' | 'right' =
    body.bow_side === 'left' || body.bow_side === 'right' ? body.bow_side : 'auto';
  let photoView: 'starboard' | 'port' = body.photo_view === 'port' ? 'port' : 'starboard';

  // Resolve real photos matched strictly to this IMO (never by name alone).
  let resolvedPhotoKeys: string[] = [];
  let primaryPhotoSha = '';

  if (Array.isArray(body.photo_keys) && body.photo_keys.length > 0) {
    const requestedKeys = body.photo_keys
      .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      .slice(0, 4);
    if (requestedKeys.length === 0) throw new HttpError(422, 'PHOTO_REQUIRED_FOR_IMO');
    for (const key of requestedKeys) {
      const photoRow = await db
        .prepare(
          `SELECT sp.storage_key, sp.sha256, sp.view
             FROM ship_photos sp
             JOIN ships s ON s.id = sp.ship_id
            WHERE sp.storage_key = ? AND sp.company_id = ? AND s.imo = ?
            LIMIT 1`
        )
        .bind(key, companyId, imo)
        .first<{ storage_key: string; sha256: string; view: string }>();
      if (!photoRow) throw new HttpError(422, 'PHOTO_KEY_NOT_MATCHED_TO_IMO', { key, imo });
      resolvedPhotoKeys.push(photoRow.storage_key);
      if (!primaryPhotoSha) {
        primaryPhotoSha = photoRow.sha256;
        if (photoRow.view === 'port') photoView = 'port';
      }
    }
  } else if (typeof body.photo_base64 === 'string' && body.photo_base64.trim()) {
    const bytes = decodeBase64Bytes(body.photo_base64);
    if (!bytes || bytes.byteLength === 0) throw new HttpError(422, 'INVALID_PHOTO_BASE64');
    if (bytes.byteLength > MAX_JOB_PHOTO_BYTES) throw new HttpError(413, 'PHOTO_TOO_LARGE');
    const ct = sniffImageContentType(bytes);
    if (!ct) throw new HttpError(415, 'UNSUPPORTED_PHOTO_FORMAT');
    primaryPhotoSha = await sha256Hex(bytes);
    const key = `ship3d-input/${imo}/${primaryPhotoSha}`;
    await kv.put(key, bytes, { metadata: { contentType: ct, imo, sha256: primaryPhotoSha } });
    resolvedPhotoKeys = [key];
    if (typeof body.other_photo_base64 === 'string' && body.other_photo_base64.trim()) {
      const otherBytes = decodeBase64Bytes(body.other_photo_base64);
      const otherCt = otherBytes && otherBytes.byteLength <= MAX_JOB_PHOTO_BYTES ? sniffImageContentType(otherBytes) : null;
      if (otherBytes && otherCt) {
        const otherSha = await sha256Hex(otherBytes);
        const otherKey = `ship3d-input/${imo}/${otherSha}`;
        await kv.put(otherKey, otherBytes, { metadata: { contentType: otherCt, imo, sha256: otherSha } });
        resolvedPhotoKeys.push(otherKey);
      }
    }
  } else if (shipRow) {
    const { results } = await db
      .prepare(
        `SELECT storage_key, sha256, view
           FROM ship_photos
          WHERE ship_id = ? AND company_id = ?
          ORDER BY is_primary DESC, CASE view WHEN 'starboard' THEN 0 WHEN 'port' THEN 1 ELSE 2 END, created_at
          LIMIT 4`
      )
      .bind(shipRow.id, companyId)
      .all<{ storage_key: string; sha256: string; view: string }>();
    if (results.length > 0) {
      resolvedPhotoKeys = results.map((r) => r.storage_key);
      primaryPhotoSha = results[0].sha256;
      if (results[0].view === 'port') photoView = 'port';
    }
  }

  if (resolvedPhotoKeys.length === 0 || !primaryPhotoSha) {
    throw new HttpError(422, 'PHOTO_REQUIRED_FOR_IMO');
  }

  const requestedStages: Ship3dStage[] = Array.isArray(body.stages)
    ? body.stages.filter((s): s is Ship3dStage => s === 'blender' || s === 'pixal3d')
    : ['blender', 'pixal3d'];
  const stages: Ship3dStage[] = requestedStages.length > 0 ? Array.from(new Set(requestedStages)) : ['blender', 'pixal3d'];

  const idemHash = (await sha256Hex(`${imo}:${primaryPhotoSha}`)).slice(0, 16);
  const nowUtc = new Date().toISOString();
  const inputPayload: Ship3dJobInput = {
    imo,
    vessel_name: vesselName,
    ship_type: shipType,
    loa_m: Number(loaM.toFixed(2)),
    beam_m: Number(beamM.toFixed(2)),
    draft_m: draftM !== null ? Number(draftM.toFixed(2)) : null,
    draft_official: draftM !== null,
    bow_side: bowSide,
    photo_view: photoView,
    photo_hash: primaryPhotoSha,
    company_id: companyId,
    requested_by: user.id,
  };
  const inputJson = JSON.stringify(inputPayload);
  const photoKeysJson = JSON.stringify(resolvedPhotoKeys);

  let createdAny = false;
  const outJobs: Record<Ship3dStage, ReturnType<typeof summarizeJob>> = { blender: null, pixal3d: null };

  for (const stage of stages) {
    const jobId = `s3d_${stage}_${imo}_${idemHash}`;
    const existing = await db
      .prepare('SELECT * FROM ship3d_jobs WHERE id = ?')
      .bind(jobId)
      .first<Ship3dJobRow>();
    if (existing) {
      if (existing.status === 'failed' && existing.attempts < MAX_JOB_ATTEMPTS && !existing.error?.startsWith('PHOTO_PROFILE_MISMATCH')) {
        await db
          .prepare(
            "UPDATE ship3d_jobs SET status = 'queued', error = NULL, input_json = ?, photo_keys = ?, updated_utc = ? WHERE id = ?"
          )
          .bind(inputJson, photoKeysJson, nowUtc, jobId)
          .run();
        createdAny = true;
        outJobs[stage] = summarizeJob({
          ...existing,
          status: 'queued',
          error: null,
          input_json: inputJson,
          photo_keys: photoKeysJson,
          updated_utc: nowUtc,
        });
      } else {
        outJobs[stage] = summarizeJob(existing);
      }
      continue;
    }

    await db
      .prepare(
        `INSERT INTO ship3d_jobs (id, imo, stage, status, input_json, photo_keys, result_key, error, created_utc, updated_utc, attempts)
         VALUES (?, ?, ?, 'queued', ?, ?, NULL, NULL, ?, ?, 0)`
      )
      .bind(jobId, imo, stage, inputJson, photoKeysJson, nowUtc, nowUtc)
      .run();
    createdAny = true;
    outJobs[stage] = {
      id: jobId,
      imo,
      stage,
      status: 'queued',
      result_key: null,
      error: null,
      attempts: 0,
      created_utc: nowUtc,
      updated_utc: nowUtc,
    };
  }

  const enqueueReply = {
    ok: true,
    idempotent: !createdAny,
    imo,
    photo_hash: primaryPhotoSha,
    jobs: outJobs,
  } satisfies EnqueueShip3dJobReply;

  return jsonResponse(enqueueReply, createdAny ? 202 : 200);
}

async function leaseNextShip3dJob(
  request: Request,
  env: PagesEnv,
  oidcOpts?: OidcVerifyOptions
): Promise<Response> {
  const auth = await verifyGitHubOidcRequest(request, oidcOpts);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.code }, auth.status);

  const stage = new URL(request.url).searchParams.get('stage');
  if (stage !== 'blender' && stage !== 'pixal3d') {
    throw new HttpError(400, 'INVALID_STAGE');
  }

  const db = await requireDb(env);
  await ensureShip3dSchema(db);

  const nowMs = oidcOpts?.nowMs ? oidcOpts.nowMs() : Date.now();
  const nowUtc = new Date(nowMs).toISOString();
  const staleCutoffUtc = new Date(nowMs - STALE_RUNNING_MS).toISOString();

  const candidate = await db
    .prepare(
      `SELECT * FROM ship3d_jobs
        WHERE stage = ?
          AND (
            status = 'queued'
            OR (status = 'running' AND updated_utc < ? AND attempts < ?)
          )
        ORDER BY CASE status WHEN 'queued' THEN 0 ELSE 1 END, created_utc ASC
        LIMIT 1`
    )
    .bind(stage, staleCutoffUtc, MAX_JOB_ATTEMPTS)
    .first<Ship3dJobRow>();

  if (!candidate) {
    return jsonResponse({ ok: true, stage, job: null });
  }

  const nextAttempts = Number(candidate.attempts ?? 0) + 1;
  await db
    .prepare("UPDATE ship3d_jobs SET status = 'running', attempts = ?, updated_utc = ?, error = NULL WHERE id = ?")
    .bind(nextAttempts, nowUtc, candidate.id)
    .run();

  let parsedInput: Record<string, unknown> = {};
  let parsedPhotoKeys: string[] = [];
  try {
    parsedInput = JSON.parse(candidate.input_json) as Record<string, unknown>;
  } catch {
    parsedInput = {};
  }
  try {
    parsedPhotoKeys = JSON.parse(candidate.photo_keys) as string[];
  } catch {
    parsedPhotoKeys = [];
  }

  return jsonResponse({
    ok: true,
    stage,
    worker_repo: auth.claims.repository,
    job: {
      id: candidate.id,
      imo: candidate.imo,
      stage: candidate.stage,
      status: 'running',
      attempts: nextAttempts,
      created_utc: candidate.created_utc,
      updated_utc: nowUtc,
      input: parsedInput,
      photo_keys: parsedPhotoKeys,
      photo_url: `/api/v1/fleet/ship3d/jobs/${candidate.id}/photo`,
    },
  });
}

async function getShip3dJobPhoto(
  request: Request,
  env: PagesEnv,
  jobId: string,
  oidcOpts?: OidcVerifyOptions
): Promise<Response> {
  const auth = await verifyGitHubOidcRequest(request, oidcOpts);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.code }, auth.status);

  const db = await requireDb(env);
  await ensureShip3dSchema(db);
  const kv = requireKv(env);

  const row = await db
    .prepare('SELECT id, imo, photo_keys FROM ship3d_jobs WHERE id = ?')
    .bind(jobId)
    .first<{ id: string; imo: string; photo_keys: string }>();
  if (!row) throw new HttpError(404, 'JOB_NOT_FOUND');

  let keys: string[] = [];
  try {
    keys = JSON.parse(row.photo_keys) as string[];
  } catch {
    keys = [];
  }
  const idx = Math.max(0, Number(new URL(request.url).searchParams.get('index') ?? '0') || 0);
  const key = keys[idx];
  if (!key) throw new HttpError(404, 'PHOTO_NOT_FOUND');

  const buf = await kv.get(key, 'arrayBuffer');
  if (!buf) throw new HttpError(404, 'PHOTO_BLOB_NOT_FOUND');
  const ct = sniffImageContentType(new Uint8Array(buf)) ?? 'application/octet-stream';
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': ct,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Caelus-Photo-Key': key,
    },
  });
}

async function postShip3dJobResult(
  request: Request,
  env: PagesEnv,
  jobId: string,
  oidcOpts?: OidcVerifyOptions
): Promise<Response> {
  const auth = await verifyGitHubOidcRequest(request, oidcOpts);
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.code }, auth.status);

  const db = await requireDb(env);
  await ensureShip3dSchema(db);
  const kv = requireKv(env);

  const job = await db
    .prepare('SELECT * FROM ship3d_jobs WHERE id = ?')
    .bind(jobId)
    .first<Ship3dJobRow>();
  if (!job) throw new HttpError(404, 'JOB_NOT_FOUND');

  const nowUtc = new Date(oidcOpts?.nowMs ? oidcOpts.nowMs() : Date.now()).toISOString();
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();

  let glbBytes: Uint8Array | null = null;
  let failureMessage: string | null = null;
  let meta: Record<string, unknown> = {};

  if (ct.includes('model/gltf-binary') || ct.includes('application/octet-stream')) {
    const ab = await request.arrayBuffer();
    glbBytes = new Uint8Array(ab);
  } else {
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      throw new HttpError(400, 'INVALID_JSON_PAYLOAD');
    }
    if (body.status === 'failed') {
      failureMessage = String(body.error ?? 'WORKER_FAILED').trim().slice(0, 500) || 'WORKER_FAILED';
    } else if (typeof body.glb_base64 === 'string' && body.glb_base64.trim()) {
      glbBytes = decodeBase64Bytes(body.glb_base64);
      if (!glbBytes) throw new HttpError(400, 'INVALID_GLB_BASE64');
      if (body.meta && typeof body.meta === 'object') meta = body.meta as Record<string, unknown>;
    } else {
      throw new HttpError(400, 'MISSING_RESULT_PAYLOAD');
    }
  }

  if (failureMessage !== null) {
    await db
      .prepare("UPDATE ship3d_jobs SET status = 'failed', error = ?, updated_utc = ? WHERE id = ?")
      .bind(failureMessage, nowUtc, job.id)
      .run();
    return jsonResponse({ ok: true, id: job.id, imo: job.imo, stage: job.stage, status: 'failed', error: failureMessage, updated_utc: nowUtc });
  }

  if (!glbBytes || glbBytes.byteLength === 0) throw new HttpError(400, 'EMPTY_GLB');
  if (glbBytes.byteLength >= MAX_GLB_BYTES) {
    throw new HttpError(413, 'GLB_EXCEEDS_5MB_LIMIT', { bytes: glbBytes.byteLength, limit_bytes: MAX_GLB_BYTES });
  }
  if (!isValidGlbBinary(glbBytes)) throw new HttpError(422, 'INVALID_GLB_HEADER');

  const sha = await sha256Hex(glbBytes);
  const resultKey = `ship3d-glb/${job.imo}/${job.stage}/${job.id}.glb`;
  await kv.put(resultKey, glbBytes, {
    metadata: {
      imo: job.imo,
      stage: job.stage,
      provenance: stageToProvenance(job.stage),
      sha256: sha,
      bytes: glbBytes.byteLength,
      created_utc: nowUtc,
      ...meta,
    },
  });

  await db
    .prepare("UPDATE ship3d_jobs SET status = 'done', result_key = ?, error = NULL, updated_utc = ? WHERE id = ?")
    .bind(resultKey, nowUtc, job.id)
    .run();

  return jsonResponse({
    ok: true,
    id: job.id,
    imo: job.imo,
    stage: job.stage,
    provenance: stageToProvenance(job.stage),
    status: 'done',
    result_key: resultKey,
    bytes: glbBytes.byteLength,
    sha256: sha,
    updated_utc: nowUtc,
  });
}

async function rejectShip3dJob(request: Request, env: PagesEnv, jobId: string): Promise<Response> {
  assertSameOrigin(request);
  const db = await requireDb(env);
  await ensureShip3dSchema(db);
  const user = await requireUser(db, request);

  const job = await db
    .prepare('SELECT * FROM ship3d_jobs WHERE id = ?')
    .bind(jobId)
    .first<Ship3dJobRow>();
  if (!job) throw new HttpError(404, 'JOB_NOT_FOUND');

  // Verify user belongs to a company (matching enqueue permission).
  await resolveCompanyForUser(db, user, null);

  let rawReject: unknown = {};
  try {
    rawReject = await request.json();
  } catch {
    rawReject = {};
  }
  const parsedReject = RejectShip3dJobBodySchema.safeParse(rawReject);
  if (!parsedReject.success) {
    throw new HttpError(422, 'INVALID_REJECT_REASON');
  }
  const rawReason = String(parsedReject.data.reason ?? 'photo profile check failed').trim().slice(0, 420);
  const errText = rawReason.startsWith('PHOTO_PROFILE_MISMATCH:')
    ? rawReason
    : `PHOTO_PROFILE_MISMATCH:${rawReason}`;
  const nowUtc = new Date().toISOString();

  await db
    .prepare("UPDATE ship3d_jobs SET status = 'failed', error = ?, updated_utc = ? WHERE id = ?")
    .bind(errText, nowUtc, job.id)
    .run();

  const rejectReply = {
    ok: true,
    id: job.id,
    imo: job.imo,
    stage: job.stage,
    status: 'failed',
    error: errText,
    updated_utc: nowUtc,
  } satisfies RejectShip3dJobReply;

  return jsonResponse(rejectReply);
}

async function getBestShip3dForImo(
  request: Request,
  env: PagesEnv,
  imo: string,
  forceBinary: boolean
): Promise<Response> {
  if (!isValidImo(imo)) throw new HttpError(422, 'INVALID_IMO');
  const url = new URL(request.url);
  const wantsBinary =
    forceBinary ||
    url.searchParams.get('format') === 'glb' ||
    (request.headers.get('Accept') || '').toLowerCase().includes('model/gltf-binary');
  const stageFilter = url.searchParams.get('stage');

  if (!env.DB || !env.SHIP_PHOTOS) {
    if (wantsBinary) return jsonResponse({ ok: false, error: 'SHIP3D_MODEL_NOT_AVAILABLE' }, 404);
    const unconfiguredReply = {
      ok: true,
      imo,
      available: false,
      provenance: 'in-browser',
      stage: null,
      job_id: null,
      created_utc: null,
      bytes: null,
      glb_url: null,
      storage_configured: false,
      jobs: { blender: null, pixal3d: null },
    } satisfies Ship3dModelStatusReply;
    return jsonResponse(unconfiguredReply);
  }

  const db = env.DB;
  await ensureShip3dSchema(db);

  const latestBlender = await db
    .prepare("SELECT * FROM ship3d_jobs WHERE imo = ? AND stage = 'blender' ORDER BY updated_utc DESC LIMIT 1")
    .bind(imo)
    .first<Ship3dJobRow>();
  const latestPixal = await db
    .prepare("SELECT * FROM ship3d_jobs WHERE imo = ? AND stage = 'pixal3d' ORDER BY updated_utc DESC LIMIT 1")
    .bind(imo)
    .first<Ship3dJobRow>();

  const donePixal = await db
    .prepare(
      "SELECT * FROM ship3d_jobs WHERE imo = ? AND stage = 'pixal3d' AND status = 'done' AND result_key IS NOT NULL ORDER BY updated_utc DESC LIMIT 1"
    )
    .bind(imo)
    .first<Ship3dJobRow>();
  const doneBlender = await db
    .prepare(
      "SELECT * FROM ship3d_jobs WHERE imo = ? AND stage = 'blender' AND status = 'done' AND result_key IS NOT NULL ORDER BY updated_utc DESC LIMIT 1"
    )
    .bind(imo)
    .first<Ship3dJobRow>();

  const selected: Ship3dJobRow | null =
    stageFilter === 'blender'
      ? doneBlender
      : stageFilter === 'pixal3d'
        ? donePixal
        : donePixal ?? doneBlender ?? null;

  if (wantsBinary) {
    if (!selected || !selected.result_key) {
      return jsonResponse({ ok: false, error: 'SHIP3D_MODEL_NOT_AVAILABLE', imo }, 404);
    }
    const buf = await env.SHIP_PHOTOS.get(selected.result_key, 'arrayBuffer');
    if (!buf) {
      return jsonResponse({ ok: false, error: 'SHIP3D_BLOB_MISSING', imo, result_key: selected.result_key }, 404);
    }
    const prov = stageToProvenance(selected.stage);
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Caelus-3D-Provenance': prov,
        'X-Caelus-3D-Stage': selected.stage,
        'X-Caelus-3D-Created-Utc': selected.updated_utc,
        'X-Caelus-3D-Job-Id': selected.id,
      },
    });
  }

  let bytes: number | null = null;
  if (selected?.result_key) {
    if (env.SHIP_PHOTOS.getWithMetadata) {
      const entry = await env.SHIP_PHOTOS.getWithMetadata(selected.result_key, 'arrayBuffer');
      bytes = entry.value ? entry.value.byteLength : null;
    } else {
      const ab = await env.SHIP_PHOTOS.get(selected.result_key, 'arrayBuffer');
      bytes = ab ? ab.byteLength : null;
    }
  }

  const available = Boolean(selected && selected.result_key && bytes && bytes > 0);
  const provenance: Ship3dProvenance = available && selected ? stageToProvenance(selected.stage) : 'in-browser';

  const statusReply = {
    ok: true,
    imo,
    available,
    provenance,
    stage: available && selected ? selected.stage : null,
    job_id: available && selected ? selected.id : null,
    created_utc: available && selected ? selected.updated_utc : null,
    bytes: available ? bytes : null,
    glb_url: available && selected ? `/api/v1/fleet/ship3d/${imo}?format=glb&stage=${selected.stage}` : null,
    storage_configured: true,
    jobs: {
      blender: summarizeJob(latestBlender),
      pixal3d: summarizeJob(latestPixal),
    },
  } satisfies Ship3dModelStatusReply;

  return jsonResponse(statusReply);
}

// ---------------------------------------------------------------------------
// Unified router for `/api/v1/fleet/ship3d` and `/api/v1/fleet/ship3d/*`
// ---------------------------------------------------------------------------

export async function handleShip3dApi(
  request: Request,
  env: PagesEnv,
  pathname: string,
  oidcOpts?: OidcVerifyOptions
): Promise<Response | null> {
  if (pathname !== '/api/v1/fleet/ship3d' && !pathname.startsWith('/api/v1/fleet/ship3d/')) {
    return null;
  }
  const method = request.method.toUpperCase();

  try {
    if (pathname === '/api/v1/fleet/ship3d') {
      const ctx: PagesContext = { request, env, params: {} };
      if (method === 'POST') return await onRequestPost(ctx);
      if (method === 'GET' || method === 'HEAD') return await onRequestGet(ctx);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    if (pathname === '/api/v1/fleet/ship3d/jobs') {
      if (method === 'POST') return await enqueueShip3dJobs(request, env);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    if (pathname === '/api/v1/fleet/ship3d/jobs/next') {
      if (method === 'GET') return await leaseNextShip3dJob(request, env, oidcOpts);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    let m = /^\/api\/v1\/fleet\/ship3d\/jobs\/([^/]+)\/photo$/.exec(pathname);
    if (m) {
      const jobId = decodeURIComponent(m[1]);
      if (!QUEUE_JOB_ID.test(jobId)) throw new HttpError(400, 'INVALID_JOB_ID');
      if (method === 'GET') return await getShip3dJobPhoto(request, env, jobId, oidcOpts);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    m = /^\/api\/v1\/fleet\/ship3d\/jobs\/([^/]+)\/result$/.exec(pathname);
    if (m) {
      const jobId = decodeURIComponent(m[1]);
      if (!QUEUE_JOB_ID.test(jobId)) throw new HttpError(400, 'INVALID_JOB_ID');
      if (method === 'POST') return await postShip3dJobResult(request, env, jobId, oidcOpts);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    m = /^\/api\/v1\/fleet\/ship3d\/jobs\/([^/]+)\/reject$/.exec(pathname);
    if (m) {
      const jobId = decodeURIComponent(m[1]);
      if (!QUEUE_JOB_ID.test(jobId)) throw new HttpError(400, 'INVALID_JOB_ID');
      if (method === 'POST') return await rejectShip3dJob(request, env, jobId);
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    m = /^\/api\/v1\/fleet\/ship3d\/(\d{7})(?:\/model\.glb)?$/.exec(pathname);
    if (m) {
      if (method === 'GET' || method === 'HEAD') {
        return await getBestShip3dForImo(request, env, m[1], pathname.endsWith('/model.glb'));
      }
      return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
    }

    return jsonResponse({ ok: false, error: 'SHIP3D_ROUTE_NOT_FOUND', path: pathname }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    return jsonResponse(
      { ok: false, error: 'SHIP3D_INTERNAL_ERROR', detail: err instanceof Error ? err.message : String(err) },
      500
    );
  }
}
