/**
 * Port-call Notary API (prompt 31, 6.4):
 *   GET  /api/v1/notary/keys                       published keys; no account, no database
 *   GET  /api/v1/notary/companies/:cid/seals       the company's sealed records (any member)
 *   POST /api/v1/notary/companies/:cid/seals       seal a record the person confirmed (fleet_manager+)
 *   GET  /api/v1/notary/companies/:cid/seals/:id   the sealed file, byte for byte (any member)
 *
 * Statements of Facts and charter parties are confidential: someone outside the company gets the same 404
 * as for a company that does not exist, and nothing from a record goes into a log or an error reply.
 */
import { jsonResponse, type D1DatabaseLike, type PagesEnv } from '../../_shared';
import {
  NOTARY_MAX_BYTES,
  SealRequestSchema,
  type NotaryKeysReply,
  type NotarySealSummary,
  type NotarySealsReply,
  type SealReply,
} from '../../../../src/domain/notary/api';
import { computeJcsSha256 } from '../../../../src/core/rfc8785Jcs';
import { NOTARY_PUBLISHED_KEYS } from '../../../../src/domain/notary/publishedKeys';
import { findRecordProblems } from '../../../../src/domain/notary/record';
import { sealRecord, type NotaryPublicKey } from '../../../../src/domain/notary/seal';
import { HttpError, assertSameOrigin, audit, newId, requireDb, requireMember, requireUser, type SessionUser } from '../company/_auth';
import { findUnpublishedKey, loadNotarySigner } from './_signer';

const PREFIX = '/api/v1/notary';
const ID = '([A-Za-z0-9_-]{4,64})';
const SEALS = new RegExp(`^${PREFIX}/companies/${ID}/seals$`);
const SEAL = new RegExp(`^${PREFIX}/companies/${ID}/seals/${ID}$`);
const SUMMARY = `SELECT s.id, s.record_sha256, s.key_id, s.vessel_name, s.vessel_imo, s.port_name, s.port_unlocode,
       s.corrects_sha256, s.sealed_at_utc, u.display_name AS sealed_by_name
  FROM notary_seals s LEFT JOIN users u ON u.id = s.sealed_by`;

interface NotaryDeps {
  nowMs: number;
  keys: readonly NotaryPublicKey[];
}

async function readSealRequest(request: Request) {
  if (Number(request.headers.get('Content-Length') ?? '0') > NOTARY_MAX_BYTES) throw new HttpError(413, 'RECORD_TOO_LARGE');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > NOTARY_MAX_BYTES) throw new HttpError(413, 'RECORD_TOO_LARGE');
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  } catch {
    throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
  }
  const parsed = SealRequestSchema.safeParse(raw);
  if (!parsed.success) {
    // Field paths only: the messages could repeat text from the document.
    throw new HttpError(422, 'INVALID_RECORD', { fields: parsed.error.issues.slice(0, 20).map((i) => i.path.join('.')) });
  }
  return parsed.data;
}

const findBySha = (db: D1DatabaseLike, cid: string, sha: string) =>
  db.prepare(`${SUMMARY} WHERE s.company_id = ? AND s.record_sha256 = ?`).bind(cid, sha).first<NotarySealSummary>();

