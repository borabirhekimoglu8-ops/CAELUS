/**
 * Wait Killer company-scoped immutable savings ledger API (Phase 7.6):
 *   GET  /api/v1/wait-killer/companies/:cid/ledger   verify & summarize the company's append-only ledger (viewer+)
 *   POST /api/v1/wait-killer/companies/:cid/ledger   append advice, human decision, or observed outcome (fleet_manager+)
 *   PUT / PATCH / DELETE                             405 LEDGER_IMMUTABLE_APPEND_ONLY (history cannot be edited or deleted)
 *
 * Cross-company isolation: non-members receive the exact same 404 COMPANY_NOT_FOUND as for a company
 * that does not exist.
 * Tamper evidence: every entry is stored in D1 `events` (`kind = 'wait_killer_ledger_entry'`) with
 * primary key `wk_<cid>_<seq8>`, while the latest head SHA-256 is independently anchored in
 * `company_audit` (`action = 'wait_killer.ledger.head'`) and mirrored in KV (`wait-killer-head/<cid>`)
 * when bound, so `verifyLedger(entries, expectedHead)` catches edits, deletions, reorderings, and
 * tail-truncation attacks.
 */
import { jsonResponse, type D1DatabaseLike, type KvNamespaceLike, type PagesEnv } from '../../_shared';
import { canonicalizeRfc8785Jcs } from '../../../../src/core/rfc8785Jcs';
import {
  LedgerAppendRequestSchema,
  WAIT_KILLER_LEDGER_MAX_BYTES,
  type WaitKillerAppendReply,
  type WaitKillerLedgerReply,
} from '../../../../src/domain/waitKiller/api';
import {
  appendToLedger,
  ledgerHead,
  summarizeLedger,
  verifyLedger,
  type LedgerEntry,
  type LedgerItem,
} from '../../../../src/domain/waitKiller/ledger';
import { HttpError, assertSameOrigin, newId, requireDb, requireMember, requireUser, type SessionUser } from '../company/_auth';

const PREFIX = '/api/v1/wait-killer';
const ID = '([A-Za-z0-9_-]{4,64})';
const LEDGER_PATH = new RegExp(`^${PREFIX}/companies/${ID}/ledger$`);
const LEDGER_ITEM_PATH = new RegExp(`^${PREFIX}/companies/${ID}/ledger/([A-Za-z0-9_-]{1,80})$`);

const EVENT_KIND = 'wait_killer_ledger_entry';
const HEAD_AUDIT_ACTION = 'wait_killer.ledger.head';
const kvHeadKey = (cid: string) => `wait-killer-head/${cid}`;
const rowId = (cid: string, seq: number) => `wk_${cid}_${String(seq).padStart(8, '0')}`;
const headTarget = (seq: number, sha256: string) => `${String(seq).padStart(8, '0')}:${sha256}`;

export interface WaitKillerDeps {
  nowMs: number;
}

function parseHeadTarget(target: string | null | undefined): { seq: number; sha256: string } | null {
  if (!target) return null;
  const m = /^(\d{8}):([0-9a-f]{64})$/.exec(target.trim());
  if (!m) return null;
  return { seq: Number(m[1]), sha256: m[2]! };
}

async function readKvHead(kv: KvNamespaceLike | undefined, cid: string): Promise<{ seq: number; sha256: string } | null> {
  if (!kv) return null;
  const buf = await kv.get(kvHeadKey(cid), 'arrayBuffer');
  if (!buf) return null;
  return parseHeadTarget(new TextDecoder('utf-8').decode(buf));
}

async function writeKvHead(kv: KvNamespaceLike | undefined, cid: string, seq: number, sha256: string): Promise<void> {
  if (!kv) return;
  await kv.put(kvHeadKey(cid), new TextEncoder().encode(headTarget(seq, sha256)));
}

async function loadVerifiedCompanyLedger(
  db: D1DatabaseLike,
  kv: KvNamespaceLike | undefined,
  cid: string,
): Promise<{ entries: LedgerEntry[]; head: string | null }> {
  const { results } = await db
    .prepare(
      `SELECT id, payload_json FROM events
        WHERE kind = ? AND subject_kind = 'company' AND subject_id = ?
        ORDER BY id ASC`,
    )
    .bind(EVENT_KIND, cid)
    .all<{ id: string; payload_json: string }>();

  const auditRow = await db
    .prepare(
      `SELECT target FROM company_audit
        WHERE company_id = ? AND action = ?
        ORDER BY target DESC LIMIT 1`,
    )
    .bind(cid, HEAD_AUDIT_ACTION)
    .first<{ target: string | null }>();

  const auditHead = auditRow ? parseHeadTarget(auditRow.target) : null;
  if (auditRow && !auditHead) {
    throw new HttpError(500, 'LEDGER_INTEGRITY_BROKEN', { reason: 'MALFORMED_HEAD_ANCHOR' });
  }
  const kvHead = await readKvHead(kv, cid);
  if (auditHead && kvHead && (auditHead.seq !== kvHead.seq || auditHead.sha256 !== kvHead.sha256)) {
    throw new HttpError(500, 'LEDGER_INTEGRITY_BROKEN', { reason: 'HEAD_ANCHOR_SPLIT' });
  }
  const expectedAnchor = kvHead ?? auditHead;
  const expectedHead: string | null = expectedAnchor ? expectedAnchor.sha256 : null;

  const entries: LedgerEntry[] = [];
  for (let i = 0; i < (results ?? []).length; i += 1) {
    const r = results[i]!;
    if (r.id !== rowId(cid, i)) {
      throw new HttpError(500, 'LEDGER_INTEGRITY_BROKEN', { atSeq: i, reason: 'SEQUENCE_GAP' });
    }
    try {
      entries.push(JSON.parse(r.payload_json) as LedgerEntry);
    } catch {
      throw new HttpError(500, 'LEDGER_INTEGRITY_BROKEN', { atSeq: i, reason: 'MALFORMED' });
    }
  }

  const verification = verifyLedger(entries, expectedHead);
  if (!verification.ok) {
    throw new HttpError(500, 'LEDGER_INTEGRITY_BROKEN', {
      atSeq: verification.atSeq,
      reason: verification.error,
    });
  }
  return { entries, head: ledgerHead(entries) };
}

