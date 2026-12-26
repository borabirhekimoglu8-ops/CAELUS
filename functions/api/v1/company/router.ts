import { ensureD1Schema } from '../../_d1_migrate';
import { SetMemberShipsBodySchema, type CompetitorOverlapReply } from '../../../../src/contracts/companyApi';
import {
  COMPETITOR_OVERLAP_TARGET_DAYS,
  computeCompetitorOverlap,
  pickOverlapLocale,
} from '../../../../src/domain/company/competitorOverlap';
import { jsonResponse, type D1DatabaseLike, type KvNamespaceLike, type PagesEnv } from '../../_shared';
import { runAgentPipeline } from '../agents/registry';
import { guardPaidEndpoint } from '../../_paid_guard';
import { PhotoNoteDraftBodySchema, SavePhotoNoteBodySchema, type PhotoNoteDraftReply } from '../../../../src/contracts/photoNote';
import { PHOTO_NOTE_MODEL, runPhotoNoteAgent } from './_photo_note_agent';
import {
  CreateShipTaskBodySchema,
  FEED_ACTIONS,
  PatchShipTaskBodySchema,
  PostShipMessageBodySchema,
  SHIP_MESSAGES_PAGE,
} from '../../../../src/contracts/shipCollab';
import {
  COMPANY_FIELDS,
  SHIP_FIELDS,
  SHIP_PHOTO_VIEWS,
  isCompanyRole,
  roleAtLeast,
  validateCompanyInput,
  validateShipInput,
  type CompanyRole,
  type FieldSource,
} from '../../../../src/domain/company/shipFields';
import {
  HttpError,
  assertSameOrigin,
  audit,
  createSession,
  currentUser,
  hashPassword,
  newId,
  randomToken,
  requireDb,
  requireMember,
  requireUser,
  sessionCookie,
  sha256Hex,
  timingSafeEqual,
  SESSION_COOKIE,
  readCookie,
  type SessionUser,
} from './_auth';
import { confirmOfficialSources, type OfficialLookup } from './_official_recheck';
import { getPublicPageSettings, publicShowcaseResponse, savePublicPageSettings } from './_public_showcase';
import { decideFleetDraft, getCompanyPortCalls, getFleetDrafts, submitFleetDrafts } from './_fleet_drafts';

// ---------------------------------------------------------------------------
// CAELUS company ecosystem API (Cloudflare D1 + Workers KV).
//   /api/v1/auth/*                      accounts and sessions
//   /api/v1/companies[/:cid]            company profile
//   /api/v1/companies/:cid/members      roles inside the company
//   /api/v1/companies/:cid/invites      invite codes (admin+)
//   /api/v1/invites/accept              join a company with a code
//   /api/v1/companies/:cid/ships[/:sid] manually entered fleet
//   /api/v1/companies/:cid/ships/:sid/photos[/:pid]  ship photos (KV)
//   /api/v1/companies/:cid/ships/:sid/photos/:pid/note[-draft]  damage/rust note (prompt 27 A.8)
//   /api/v1/companies/:cid/ships/:sid/messages|tasks, /activity  ship chat, tasks, feed (prompt 27 A.9)
//   /api/v1/companies/:cid/public-page  public showcase settings; /api/v1/public/fleet/:slug (no sign-in)
//   /api/v1/companies/:cid/port-calls  recorded AIS calls of the company's ships (prompt 27 B.2)
//   /api/v1/companies/:cid/drafts[/:did/approve|dismiss]  fleet draft review list (prompt 27 B.2)
// Roles: owner > admin > fleet_manager > viewer.
// ---------------------------------------------------------------------------

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_LOGO_BYTES = 1024 * 1024;
export const INVITE_DAYS = 14;

const SHIP_COLUMNS = SHIP_FIELDS.map((f) => f.key);
const COMPANY_COLUMNS = COMPANY_FIELDS.map((f) => f.key);

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new HttpError(400, 'JSON_OBJECT_BODY_REQUIRED');
}

export function sniffImage(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

function requireKv(env: PagesEnv): KvNamespaceLike {
  if (!env.SHIP_PHOTOS) throw new HttpError(503, 'PHOTO_STORAGE_NOT_CONFIGURED');
  return env.SHIP_PHOTOS;
}

async function readImageBody(request: Request, maxBytes: number) {
  const len = Number(request.headers.get('Content-Length') ?? '0');
  if (len > maxBytes) throw new HttpError(413, 'IMAGE_TOO_LARGE', { maxBytes });
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength === 0) throw new HttpError(400, 'IMAGE_BODY_REQUIRED');
  if (buf.byteLength > maxBytes) throw new HttpError(413, 'IMAGE_TOO_LARGE', { maxBytes });
  const type = sniffImage(buf);
  if (!type) throw new HttpError(415, 'IMAGE_MUST_BE_JPEG_PNG_OR_WEBP');
  return { buf, type };
}