async function createSeal(db: D1DatabaseLike, env: PagesEnv, user: SessionUser, cid: string, request: Request, deps: NotaryDeps) {
  const { record, confirmed_sha256 } = await readSealRequest(request);
  const problems = findRecordProblems(record);
  if (problems.length) throw new HttpError(422, 'INVALID_RECORD', { problems });
  if (computeJcsSha256(record).sha256Hex !== confirmed_sha256) throw new HttpError(409, 'NOT_THE_CONFIRMED_RECORD');

  const before = await findBySha(db, cid, confirmed_sha256);
  if (before) return jsonResponse({ ok: true, created: false, seal: before } satisfies SealReply);
  if (record.corrects_sha256 && !(await findBySha(db, cid, record.corrects_sha256))) {
    throw new HttpError(422, 'CORRECTED_RECORD_NOT_FOUND');
  }
  const signer = await loadNotarySigner(env.CAELUS_NOTARY_SIGNING_KEY, deps.keys, deps.nowMs);
  if (!signer) throw new HttpError(503, 'SEALING_NOT_AVAILABLE');
  const { text, file } = await sealRecord(record, {
    sealedAtUtc: new Date(deps.nowMs).toISOString(),
    keyId: signer.key.key_id,
    sign: signer.sign,
  });
  const id = newId('nsl');
  await db
    .prepare(
      `INSERT OR IGNORE INTO notary_seals (id, company_id, record_sha256, key_id, vessel_name, vessel_imo, port_name,
         port_unlocode, corrects_sha256, file_text, sealed_by, sealed_at_utc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      cid,
      confirmed_sha256,
      file.seal.key_id,
      record.vessel.name,
      record.vessel.imo,
      record.port.name,
      record.port.unlocode,
      record.corrects_sha256,
      text,
      user.id,
      file.seal.sealed_at_utc
    )
    .run();
  // Two requests at once: the first row stands and both callers are told about that one.
  const seal = await findBySha(db, cid, confirmed_sha256);
  if (!seal) throw new HttpError(500, 'SEAL_NOT_STORED');
  const created = seal.id === id;
  if (created) await audit(db, cid, user.id, 'notary.seal', id);
  return jsonResponse({ ok: true, created, seal } satisfies SealReply, created ? 201 : 200);
}

async function route(request: Request, env: PagesEnv, pathname: string, deps: NotaryDeps): Promise<Response> {
  const method = request.method.toUpperCase();
  const reading = method === 'GET' || method === 'HEAD';

  if (pathname === `${PREFIX}/keys`) {
    if (!reading) throw new HttpError(405, 'METHOD_NOT_ALLOWED');
    const signer = await loadNotarySigner(env.CAELUS_NOTARY_SIGNING_KEY, deps.keys, deps.nowMs);
    const reply: NotaryKeysReply = {
      ok: true,
      sealing_available: signer !== null,
      keys: [...deps.keys],
      unpublished_key: await findUnpublishedKey(env.CAELUS_NOTARY_SIGNING_KEY, deps.keys),
    };
    return jsonResponse(reply, 200, { 'Cache-Control': 'public, max-age=300' });
  }

  const list = SEALS.exec(pathname);
  const one = SEAL.exec(pathname);
  const cid = (list ?? one)?.[1];
  if (!cid) throw new HttpError(404, 'NOTARY_ENDPOINT_NOT_FOUND');
  if (!reading && !(list && method === 'POST')) throw new HttpError(405, 'METHOD_NOT_ALLOWED');
  if (!reading) assertSameOrigin(request);
  const db = await requireDb(env);
  const user = await requireUser(db, request);
  await requireMember(db, user, cid, reading ? 'viewer' : 'fleet_manager');

  if (!reading) return createSeal(db, env, user, cid, request, deps);
  if (list) {
    const { results } = await db
      .prepare(`${SUMMARY} WHERE s.company_id = ? ORDER BY s.sealed_at_utc DESC LIMIT 100`)
      .bind(cid)
      .all<NotarySealSummary>();
    return jsonResponse({ ok: true, seals: results } satisfies NotarySealsReply);
  }
  const row = await db
    .prepare('SELECT file_text, record_sha256 FROM notary_seals WHERE id = ? AND company_id = ?')
    .bind(one![2], cid)
    .first<{ file_text: string; record_sha256: string }>();
  if (!row) throw new HttpError(404, 'SEAL_NOT_FOUND');
  return new Response(row.file_text, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="caelus-seal-${row.record_sha256.slice(0, 12)}.json"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}

export async function handleNotaryApi(
  request: Request,
  env: PagesEnv,
  pathname: string,
  deps: Partial<NotaryDeps> = {}
): Promise<Response | null> {
  if (!pathname.startsWith(`${PREFIX}/`)) return null;
  try {
    return await route(request, env, pathname, { nowMs: deps.nowMs ?? Date.now(), keys: deps.keys ?? NOTARY_PUBLISHED_KEYS });
  } catch (err) {
    if (err instanceof HttpError) return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    throw err;
  }
}
