import type { D1DatabaseLike, PagesEnv } from '../../_shared';
import { isCompanyRole, roleAtLeast, type CompanyRole } from '../../../../src/domain/company/shipFields';
import { schemaStatements } from './_schema';
import { isDesktopAppOrigin } from '../../_desktop_origin';

// ---------------------------------------------------------------------------
// Accounts, sessions and company roles for the CAELUS company ecosystem.
// Passwords: PBKDF2-SHA256 (100k iterations, the Workers maximum) with a random salt.
// Sessions: random 256-bit token in an HttpOnly cookie; only its SHA-256 is stored in D1.
// ---------------------------------------------------------------------------

export const SESSION_COOKIE = 'caelus_sid';
export const SESSION_DAYS = 30;
export const PBKDF2_ITERATIONS = 100_000;

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    public details?: Record<string, unknown>
  ) {
    super(code);
  }
}

const enc = new TextEncoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes = 32): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return b64url(a);
}

export function newId(prefix: string): string {
  return `${prefix}_${randomToken(12)}`;
}

export async function sha256Hex(data: string | ArrayBuffer | Uint8Array): Promise<string> {
  const buf = typeof data === 'string' ? enc.encode(data) : data;
  const d = await crypto.subtle.digest('SHA-256', buf as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password: string, saltB64?: string, iterations = PBKDF2_ITERATIONS) {
  const salt = saltB64 ?? randomToken(16);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations },
    key,
    256
  );
  return { hash: b64url(new Uint8Array(bits)), salt, iterations };
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const schemaReady = new WeakSet<object>();

export async function requireDb(env: PagesEnv): Promise<D1DatabaseLike> {
  const db = env.DB;
  if (!db) throw new HttpError(503, 'COMPANY_STORAGE_NOT_CONFIGURED');
  if (!schemaReady.has(db)) {
    await db.batch(schemaStatements().map((s) => db.prepare(s)));
    schemaReady.add(db);
  }
  return db;
}

export function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export function sessionCookie(token: string, request: Request, maxAgeSeconds = SESSION_DAYS * 86400): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export interface SessionUser {
  id: string;
  email: string;
  display_name: string;
}

export async function createSession(db: D1DatabaseLike, userId: string): Promise<string> {
  const token = randomToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), userId, expires.toISOString(), now.toISOString())
    .run();
  return token;
}

export async function currentUser(db: D1DatabaseLike, request: Request): Promise<SessionUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length < 20) return null;
  const row = await db
    .prepare(
      'SELECT u.id, u.email, u.display_name, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'
    )
    .bind(await sha256Hex(token))
    .first<SessionUser & { expires_at: string }>();
  if (!row || row.expires_at < new Date().toISOString()) return null;
  return { id: row.id, email: row.email, display_name: row.display_name };
}

export async function requireUser(db: D1DatabaseLike, request: Request): Promise<SessionUser> {
  const u = await currentUser(db, request);
  if (!u) throw new HttpError(401, 'SIGN_IN_REQUIRED');
  return u;
}

/** The caller's role in the company, or 404 when they are not a member (no existence leak). */
export async function requireMember(
  db: D1DatabaseLike,
  user: SessionUser,
  companyId: string,
  minRole: CompanyRole = 'viewer'
): Promise<CompanyRole> {
  const row = await db
    .prepare('SELECT role FROM memberships WHERE company_id = ? AND user_id = ?')
    .bind(companyId, user.id)
    .first<{ role: string }>();
  if (!row || !isCompanyRole(row.role)) throw new HttpError(404, 'COMPANY_NOT_FOUND');
  if (!roleAtLeast(row.role, minRole)) throw new HttpError(403, 'ROLE_TOO_LOW', { required: minRole, role: row.role });
  return row.role;
}

/**
 * Cookie-authenticated writes must come from our own pages. SameSite=Lax already blocks
 * cross-site POSTs carrying the cookie; this also rejects a foreign Origin outright.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('Origin');
  if (!origin) return;
  if (origin !== new URL(request.url).origin && !isDesktopAppOrigin(origin)) {
    throw new HttpError(403, 'CROSS_ORIGIN_WRITE_REJECTED');
  }
}

export async function audit(db: D1DatabaseLike, companyId: string, userId: string, action: string, target: string | null) {
  await db
    .prepare('INSERT INTO company_audit (id, company_id, user_id, action, target, at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(newId('aud'), companyId, userId, action, target, new Date().toISOString())
    .run();
}