async function readAppendItem(request: Request): Promise<LedgerItem> {
  if (Number(request.headers.get('Content-Length') ?? '0') > WAIT_KILLER_LEDGER_MAX_BYTES) {
    throw new HttpError(413, 'LEDGER_ITEM_TOO_LARGE');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > WAIT_KILLER_LEDGER_MAX_BYTES) {
    throw new HttpError(413, 'LEDGER_ITEM_TOO_LARGE');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
  } catch {
    throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
  }
  const parsed = LedgerAppendRequestSchema.safeParse(raw);
  if (!parsed.success) {
    // Field paths only: never echo user payload values in error bodies.
    throw new HttpError(422, 'INVALID_LEDGER_ITEM', {
      fields: parsed.error.issues.slice(0, 20).map((i) => i.path.join('.')),
    });
  }
  return parsed.data.item as LedgerItem;
}

async function appendEntry(
  db: D1DatabaseLike,
  env: PagesEnv,
  user: SessionUser,
  cid: string,
  request: Request,
  deps: WaitKillerDeps,
): Promise<Response> {
  const item = await readAppendItem(request);
  const { entries } = await loadVerifiedCompanyLedger(db, env.SHIP_PHOTOS, cid);
  const atUtc = new Date(deps.nowMs).toISOString();
  const appended = appendToLedger(entries, item, atUtc);
  if (!appended.ok) {
    throw new HttpError(422, appended.error);
  }
  const { entry, ledger } = appended;
  const target = headTarget(entry.seq, entry.sha256);

  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO events (id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by)
           VALUES (?, ?, 'company', ?, ?, ?, '[]')`,
        )
        .bind(rowId(cid, entry.seq), EVENT_KIND, cid, canonicalizeRfc8785Jcs(entry), entry.atUtc),
      db
        .prepare('INSERT INTO company_audit (id, company_id, user_id, action, target, at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(newId('aud'), cid, user.id, HEAD_AUDIT_ACTION, target, entry.atUtc),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(msg)) {
      throw new HttpError(409, 'LEDGER_CONFLICT');
    }
    throw err;
  }

  await writeKvHead(env.SHIP_PHOTOS, cid, entry.seq, entry.sha256);
  const reply: WaitKillerAppendReply = {
    ok: true,
    entry,
    head: entry.sha256,
    summary: summarizeLedger(ledger),
  };
  return jsonResponse(reply, 201);
}

function immutableMethodNotAllowed(): Response {
  return jsonResponse(
    { ok: false, error: 'LEDGER_IMMUTABLE_APPEND_ONLY' },
    405,
    { Allow: 'GET, HEAD, POST' },
  );
}

async function route(request: Request, env: PagesEnv, pathname: string, deps: WaitKillerDeps): Promise<Response> {
  const method = request.method.toUpperCase();
  const ledgerMatch = LEDGER_PATH.exec(pathname);
  const itemMatch = LEDGER_ITEM_PATH.exec(pathname);
  const cid = (ledgerMatch ?? itemMatch)?.[1];

  if (!cid) {
    throw new HttpError(404, 'WAIT_KILLER_ENDPOINT_NOT_FOUND');
  }

  // History can never be modified or deleted to hide times CAELUS was wrong.
  if (method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    return immutableMethodNotAllowed();
  }
  if (itemMatch) {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET, HEAD, POST' });
  }

  const reading = method === 'GET' || method === 'HEAD';
  if (!reading && method !== 'POST') {
    return jsonResponse({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET, HEAD, POST' });
  }
  if (!reading) assertSameOrigin(request);

  const db = await requireDb(env);
  const user = await requireUser(db, request);
  await requireMember(db, user, cid, reading ? 'viewer' : 'fleet_manager');

  if (!reading) {
    return appendEntry(db, env, user, cid, request, deps);
  }

  const { entries, head } = await loadVerifiedCompanyLedger(db, env.SHIP_PHOTOS, cid);
  const reply: WaitKillerLedgerReply = {
    ok: true,
    entries,
    head,
    verified: true,
    verification: { ok: true },
    summary: summarizeLedger(entries),
  };
  return jsonResponse(reply, 200, { 'Cache-Control': 'private, no-store' });
}

export async function handleWaitKillerApi(
  request: Request,
  env: PagesEnv,
  pathname: string,
  deps: Partial<WaitKillerDeps> = {},
): Promise<Response | null> {
  if (!pathname.startsWith(`${PREFIX}/`)) return null;
  try {
    return await route(request, env, pathname, { nowMs: deps.nowMs ?? Date.now() });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ ok: false, error: err.code, ...err.details }, err.status);
    }
    throw err;
  }
}