function imageResponse(value: ArrayBuffer, contentType: string): Response {
  return new Response(value, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}

// ---------------------------------------------------------------- auth

// Sign-in throttle: failed logins per email and per IP, and new accounts per IP, counted in D1 over a
// sliding window. The table is created on first use, like the rest of the company schema.
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const MAX_LOGIN_FAILURES_PER_EMAIL = 10;
export const MAX_LOGIN_FAILURES_PER_IP = 50;
export const REGISTER_WINDOW_MS = 60 * 60_000;
export const MAX_REGISTRATIONS_PER_IP = 10;

/** auth_attempts comes from db/d1/0010_edge_counters.sql via the migration runner. */
async function ensureThrottleTable(db: D1DatabaseLike): Promise<void> {
  await ensureD1Schema(db);
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

/** Seconds until `key` may try again, or 0 when it is under `limit` hits in the current window. */
async function throttleWait(db: D1DatabaseLike, key: string, limit: number, windowMs: number): Promise<number> {
  await ensureThrottleTable(db);
  const row = await db
    .prepare('SELECT window_start, hits FROM auth_attempts WHERE key = ?')
    .bind(key)
    .first<{ window_start: string; hits: number }>();
  if (!row) return 0;
  const endsAt = Date.parse(row.window_start) + windowMs;
  if (!Number.isFinite(endsAt) || endsAt <= Date.now() || Number(row.hits) < limit) return 0;
  return Math.max(1, Math.ceil((endsAt - Date.now()) / 1000));
}

async function throttleHit(
  db: D1DatabaseLike,
  key: string,
  windowMs: number,
  lockoutAtHits?: number
): Promise<void> {
  await ensureThrottleTable(db);
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs).toISOString();
  const lockTrigger = lockoutAtHits ?? -1;
  await db
    .prepare(
      `INSERT INTO auth_attempts (key, window_start, hits) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         hits = CASE WHEN auth_attempts.window_start < ? THEN 1 ELSE auth_attempts.hits + 1 END,
         window_start = CASE
           WHEN auth_attempts.window_start < ? THEN excluded.window_start
           WHEN auth_attempts.hits + 1 = ? THEN excluded.window_start
           ELSE auth_attempts.window_start
         END`
    )
    .bind(key, now.toISOString(), cutoff, cutoff, lockTrigger)
    .run();
}

async function throttleClear(db: D1DatabaseLike, key: string): Promise<void> {
  await ensureThrottleTable(db);
  await db.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(key).run();
}

function tooManyAttempts(code: string, waitSeconds: number): HttpError {
  return new HttpError(429, code, { retry_after_seconds: waitSeconds });
}

async function register(db: D1DatabaseLike, request: Request): Promise<Response> {
  const body = await readJson(request);
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  const displayName = String(body.display_name ?? '').trim();
  const errors: Record<string, string> = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) errors.email = 'INVALID_EMAIL';
  if (password.length < 10 || password.length > 200) errors.password = 'PASSWORD_MIN_10_CHARS';
  if (displayName.length < 2 || displayName.length > 80) errors.display_name = 'NAME_REQUIRED';
  if (Object.keys(errors).length) throw new HttpError(422, 'VALIDATION_FAILED', { errors });
  const ipKey = `register:ip:${clientIp(request)}`;
  const wait = await throttleWait(db, ipKey, MAX_REGISTRATIONS_PER_IP, REGISTER_WINDOW_MS);
  if (wait) throw tooManyAttempts('TOO_MANY_NEW_ACCOUNTS', wait);
  const exists = await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (exists) throw new HttpError(409, 'EMAIL_ALREADY_REGISTERED');
  const pw = await hashPassword(password);
  const id = newId('usr');
  await db
    .prepare('INSERT INTO users (id, email, display_name, pw_hash, pw_salt, pw_iter, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, email, displayName, pw.hash, pw.salt, pw.iterations, new Date().toISOString())
    .run();
  await throttleHit(db, ipKey, REGISTER_WINDOW_MS, MAX_REGISTRATIONS_PER_IP);
  const token = await createSession(db, id);
  return jsonResponse({ ok: true, user: { id, email, display_name: displayName }, companies: [] }, 201, {
    'Set-Cookie': sessionCookie(token, request),
  });
}

async function login(db: D1DatabaseLike, request: Request): Promise<Response> {
  const body = await readJson(request);
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (password.length > 200) throw new HttpError(401, 'WRONG_EMAIL_OR_PASSWORD');
  const emailKey = `login:email:${await sha256Hex(email)}`;
  const ipKey = `login:ip:${clientIp(request)}`;
  const wait = Math.max(
    await throttleWait(db, emailKey, MAX_LOGIN_FAILURES_PER_EMAIL, LOGIN_WINDOW_MS),
    await throttleWait(db, ipKey, MAX_LOGIN_FAILURES_PER_IP, LOGIN_WINDOW_MS)
  );
  if (wait) throw tooManyAttempts('TOO_MANY_LOGIN_ATTEMPTS', wait);
  const row = await db
    .prepare('SELECT id, email, display_name, pw_hash, pw_salt, pw_iter FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; email: string; display_name: string; pw_hash: string; pw_salt: string; pw_iter: number }>();
  // Hash even for unknown emails so response time does not reveal which emails exist.
  const pw = await hashPassword(password, row?.pw_salt ?? 'no-such-user-salt', row?.pw_iter ?? 100_000);
  if (!row || !timingSafeEqual(pw.hash, row.pw_hash)) {
    await throttleHit(db, emailKey, LOGIN_WINDOW_MS, MAX_LOGIN_FAILURES_PER_EMAIL);
    await throttleHit(db, ipKey, LOGIN_WINDOW_MS, MAX_LOGIN_FAILURES_PER_IP);
    throw new HttpError(401, 'WRONG_EMAIL_OR_PASSWORD');
  }
  await throttleClear(db, emailKey);
  // Expired sessions of this user are no longer useful; drop them while we are here.
  await db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(row.id, new Date().toISOString()).run();
  const token = await createSession(db, row.id);
  const user = { id: row.id, email: row.email, display_name: row.display_name };
  return jsonResponse({ ok: true, user, companies: await myCompanies(db, user) }, 200, {
    'Set-Cookie': sessionCookie(token, request),
  });
}

async function logout(db: D1DatabaseLike, request: Request): Promise<Response> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', request, 0) });
}

async function myCompanies(db: D1DatabaseLike, user: SessionUser) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.legal_name, c.short_code, c.brand_color, c.home_port_unlocode, m.role,
              (SELECT COUNT(*) FROM ships s WHERE s.company_id = c.id) AS ship_count
         FROM memberships m JOIN companies c ON c.id = m.company_id
        WHERE m.user_id = ? ORDER BY c.legal_name`
    )
    .bind(user.id)
    .all();
  return results;
}

// ---------------------------------------------------------------- companies

async function createCompany(db: D1DatabaseLike, user: SessionUser, request: Request): Promise<Response> {
  const v = validateCompanyInput(await readJson(request), false);
  if (!v.ok) throw new HttpError(422, 'VALIDATION_FAILED', { errors: v.errors });
  const id = newId('cmp').toLowerCase().replace(/_/g, '-');
  const now = new Date().toISOString();
  const cols = COMPANY_COLUMNS.filter((k) => k in v.values);
  await db.batch([
    db
      .prepare(
        `INSERT INTO companies (id, ${cols.join(', ')}, created_by, created_at, updated_at) VALUES (?, ${cols
          .map(() => '?')
          .join(', ')}, ?, ?, ?)`
      )
      .bind(id, ...cols.map((k) => v.values[k]), user.id, now, now),
    db
      .prepare('INSERT INTO memberships (company_id, user_id, role, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, user.id, 'owner', now),
  ]);
  await audit(db, id, user.id, 'company.create', id);
  return jsonResponse({ ok: true, company: await getCompany(db, id), role: 'owner' }, 201);
}

async function getCompany(db: D1DatabaseLike, id: string) {
  const row = await db
    .prepare(`SELECT id, ${COMPANY_COLUMNS.join(', ')}, logo_key, created_at, updated_at FROM companies WHERE id = ?`)
    .bind(id)
    .first<Record<string, unknown>>();
  if (!row) throw new HttpError(404, 'COMPANY_NOT_FOUND');
  const { logo_key, ...rest } = row;
  return { ...rest, has_logo: Boolean(logo_key) };
}

async function patchCompany(db: D1DatabaseLike, user: SessionUser, cid: string, request: Request) {
  const v = validateCompanyInput(await readJson(request), true);
  if (!v.ok) throw new HttpError(422, 'VALIDATION_FAILED', { errors: v.errors });
  const cols = COMPANY_COLUMNS.filter((k) => k in v.values);
  if (cols.length) {
    await db
      .prepare(`UPDATE companies SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...cols.map((k) => v.values[k]), new Date().toISOString(), cid)
      .run();
    await audit(db, cid, user.id, 'company.update', cols.join(','));
  }
  return jsonResponse({ ok: true, company: await getCompany(db, cid) });
}

// ---------------------------------------------------------------- members & invites

async function listMembers(db: D1DatabaseLike, cid: string) {
  const { results } = await db
    .prepare(
      `SELECT u.id AS user_id, u.email, u.display_name, m.role, m.created_at
         FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.company_id = ? ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'fleet_manager' THEN 2 ELSE 3 END, u.display_name`
    )
    .bind(cid)
    .all<Record<string, unknown> & { user_id: string }>();
  // Prompt 22.7: the ships each member looks after.
  const { results: links } = await db
    .prepare(
      `SELECT r.user_id, s.id, s.name, s.imo FROM ship_responsibles r JOIN ships s ON s.id = r.ship_id
        WHERE r.company_id = ? ORDER BY s.name`
    )
    .bind(cid)
    .all<{ user_id: string; id: string; name: string; imo: string }>();
  const byUser = new Map<string, { id: string; name: string; imo: string }[]>();
  for (const l of links ?? []) {
    const list = byUser.get(l.user_id) ?? [];
    list.push({ id: l.id, name: l.name, imo: l.imo });
    byUser.set(l.user_id, list);
  }
  return (results ?? []).map((m) => ({ ...m, ships: byUser.get(m.user_id) ?? [] }));
}

/** Prompt 22.7: replace the set of ships a member looks after. Fleet managers and above. */
async function setMemberShips(db: D1DatabaseLike, user: SessionUser, cid: string, uid: string, request: Request) {
  const parsed = SetMemberShipsBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(422, 'INVALID_SHIP_IDS');
  const shipIds = [...new Set(parsed.data.ship_ids)];
  const member = await db
    .prepare('SELECT 1 AS ok FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(cid, uid)
    .first<{ ok: number }>();
  if (!member) throw new HttpError(404, 'MEMBER_NOT_FOUND');
  if (shipIds.length) {
    const { results } = await db
      .prepare(`SELECT id FROM ships WHERE company_id = ? AND id IN (${shipIds.map(() => '?').join(',')})`)
      .bind(cid, ...shipIds)
      .all<{ id: string }>();
    if ((results ?? []).length !== shipIds.length) throw new HttpError(422, 'SHIP_NOT_IN_COMPANY');
  }
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('DELETE FROM ship_responsibles WHERE company_id = ? AND user_id = ?').bind(cid, uid),
    ...shipIds.map((sid) =>
      db
        .prepare('INSERT INTO ship_responsibles (company_id, ship_id, user_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)')
        .bind(cid, sid, uid, user.id, now)
    ),
  ]);
  await audit(db, cid, user.id, 'member.ships', `${uid}:${shipIds.length}`);
  return jsonResponse({ ok: true, members: await listMembers(db, cid) });
}

async function ownerCount(db: D1DatabaseLike, cid: string): Promise<number> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM memberships WHERE company_id = ? AND role = 'owner'")
    .bind(cid)
    .first<{ n: number }>();
  return Number(r?.n ?? 0);
}

async function changeMemberRole(
  db: D1DatabaseLike,
  user: SessionUser,
  myRole: CompanyRole,
  cid: string,
  uid: string,
  request: Request
) {
  const body = await readJson(request);
  const role = body.role;
  if (!isCompanyRole(role)) throw new HttpError(422, 'INVALID_ROLE');
  const target = await db
    .prepare('SELECT role FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(cid, uid)
    .first<{ role: CompanyRole }>();
  if (!target) throw new HttpError(404, 'MEMBER_NOT_FOUND');
  // Only an owner may touch owners/admins or hand out admin/owner.
  const touchesTop = roleAtLeast(target.role, 'admin') || roleAtLeast(role, 'admin');
  if (touchesTop && myRole !== 'owner') throw new HttpError(403, 'ONLY_OWNER_CAN_CHANGE_ADMINS');
  if (target.role === 'owner' && role !== 'owner' && (await ownerCount(db, cid)) <= 1)
    throw new HttpError(409, 'COMPANY_NEEDS_AN_OWNER');
  await db.prepare('UPDATE memberships SET role = ? WHERE company_id = ? AND user_id = ?').bind(role, cid, uid).run();
  await audit(db, cid, user.id, `member.role.${role}`, uid);
  return jsonResponse({ ok: true, members: await listMembers(db, cid) });
}

async function removeMember(db: D1DatabaseLike, user: SessionUser, myRole: CompanyRole, cid: string, uid: string) {
  const target = await db
    .prepare('SELECT role FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(cid, uid)
    .first<{ role: CompanyRole }>();
  if (!target) throw new HttpError(404, 'MEMBER_NOT_FOUND');
  const self = uid === user.id;
  if (!self) {
    if (!roleAtLeast(myRole, 'admin')) throw new HttpError(403, 'ROLE_TOO_LOW', { required: 'admin' });
    if (roleAtLeast(target.role, 'admin') && myRole !== 'owner') throw new HttpError(403, 'ONLY_OWNER_CAN_CHANGE_ADMINS');
  }
  if (target.role === 'owner' && (await ownerCount(db, cid)) <= 1) throw new HttpError(409, 'COMPANY_NEEDS_AN_OWNER');
  await db.batch([
    db.prepare('DELETE FROM ship_responsibles WHERE company_id = ? AND user_id = ?').bind(cid, uid),
    // Prompt 27 A.9: tasks of a member who leaves go back to unassigned, so nobody waits on them.
    db.prepare("UPDATE ship_tasks SET assignee_id = NULL WHERE company_id = ? AND assignee_id = ? AND status = 'open'").bind(cid, uid),
    db.prepare('DELETE FROM memberships WHERE company_id = ? AND user_id = ?').bind(cid, uid),
  ]);
  await audit(db, cid, user.id, self ? 'member.leave' : 'member.remove', uid);
  return jsonResponse({ ok: true });
}

async function createInvite(db: D1DatabaseLike, user: SessionUser, myRole: CompanyRole, cid: string, request: Request) {
  const body = await readJson(request);
  const role = body.role;
  if (!isCompanyRole(role) || role === 'owner') throw new HttpError(422, 'INVALID_ROLE');
  if (role === 'admin' && myRole !== 'owner') throw new HttpError(403, 'ONLY_OWNER_CAN_INVITE_ADMINS');
  const note = body.note ? String(body.note).trim().slice(0, 120) : null;
  const code = `CAE-${randomToken(9)}`;
  const now = new Date();
  const expires = new Date(now.getTime() + INVITE_DAYS * 86400_000).toISOString();
  const codeHash = await sha256Hex(code);
  await db
    .prepare(
      'INSERT INTO invites (code_hash, company_id, role, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(codeHash, cid, role, note, user.id, now.toISOString(), expires)
    .run();
  await audit(db, cid, user.id, `invite.create.${role}`, codeHash.slice(0, 12));
  // The plain code is shown once; only its hash is stored.
  return jsonResponse({ ok: true, invite: { id: codeHash.slice(0, 16), code, role, note, expires_at: expires } }, 201);
}

async function listInvites(db: D1DatabaseLike, cid: string) {
  const { results } = await db
    .prepare(
      `SELECT substr(code_hash, 1, 16) AS id, role, note, created_at, expires_at FROM invites
        WHERE company_id = ? AND used_by IS NULL AND expires_at > ? ORDER BY created_at DESC`
    )
    .bind(cid, new Date().toISOString())
    .all();
  return results;
}

async function acceptInvite(db: D1DatabaseLike, user: SessionUser, request: Request) {
  const body = await readJson(request);
  const code = String(body.code ?? '').trim();
  if (!/^CAE-[A-Za-z0-9_-]{8,}$/.test(code)) throw new HttpError(422, 'INVALID_INVITE_CODE');
  const codeHash = await sha256Hex(code);
  const inv = await db
    .prepare('SELECT company_id, role, expires_at, used_by FROM invites WHERE code_hash = ?')
    .bind(codeHash)
    .first<{ company_id: string; role: CompanyRole; expires_at: string; used_by: string | null }>();
  if (!inv || inv.used_by || inv.expires_at < new Date().toISOString()) throw new HttpError(404, 'INVITE_NOT_VALID');
  const existing = await db
    .prepare('SELECT role FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(inv.company_id, user.id)
    .first();
  if (existing) throw new HttpError(409, 'ALREADY_A_MEMBER');
  const now = new Date().toISOString();
  // Claim the code and join in one transaction. The UPDATE only matches an unused, unexpired code, and
  // the INSERT only runs for the user whose claim landed, so two people racing on one code cannot both join.
  await db.batch([
    db
      .prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code_hash = ? AND used_by IS NULL AND expires_at > ?')
      .bind(user.id, now, codeHash, now),
    db
      .prepare(
        `INSERT INTO memberships (company_id, user_id, role, created_at)
         SELECT company_id, ?, role, ? FROM invites WHERE code_hash = ? AND used_by = ? AND used_at = ?`
      )
      .bind(user.id, now, codeHash, user.id, now),
  ]);
  const joined = await db
    .prepare('SELECT role FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(inv.company_id, user.id)
    .first();
  if (!joined) throw new HttpError(404, 'INVITE_NOT_VALID');
  await audit(db, inv.company_id, user.id, 'invite.accept', inv.role);
  return jsonResponse({ ok: true, company: await getCompany(db, inv.company_id), role: inv.role });
}

// ---------------------------------------------------------------- ships

function parseSources(raw: unknown, keys: string[]): Record<string, FieldSource> {
  const out: Record<string, FieldSource> = {};
  if (raw && typeof raw === 'object') {
    for (const k of keys) {
      const v = (raw as Record<string, unknown>)[k];
      out[k] = v === 'official' ? 'official' : 'manual';
    }
  } else {
    for (const k of keys) out[k] = 'manual';
  }
  return out;
}

function shipRowOut(row: Record<string, unknown>): Record<string, unknown> & { field_sources: Record<string, string> } {
  let sources: Record<string, string> = {};
  try {
    sources = JSON.parse(String(row.field_sources ?? '{}'));
  } catch {
    sources = {};
  }
  return { ...row, field_sources: sources };
}

async function listShips(db: D1DatabaseLike, cid: string) {
  const { results } = await db
    .prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM ship_photos p WHERE p.ship_id = s.id) AS photo_count,
              (SELECT p.id FROM ship_photos p WHERE p.ship_id = s.id ORDER BY p.is_primary DESC, p.created_at LIMIT 1) AS primary_photo_id
         FROM ships s WHERE s.company_id = ? ORDER BY s.name`
    )
    .bind(cid)
    .all<Record<string, unknown>>();
  return results.map(shipRowOut);
}

async function getShip(db: D1DatabaseLike, cid: string, sid: string) {
  const row = await db
    .prepare('SELECT * FROM ships WHERE id = ? AND company_id = ?')
    .bind(sid, cid)
    .first<Record<string, unknown>>();
  if (!row) throw new HttpError(404, 'SHIP_NOT_FOUND');
  return shipRowOut(row);
}

export async function triggerNewImoIdentityHarvest(
  env: PagesEnv,
  db: D1DatabaseLike,
  imo: string
): Promise<void> {
  const digits = imo.replace(/\D/g, '');
  if (digits.length !== 7) return;
  await runAgentPipeline(
    { env, db },
    'vessel-identity',
    { kind: 'event', subject: { kind: 'vessel', id: digits }, reason: 'company_new_imo' }
  );
}

async function createShip(
  db: D1DatabaseLike,
  env: PagesEnv,
  user: SessionUser,
  cid: string,
  request: Request,
  lookupOfficial: OfficialLookup | undefined,
  waitUntil?: (p: Promise<unknown>) => void
) {
  const body = await readJson(request);
  const v = validateShipInput(body, false);
  if (!v.ok) throw new HttpError(422, 'VALIDATION_FAILED', { errors: v.errors });
  const dup = await db.prepare('SELECT id FROM ships WHERE company_id = ? AND imo = ?').bind(cid, v.values.imo).first();
  if (dup) throw new HttpError(409, 'SHIP_WITH_THIS_IMO_ALREADY_IN_FLEET');
  const cols = SHIP_COLUMNS.filter((k) => k in v.values);
  const sources = await confirmOfficialSources(v.values, parseSources(body.field_sources, cols), null, lookupOfficial);
  const id = newId('shp');
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO ships (id, company_id, ${cols.join(', ')}, field_sources, created_by, created_at, updated_at)
       VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?, ?, ?, ?)`
    )
    .bind(id, cid, ...cols.map((k) => v.values[k]), JSON.stringify(sources), user.id, now, now)
    .run();
  await audit(db, cid, user.id, 'ship.create', id);
  if (waitUntil && v.values.imo) {
    waitUntil(triggerNewImoIdentityHarvest(env, db, String(v.values.imo)).catch(() => {}));
  }
  return jsonResponse({ ok: true, ship: await getShip(db, cid, id) }, 201);
}

async function patchShip(
  db: D1DatabaseLike,
  user: SessionUser,
  cid: string,
  sid: string,
  request: Request,
  lookupOfficial: OfficialLookup | undefined
) {
  const current = await getShip(db, cid, sid);
  const body = await readJson(request);
  const v = validateShipInput(body, true);
  if (!v.ok) throw new HttpError(422, 'VALIDATION_FAILED', { errors: v.errors });
  const cols = SHIP_COLUMNS.filter((k) => k in v.values);
  if (!cols.length) return jsonResponse({ ok: true, ship: current });
  if (v.values.imo && v.values.imo !== current.imo) {
    const dup = await db
      .prepare('SELECT id FROM ships WHERE company_id = ? AND imo = ? AND id != ?')
      .bind(cid, v.values.imo, sid)
      .first();
    if (dup) throw new HttpError(409, 'SHIP_WITH_THIS_IMO_ALREADY_IN_FLEET');
  }
  const sources = await confirmOfficialSources(
    { ...current, ...v.values },
    { ...(current.field_sources as Record<string, FieldSource>), ...parseSources(body.field_sources, cols) },
    { values: current, sources: current.field_sources },
    lookupOfficial
  );
  await db
    .prepare(`UPDATE ships SET ${cols.map((k) => `${k} = ?`).join(', ')}, field_sources = ?, updated_at = ? WHERE id = ? AND company_id = ?`)
    .bind(...cols.map((k) => v.values[k]), JSON.stringify(sources), new Date().toISOString(), sid, cid)
    .run();
  await audit(db, cid, user.id, 'ship.update', sid);
  return jsonResponse({ ok: true, ship: await getShip(db, cid, sid) });
}

async function deleteShip(db: D1DatabaseLike, env: PagesEnv, user: SessionUser, cid: string, sid: string) {
  await getShip(db, cid, sid);
  const { results } = await db
    .prepare('SELECT storage_key FROM ship_photos WHERE ship_id = ?')
    .bind(sid)
    .all<{ storage_key: string }>();
  if (env.SHIP_PHOTOS) for (const r of results) await env.SHIP_PHOTOS.delete(r.storage_key);
  await db.batch([
    db.prepare('DELETE FROM ship_photos WHERE ship_id = ?').bind(sid),
    db.prepare('DELETE FROM ship_responsibles WHERE ship_id = ? AND company_id = ?').bind(sid, cid),
    db.prepare('DELETE FROM ship_messages WHERE ship_id = ? AND company_id = ?').bind(sid, cid),
    db.prepare('DELETE FROM ship_tasks WHERE ship_id = ? AND company_id = ?').bind(sid, cid),
    db.prepare('DELETE FROM fleet_drafts WHERE ship_id = ? AND company_id = ?').bind(sid, cid),
    db.prepare('DELETE FROM ships WHERE id = ? AND company_id = ?').bind(sid, cid),
  ]);
  await audit(db, cid, user.id, 'ship.delete', sid);
  return jsonResponse({ ok: true });
}

// ---------------------------------------------------------------- photos

async function listPhotos(db: D1DatabaseLike, sid: string) {
  const { results } = await db
    .prepare(
      'SELECT id, view, caption, content_type, bytes, sha256, is_primary, created_at FROM ship_photos WHERE ship_id = ? ORDER BY is_primary DESC, created_at'
    )
    .bind(sid)
    .all();
  return results;
}

async function uploadPhoto(
  db: D1DatabaseLike,
  env: PagesEnv,
  user: SessionUser,
  cid: string,
  sid: string,
  request: Request
) {
  await getShip(db, cid, sid);
  const kv = requireKv(env);
  const url = new URL(request.url);
  const view = url.searchParams.get('view') ?? 'other';
  if (!(SHIP_PHOTO_VIEWS as readonly string[]).includes(view)) throw new HttpError(422, 'INVALID_PHOTO_VIEW');
  const caption = (url.searchParams.get('caption') ?? '').trim().slice(0, 200) || null;
  const { buf, type } = await readImageBody(request, MAX_PHOTO_BYTES);
  const sha = await sha256Hex(buf);
  const same = await db
    .prepare('SELECT id FROM ship_photos WHERE ship_id = ? AND sha256 = ?')
    .bind(sid, sha)
    .first<{ id: string }>();
  if (same) throw new HttpError(409, 'PHOTO_ALREADY_UPLOADED', { photo_id: same.id });
  const count = await db.prepare('SELECT COUNT(*) AS n FROM ship_photos WHERE ship_id = ?').bind(sid).first<{ n: number }>();
  const id = newId('pho');
  const key = `ship-photo/${cid}/${sid}/${id}`;
  await kv.put(key, buf, { metadata: { contentType: type } });
  await db
    .prepare(
      `INSERT INTO ship_photos (id, ship_id, company_id, view, caption, content_type, bytes, sha256, storage_key, is_primary, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, sid, cid, view, caption, type, buf.byteLength, sha, key, Number(count?.n ?? 0) === 0 ? 1 : 0, user.id, new Date().toISOString())
    .run();
  await audit(db, cid, user.id, 'photo.upload', id);
  return jsonResponse({ ok: true, photos: await listPhotos(db, sid), photo_id: id }, 201);
}

async function getPhotoRow(db: D1DatabaseLike, sid: string, pid: string) {
  const row = await db
    .prepare('SELECT id, storage_key, content_type FROM ship_photos WHERE id = ? AND ship_id = ?')
    .bind(pid, sid)
    .first<{ id: string; storage_key: string; content_type: string }>();
  if (!row) throw new HttpError(404, 'PHOTO_NOT_FOUND');
  return row;
}

async function patchPhoto(db: D1DatabaseLike, user: SessionUser, cid: string, sid: string, pid: string, request: Request) {
  await getPhotoRow(db, sid, pid);
  const body = await readJson(request);
  const stmts = [];
  if ('view' in body) {
    if (!(SHIP_PHOTO_VIEWS as readonly string[]).includes(String(body.view))) throw new HttpError(422, 'INVALID_PHOTO_VIEW');
    stmts.push(db.prepare('UPDATE ship_photos SET view = ? WHERE id = ?').bind(String(body.view), pid));
  }
  if ('caption' in body) {
    const c = body.caption ? String(body.caption).trim().slice(0, 200) : null;
    stmts.push(db.prepare('UPDATE ship_photos SET caption = ? WHERE id = ?').bind(c, pid));
  }
  if (body.is_primary === true) {
    stmts.push(db.prepare('UPDATE ship_photos SET is_primary = 0 WHERE ship_id = ?').bind(sid));
    stmts.push(db.prepare('UPDATE ship_photos SET is_primary = 1 WHERE id = ?').bind(pid));
  }
  if (stmts.length) {
    await db.batch(stmts);
    await audit(db, cid, user.id, 'photo.update', pid);
  }
  return jsonResponse({ ok: true, photos: await listPhotos(db, sid) });
}

async function deletePhoto(db: D1DatabaseLike, env: PagesEnv, user: SessionUser, cid: string, sid: string, pid: string) {
  const row = await getPhotoRow(db, sid, pid);
  if (env.SHIP_PHOTOS) await env.SHIP_PHOTOS.delete(row.storage_key);
  await db.batch([
    db.prepare('DELETE FROM ship_photo_notes WHERE photo_id = ?').bind(pid),
    db.prepare('DELETE FROM ship_photos WHERE id = ?').bind(pid),
  ]);
  await audit(db, cid, user.id, 'photo.delete', pid);
  return jsonResponse({ ok: true, photos: await listPhotos(db, sid) });
}

// ---------------------------------------------------------------- photo damage note (prompt 27 A.8)

async function getPhotoNote(db: D1DatabaseLike, pid: string) {
  await ensureD1Schema(db);
  return (
    (await db
      .prepare(
        `SELECT n.photo_id, n.kind, n.note, n.drafted_by_model, n.confirmed_by, u.display_name AS confirmed_by_name, n.confirmed_at
           FROM ship_photo_notes n LEFT JOIN users u ON u.id = n.confirmed_by WHERE n.photo_id = ?`
      )
      .bind(pid)
      .first()) ?? null
  );
}

/** Asks the vision model for a draft. Nothing is stored; the member confirms or rewrites it. */
async function draftPhotoNote(env: PagesEnv, request: Request): Promise<Response> {
  const blocked = await guardPaidEndpoint({ request, env, params: {} }, 'vision');
  if (blocked) return blocked;
  const parsed = PhotoNoteDraftBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(400, 'IMAGE_DATA_URL_REQUIRED');
  if (!env.AI) throw new HttpError(503, 'AI_BINDING_MISSING');
  let draft;
  try {
    draft = await runPhotoNoteAgent(env.AI, parsed.data.image, parsed.data.locale);
  } catch (err) {
    throw new HttpError(502, 'AI_RUN_FAILED', { detail: String(err).slice(0, 200) });
  }
  if (!draft) throw new HttpError(502, 'NO_READING', { model: PHOTO_NOTE_MODEL });
  const reply = { ok: true, draft, model: PHOTO_NOTE_MODEL, stored: false } satisfies PhotoNoteDraftReply;
  return jsonResponse(reply);
}

async function savePhotoNote(db: D1DatabaseLike, user: SessionUser, cid: string, sid: string, pid: string, request: Request) {
  const parsed = SavePhotoNoteBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(422, 'INVALID_PHOTO_NOTE');
  await ensureD1Schema(db);
  const { kind, note, drafted_by_model } = parsed.data;
  await db
    .prepare(
      `INSERT INTO ship_photo_notes (photo_id, ship_id, company_id, kind, note, drafted_by_model, confirmed_by, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(photo_id) DO UPDATE SET kind = excluded.kind, note = excluded.note, drafted_by_model = excluded.drafted_by_model,
         confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at`
    )
    .bind(pid, sid, cid, kind, note, drafted_by_model, user.id, new Date().toISOString())
    .run();
  await audit(db, cid, user.id, 'photo.note', pid);
  return jsonResponse({ ok: true, note: await getPhotoNote(db, pid) });
}

// ---------------------------------------------------------------- ship chat, tasks, activity (prompt 27 A.9)

async function listShipMessages(db: D1DatabaseLike, sid: string, before: string | null) {
  await ensureD1Schema(db);
  const { results } = await db
    .prepare(
      `SELECT m.id, m.author_id, u.display_name AS author_name, m.body, m.created_at
         FROM ship_messages m LEFT JOIN users u ON u.id = m.author_id
        WHERE m.ship_id = ? AND (? IS NULL OR m.created_at < ?)
        ORDER BY m.created_at DESC LIMIT ?`
    )
    .bind(sid, before, before, SHIP_MESSAGES_PAGE)
    .all();
  return [...results].reverse();
}

async function postShipMessage(db: D1DatabaseLike, user: SessionUser, cid: string, sid: string, request: Request) {
  const parsed = PostShipMessageBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(422, 'INVALID_MESSAGE');
  await ensureD1Schema(db);
  const id = newId('msg');
  await db
    .prepare('INSERT INTO ship_messages (id, company_id, ship_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, cid, sid, user.id, parsed.data.body, new Date().toISOString())
    .run();
  await audit(db, cid, user.id, 'message.post', id);
  return jsonResponse({ ok: true, messages: await listShipMessages(db, sid, null) }, 201);
}

async function listShipTasks(db: D1DatabaseLike, sid: string) {
  await ensureD1Schema(db);
  const { results } = await db
    .prepare(
      `SELECT t.id, t.title, t.assignee_id, a.display_name AS assignee_name, t.due_date, t.status, t.created_by,
              c.display_name AS created_by_name, t.created_at, t.done_at
         FROM ship_tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users c ON c.id = t.created_by
        WHERE t.ship_id = ?
        ORDER BY CASE t.status WHEN 'open' THEN 0 ELSE 1 END, COALESCE(t.due_date, '9999-12-31'), t.created_at`
    )
    .bind(sid)
    .all();
  return results;
}

async function assertAssignee(db: D1DatabaseLike, cid: string, assignee: string | null | undefined) {
  if (!assignee) return;
  const m = await db.prepare('SELECT 1 AS ok FROM memberships WHERE company_id = ? AND user_id = ?').bind(cid, assignee).first();
  if (!m) throw new HttpError(422, 'ASSIGNEE_NOT_A_MEMBER');
}

async function createShipTask(db: D1DatabaseLike, user: SessionUser, cid: string, sid: string, request: Request) {
  const parsed = CreateShipTaskBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(422, 'INVALID_TASK');
  await ensureD1Schema(db);
  await assertAssignee(db, cid, parsed.data.assignee_id);
  const id = newId('tsk');
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO ship_tasks (id, company_id, ship_id, title, assignee_id, due_date, status, created_by, created_at, updated_at, done_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, NULL)`
    )
    .bind(id, cid, sid, parsed.data.title, parsed.data.assignee_id, parsed.data.due_date, user.id, now, now)
    .run();
  await audit(db, cid, user.id, 'task.create', id);
  return jsonResponse({ ok: true, tasks: await listShipTasks(db, sid) }, 201);
}

/** Fleet managers change anything; the assignee may only mark their own task done or open again. */
async function patchShipTask(
  db: D1DatabaseLike,
  user: SessionUser,
  role: CompanyRole,
  cid: string,
  sid: string,
  tid: string,
  request: Request
) {
  const parsed = PatchShipTaskBodySchema.safeParse(await readJson(request));
  if (!parsed.success) throw new HttpError(422, 'INVALID_TASK');
  await ensureD1Schema(db);
  const task = await db
    .prepare('SELECT id, assignee_id, status FROM ship_tasks WHERE id = ? AND ship_id = ? AND company_id = ?')
    .bind(tid, sid, cid)
    .first<{ id: string; assignee_id: string | null; status: string }>();
  if (!task) throw new HttpError(404, 'TASK_NOT_FOUND');
  const body = parsed.data;
  const onlyStatus = Object.keys(body).length === 1 && body.status !== undefined;
  const isManager = roleAtLeast(role, 'fleet_manager');
  if (!isManager && !(onlyStatus && task.assignee_id === user.id)) {
    throw new HttpError(403, 'ROLE_TOO_LOW', { required: 'fleet_manager' });
  }
  if (body.assignee_id !== undefined) await assertAssignee(db, cid, body.assignee_id);
  const now = new Date().toISOString();
  const sets: string[] = ['updated_at = ?'];
  const vals: unknown[] = [now];
  if (body.title !== undefined) {
    sets.push('title = ?');
    vals.push(body.title);
  }
  if (body.assignee_id !== undefined) {
    sets.push('assignee_id = ?');
    vals.push(body.assignee_id);
  }
  if (body.due_date !== undefined) {
    sets.push('due_date = ?');
    vals.push(body.due_date);
  }
  if (body.status !== undefined) {
    sets.push('status = ?', 'done_at = ?');
    vals.push(body.status, body.status === 'done' ? now : null);
  }
  await db.prepare(`UPDATE ship_tasks SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, tid).run();
  const action =
    body.status === 'done' && task.status !== 'done' ? 'task.done' : body.status === 'open' && task.status === 'done' ? 'task.reopen' : 'task.update';
  await audit(db, cid, user.id, action, tid);
  return jsonResponse({ ok: true, tasks: await listShipTasks(db, sid) });
}

/**
 * What members see happening: the audit rows for ships, photos, messages and tasks (never invites,
 * roles or company settings, which stay in the admin audit log). With `ship`, only that ship's rows.
 */
async function activityFeed(db: D1DatabaseLike, cid: string, shipId: string | null) {
  await ensureD1Schema(db);
  const actions = FEED_ACTIONS.map(() => '?').join(', ');
  const shipFilter = shipId
    ? `AND (a.target = ? OR a.target IN (SELECT id FROM ship_photos WHERE ship_id = ?)
            OR a.target IN (SELECT id FROM ship_messages WHERE ship_id = ?) OR a.target IN (SELECT id FROM ship_tasks WHERE ship_id = ?))`
    : '';
  const binds: unknown[] = [cid, ...FEED_ACTIONS];
  if (shipId) binds.push(shipId, shipId, shipId, shipId);
  const { results } = await db
    .prepare(
      `SELECT a.action, a.target, a.at, u.display_name FROM company_audit a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.company_id = ? AND a.action IN (${actions}) ${shipFilter}
        ORDER BY a.at DESC LIMIT 100`
    )
    .bind(...binds)
    .all();
  return results;
}

// ---------------------------------------------------------------- competitor overlap (prompt 26.4 / 22.2)

async function competitorOverlap(db: D1DatabaseLike, cid: string, request: Request): Promise<Response> {
  await ensureD1Schema(db);
  const url = new URL(request.url);
  const locale = pickOverlapLocale(url.searchParams.get('locale'));
  const nowMs = Date.now();
  const cutoffIso = new Date(nowMs - COMPETITOR_OVERLAP_TARGET_DAYS * 86_400_000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const [covRow, callRow] = await Promise.all([
    db.prepare('SELECT MIN(day_utc) AS first_day FROM ais_history_coverage').first<{ first_day: string | null }>(),
    db.prepare('SELECT MIN(arrived_utc) AS first_call FROM ais_port_calls').first<{ first_call: string | null }>(),
  ]);

  const candidates: string[] = [];
  if (covRow?.first_day) candidates.push(`${covRow.first_day}T00:00:00.000Z`);
  if (callRow?.first_call) candidates.push(callRow.first_call);
  candidates.sort();
  const earliestRecordedUtc = candidates[0] ?? null;

  // Join AIS port calls strictly to registered company ships by IMO or MMSI — never by ship name or office location.
  const { results } = await db
    .prepare(
      `SELECT p.unlocode, p.arrived_utc, p.ship_type AS ais_ship_type,
              s.company_id, s.ship_type AS company_ship_type,
              c.legal_name, c.short_code
         FROM ais_port_calls p
         JOIN ships s
           ON (p.imo IS NOT NULL AND p.imo != '' AND s.imo = p.imo)
           OR ((p.imo IS NULL OR p.imo = '' OR s.imo != p.imo) AND s.mmsi IS NOT NULL AND s.mmsi != '' AND s.mmsi = p.mmsi)
         JOIN companies c ON c.id = s.company_id
        WHERE p.arrived_utc >= ? AND p.arrived_utc <= ?`
    )
    .bind(cutoffIso, nowIso)
    .all<{
      unlocode: string;
      arrived_utc: string;
      ais_ship_type: number | null;
      company_id: string;
      company_ship_type: string | null;
      legal_name: string;
      short_code: string | null;
    }>();

  const matchedCalls = (results ?? []).map((r) => ({
    companyId: r.company_id,
    legalName: r.legal_name,
    shortCode: r.short_code ?? null,
    unlocode: r.unlocode,
    arrivedUtc: r.arrived_utc,
    companyShipType: r.company_ship_type ?? null,
    aisShipType: r.ais_ship_type === null || r.ais_ship_type === undefined ? null : Number(r.ais_ship_type),
  }));

  const reply = computeCompetitorOverlap({
    companyId: cid,
    locale,
    nowMs,
    earliestRecordedUtc,
    matchedCalls,
  }) satisfies CompetitorOverlapReply;

  return jsonResponse(reply);
}

// ---------------------------------------------------------------- router

const ID = '([A-Za-z0-9_-]{4,64})';

export async function handleCompanyApi(
  request: Request,
  env: PagesEnv,
  pathname: string,
  waitUntil?: (p: Promise<unknown>) => void,
  /** The official record used to check a saved ship; tests pass their own. */
  lookupOfficial?: OfficialLookup
): Promise<Response | null> {
  const isAuth = pathname.startsWith('/api/v1/auth/');
  const isCompany = pathname === '/api/v1/companies' || pathname.startsWith('/api/v1/companies/');
  const isInvite = pathname === '/api/v1/invites/accept';
  const isPublicShowcase = pathname.startsWith('/api/v1/public/fleet/');
  if (!isAuth && !isCompany && !isInvite && !isPublicShowcase) return null;
  const method = request.method.toUpperCase();
  try {
    if (method !== 'GET' && method !== 'HEAD') assertSameOrigin(request);
    const db = await requireDb(env);

    if (pathname === '/api/v1/auth/register' && method === 'POST') return await register(db, request);
    if (pathname === '/api/v1/auth/login' && method === 'POST') return await login(db, request);
    if (pathname === '/api/v1/auth/logout' && method === 'POST') return await logout(db, request);
    if (pathname === '/api/v1/auth/me' && method === 'GET') {
      const user = await currentUser(db, request);
      if (!user) return jsonResponse({ ok: true, user: null, companies: [] });
      return jsonResponse({ ok: true, user, companies: await myCompanies(db, user) });
    }

    if (isPublicShowcase) {
      const pm = /^\/api\/v1\/public\/fleet\/([a-z0-9-]{3,40})$/.exec(pathname);
      if (!pm || (method !== 'GET' && method !== 'HEAD')) throw new HttpError(404, 'PUBLIC_PAGE_NOT_FOUND');
      return await publicShowcaseResponse(db, pm[1]);
    }

    const user = await requireUser(db, request);

    if (isInvite && method === 'POST') return await acceptInvite(db, user, request);
    if (pathname === '/api/v1/companies') {
      if (method === 'GET') return jsonResponse({ ok: true, companies: await myCompanies(db, user) });
      if (method === 'POST') return await createCompany(db, user, request);
    }

    let m = new RegExp(`^/api/v1/companies/${ID}$`).exec(pathname);
    if (m) {
      const cid = m[1];
      if (method === 'GET') {
        const role = await requireMember(db, user, cid);
        return jsonResponse({ ok: true, company: await getCompany(db, cid), role });
      }
      if (method === 'PATCH') {
        await requireMember(db, user, cid, 'admin');
        return await patchCompany(db, user, cid, request);
      }
      if (method === 'DELETE') {
        await requireMember(db, user, cid, 'owner');
        const { results } = await db
          .prepare('SELECT storage_key FROM ship_photos WHERE company_id = ?')
          .bind(cid)
          .all<{ storage_key: string }>();
        if (env.SHIP_PHOTOS) {
          for (const r of results) await env.SHIP_PHOTOS.delete(r.storage_key);
          await env.SHIP_PHOTOS.delete(`company-logo/${cid}`);
        }
        await db.batch([
          db.prepare('DELETE FROM ship_photos WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM ship_responsibles WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM ship_messages WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM ship_tasks WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM ships WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM invites WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM company_public_pages WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM fleet_drafts WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM memberships WHERE company_id = ?').bind(cid),
          db.prepare('DELETE FROM companies WHERE id = ?').bind(cid),
        ]);
        return jsonResponse({ ok: true });
      }
    }

    m = new RegExp(`^/api/v1/companies/${ID}/public-page$`).exec(pathname);
    if (m) {
      const cid = m[1];
      if (method === 'GET') {
        await requireMember(db, user, cid);
        return jsonResponse({ ok: true, page: await getPublicPageSettings(db, cid) });
      }
      if (method === 'PUT') {
        await requireMember(db, user, cid, 'admin');
        return await savePublicPageSettings(db, user, cid, await readJson(request));
      }
    }

    m = new RegExp(`^/api/v1/companies/${ID}/port-calls$`).exec(pathname);
    if (m && method === 'GET') {
      await requireMember(db, user, m[1]);
      return await getCompanyPortCalls(db, m[1]);
    }
    m = new RegExp(`^/api/v1/companies/${ID}/drafts$`).exec(pathname);
    if (m) {
      const cid = m[1];
      if (method === 'GET') {
        await requireMember(db, user, cid);
        return await getFleetDrafts(db, cid);
      }
      if (method === 'POST') {
        await requireMember(db, user, cid, 'fleet_manager');
        return await submitFleetDrafts(db, user, cid, await readJson(request));
      }
    }

    m = new RegExp(`^/api/v1/companies/${ID}/drafts/${ID}/(approve|dismiss)$`).exec(pathname);
    if (m && method === 'POST') {
      await requireMember(db, user, m[1], 'fleet_manager');
      return await decideFleetDraft(db, user, m[1], m[2], m[3] as 'approve' | 'dismiss', await readJson(request));
    }

    m = new RegExp(`^/api/v1/companies/${ID}/logo$`).exec(pathname);
    if (m) {
      const cid = m[1];
      if (method === 'GET') {
        await requireMember(db, user, cid);
        const kv = requireKv(env);
        const v = await kv.get(`company-logo/${cid}`, 'arrayBuffer');
        if (!v) throw new HttpError(404, 'LOGO_NOT_FOUND');
        return imageResponse(v, sniffImage(new Uint8Array(v)) ?? 'application/octet-stream');
      }
      if (method === 'PUT') {
        await requireMember(db, user, cid, 'admin');
        const kv = requireKv(env);
        const { buf } = await readImageBody(request, MAX_LOGO_BYTES);
        await kv.put(`company-logo/${cid}`, buf);
        await db.prepare('UPDATE companies SET logo_key = ?, updated_at = ? WHERE id = ?').bind(`company-logo/${cid}`, new Date().toISOString(), cid).run();
        await audit(db, cid, user.id, 'company.logo', null);
        return jsonResponse({ ok: true, company: await getCompany(db, cid) });
      }
    }

    m = new RegExp(`^/api/v1/companies/${ID}/members$`).exec(pathname);
    if (m && method === 'GET') {
      await requireMember(db, user, m[1]);
      return jsonResponse({ ok: true, members: await listMembers(db, m[1]) });
    }
    m = new RegExp(`^/api/v1/companies/${ID}/members/${ID}$`).exec(pathname);
    if (m) {
      const myRole = await requireMember(db, user, m[1]);
      if (method === 'PATCH') {
        if (!roleAtLeast(myRole, 'admin')) throw new HttpError(403, 'ROLE_TOO_LOW', { required: 'admin' });
        return await changeMemberRole(db, user, myRole, m[1], m[2], request);
      }
      if (method === 'DELETE') return await removeMember(db, user, myRole, m[1], m[2]);
    }
    m = new RegExp(`^/api/v1/companies/${ID}/members/${ID}/ships$`).exec(pathname);
    if (m && method === 'PUT') {
      await requireMember(db, user, m[1], 'fleet_manager');
      return await setMemberShips(db, user, m[1], m[2], request);
    }

    m = new RegExp(`^/api/v1/companies/${ID}/invites$`).exec(pathname);
    if (m) {
      const myRole = await requireMember(db, user, m[1], 'admin');
      if (method === 'GET') return jsonResponse({ ok: true, invites: await listInvites(db, m[1]) });
      if (method === 'POST') return await createInvite(db, user, myRole, m[1], request);
    }
    m = new RegExp(`^/api/v1/companies/${ID}/invites/([0-9a-f]{16})$`).exec(pathname);
    if (m && method === 'DELETE') {
      await requireMember(db, user, m[1], 'admin');
      await db
        .prepare("DELETE FROM invites WHERE company_id = ? AND substr(code_hash, 1, 16) = ? AND used_by IS NULL")
        .bind(m[1], m[2])
        .run();
      await audit(db, m[1], user.id, 'invite.revoke', m[2]);
      return jsonResponse({ ok: true, invites: await listInvites(db, m[1]) });
    }

    m = new RegExp(`^/api/v1/companies/${ID}/audit$`).exec(pathname);
    if (m && method === 'GET') {
      await requireMember(db, user, m[1], 'admin');
      const { results } = await db
        .prepare(
          `SELECT a.action, a.target, a.at, u.display_name FROM company_audit a LEFT JOIN users u ON u.id = a.user_id
            WHERE a.company_id = ? ORDER BY a.at DESC LIMIT 100`
        )
        .bind(m[1])
        .all();
      return jsonResponse({ ok: true, entries: results });
    }

    m = new RegExp(`^/api/v1/companies/${ID}/competitors/overlap$`).exec(pathname);
    if (m && method === 'GET') {
      await requireMember(db, user, m[1]);
      return await competitorOverlap(db, m[1], request);
    }

    m = new RegExp(`^/api/v1/companies/${ID}/activity$`).exec(pathname);
    if (m && method === 'GET') {
      await requireMember(db, user, m[1]);
      const ship = new URL(request.url).searchParams.get('ship');
      if (ship) await getShip(db, m[1], ship);
      return jsonResponse({ ok: true, entries: await activityFeed(db, m[1], ship) });
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/messages$`).exec(pathname);
    if (m) {
      const [, cid, sid] = m;
      await requireMember(db, user, cid);
      await getShip(db, cid, sid);
      if (method === 'GET') {
        const before = new URL(request.url).searchParams.get('before');
        return jsonResponse({ ok: true, messages: await listShipMessages(db, sid, before && !Number.isNaN(Date.parse(before)) ? before : null) });
      }
      if (method === 'POST') return await postShipMessage(db, user, cid, sid, request);
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/messages/${ID}$`).exec(pathname);
    if (m && method === 'DELETE') {
      const [, cid, sid, mid] = m;
      const role = await requireMember(db, user, cid);
      await getShip(db, cid, sid);
      await ensureD1Schema(db);
      const row = await db
        .prepare('SELECT author_id FROM ship_messages WHERE id = ? AND ship_id = ?')
        .bind(mid, sid)
        .first<{ author_id: string }>();
      if (!row) throw new HttpError(404, 'MESSAGE_NOT_FOUND');
      if (row.author_id !== user.id && !roleAtLeast(role, 'admin')) throw new HttpError(403, 'ROLE_TOO_LOW', { required: 'admin' });
      await db.prepare('DELETE FROM ship_messages WHERE id = ?').bind(mid).run();
      await audit(db, cid, user.id, 'message.delete', mid);
      return jsonResponse({ ok: true, messages: await listShipMessages(db, sid, null) });
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/tasks$`).exec(pathname);
    if (m) {
      const [, cid, sid] = m;
      if (method === 'GET') {
        await requireMember(db, user, cid);
        await getShip(db, cid, sid);
        return jsonResponse({ ok: true, tasks: await listShipTasks(db, sid) });
      }
      if (method === 'POST') {
        await requireMember(db, user, cid, 'fleet_manager');
        await getShip(db, cid, sid);
        return await createShipTask(db, user, cid, sid, request);
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/tasks/${ID}$`).exec(pathname);
    if (m) {
      const [, cid, sid, tid] = m;
      if (method === 'PATCH') {
        const role = await requireMember(db, user, cid);
        await getShip(db, cid, sid);
        return await patchShipTask(db, user, role, cid, sid, tid, request);
      }
      if (method === 'DELETE') {
        await requireMember(db, user, cid, 'fleet_manager');
        await getShip(db, cid, sid);
        await ensureD1Schema(db);
        await db.prepare('DELETE FROM ship_tasks WHERE id = ? AND ship_id = ?').bind(tid, sid).run();
        await audit(db, cid, user.id, 'task.delete', tid);
        return jsonResponse({ ok: true, tasks: await listShipTasks(db, sid) });
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships$`).exec(pathname);
    if (m) {
      if (method === 'GET') {
        await requireMember(db, user, m[1]);
        return jsonResponse({ ok: true, ships: await listShips(db, m[1]) });
      }
      if (method === 'POST') {
        await requireMember(db, user, m[1], 'fleet_manager');
        return await createShip(db, env, user, m[1], request, lookupOfficial, waitUntil);
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}$`).exec(pathname);
    if (m) {
      const [, cid, sid] = m;
      if (method === 'GET') {
        await requireMember(db, user, cid);
        return jsonResponse({ ok: true, ship: await getShip(db, cid, sid), photos: await listPhotos(db, sid) });
      }
      if (method === 'PATCH') {
        await requireMember(db, user, cid, 'fleet_manager');
        return await patchShip(db, user, cid, sid, request, lookupOfficial);
      }
      if (method === 'DELETE') {
        await requireMember(db, user, cid, 'admin');
        return await deleteShip(db, env, user, cid, sid);
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/photos$`).exec(pathname);
    if (m) {
      const [, cid, sid] = m;
      if (method === 'GET') {
        await requireMember(db, user, cid);
        await getShip(db, cid, sid);
        return jsonResponse({ ok: true, photos: await listPhotos(db, sid) });
      }
      if (method === 'POST') {
        await requireMember(db, user, cid, 'fleet_manager');
        return await uploadPhoto(db, env, user, cid, sid, request);
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/photos/${ID}/note$`).exec(pathname);
    if (m) {
      const [, cid, sid, pid] = m;
      if (method === 'GET') {
        await requireMember(db, user, cid);
        await getShip(db, cid, sid);
        await getPhotoRow(db, sid, pid);
        return jsonResponse({ ok: true, note: await getPhotoNote(db, pid) });
      }
      await requireMember(db, user, cid, 'fleet_manager');
      await getShip(db, cid, sid);
      await getPhotoRow(db, sid, pid);
      if (method === 'PUT') return await savePhotoNote(db, user, cid, sid, pid, request);
      if (method === 'DELETE') {
        await ensureD1Schema(db);
        await db.prepare('DELETE FROM ship_photo_notes WHERE photo_id = ?').bind(pid).run();
        await audit(db, cid, user.id, 'photo.note.delete', pid);
        return jsonResponse({ ok: true, note: null });
      }
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/photos/${ID}/note-draft$`).exec(pathname);
    if (m && method === 'POST') {
      const [, cid, sid, pid] = m;
      await requireMember(db, user, cid, 'fleet_manager');
      await getShip(db, cid, sid);
      await getPhotoRow(db, sid, pid);
      return await draftPhotoNote(env, request);
    }
    m = new RegExp(`^/api/v1/companies/${ID}/ships/${ID}/photos/${ID}$`).exec(pathname);
    if (m) {
      const [, cid, sid, pid] = m;
      if (method === 'GET') {
        await requireMember(db, user, cid);
        await getShip(db, cid, sid);
        const row = await getPhotoRow(db, sid, pid);
        const v = await requireKv(env).get(row.storage_key, 'arrayBuffer');
        if (!v) throw new HttpError(404, 'PHOTO_NOT_FOUND');
        return imageResponse(v, row.content_type);
      }
      await requireMember(db, user, cid, 'fleet_manager');
      await getShip(db, cid, sid);
      if (method === 'PATCH') return await patchPhoto(db, user, cid, sid, pid, request);
      if (method === 'DELETE') return await deletePhoto(db, env, user, cid, sid, pid);
    }

    return jsonResponse({ ok: false, error: 'METHOD_OR_ROUTE_NOT_ALLOWED', method, path: pathname }, 405);
  } catch (err) {
    if (err instanceof HttpError) {
      const retry = err.status === 429 ? Number(err.details?.retry_after_seconds ?? 0) : 0;
      return jsonResponse(
        { ok: false, error: err.code, ...err.details },
        err.status,
        retry > 0 ? { 'Retry-After': String(retry) } : {}
      );
    }
    throw err;
  }
}
