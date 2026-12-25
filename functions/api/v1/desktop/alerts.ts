/**
 * CAELUS Native Desktop — Scoped Alert Source (`GET /api/v1/desktop/alerts`).
 *
 * Returns company-scoped and explicitly public maritime alerts from D1 `events`
 * (`watch_alert`, `conflict`, `regulation_change`) for the signed-in desktop user:
 *  - Strictly requires a verified `caelus_sid` session cookie via `currentUser(env.DB, request)`.
 *  - Query parameters (`company_id`, `userKey`, etc.) NEVER grant access on their own.
 *  - Company-scoped alerts (`payload.company_id` string) are returned only for the caller's
 *    verified `memberships.company_id` rows (optionally narrowed — never widened — by `?company_id=`),
 *    with `affected_company_ships` and `task06_decisions` sanitized strictly to IMOs owned by
 *    that company in `ships`.
 *  - Explicitly public alerts (`payload.company_id === null`, never `subject_kind` in
 *    `company`/`vessel`) are returned with `affected_company_ships: []` and `task06_decisions: []`.
 *  - Fails closed on legacy rows missing `company_id` or rows with malformed `company_id`.
 */
import { ensureD1Schema } from '../../_d1_migrate';
import { jsonResponse, type D1DatabaseLike, type PagesContext } from '../../_shared';
import { sha256Hex } from '../_live_maritime_edge';
import { canonicalJson } from '../agents/_sea_memory';
import type { SeaMemoryEvent } from '../agents/_types';
import { currentUser } from '../company/_auth';

export const DEFAULT_DESKTOP_ALERTS_LIMIT = 50;
export const MAX_DESKTOP_ALERTS_LIMIT = 100;
const MAX_EVENTS_SCAN = 500;

const ALLOWED_ALERT_KINDS = new Set(['watch_alert', 'conflict', 'regulation_change'] as const);
type DesktopAlertKind = 'watch_alert' | 'conflict' | 'regulation_change';

const ISO_8601_UTC_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/;

const ALERT_RESPONSE_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  Vary: 'Cookie',
  'X-Content-Type-Options': 'nosniff',
};

export interface ScopedDesktopAlert {
  readonly id: string;
  readonly kind: DesktopAlertKind;
  readonly subject_kind: string;
  readonly subject_id: string;
  readonly created_utc: string;
  readonly payload: Record<string, unknown>;
}

interface VerifiedDesktopScope {
  readonly userId: string;
  readonly companyIds: ReadonlySet<string>;
  readonly allowedVesselImos: ReadonlySet<string>;
  readonly allowedImosByCompany: ReadonlyMap<string, ReadonlySet<string>>;
}

function normalizeImo(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^IMO\s*/i, '')
    .trim()
    .toUpperCase();
}

function parseSinceUtc(raw: string): { iso: string; ms: number } | null {
  const trimmed = raw.trim();
  const m = ISO_8601_UTC_RE.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const tz = m[8];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  if (tz !== 'Z') {
    const tzHour = Number(tz.slice(1, 3));
    const tzMin = Number(tz.slice(4, 6));
    if (tzHour > 23 || tzMin > 59) return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return { iso: new Date(ms).toISOString(), ms };
}

function parseLimit(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_DESKTOP_ALERTS_LIMIT;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return DEFAULT_DESKTOP_ALERTS_LIMIT;
  return Math.max(1, Math.min(MAX_DESKTOP_ALERTS_LIMIT, Math.trunc(n)));
}

async function resolveVerifiedCompanyScope(
  db: D1DatabaseLike,
  userId: string,
  requestedCompanyId: string | null
): Promise<VerifiedDesktopScope> {
  const authorizedCompanyIds = new Set<string>();
  try {
    const memRes = await db
      .prepare('SELECT company_id FROM memberships WHERE user_id = ?')
      .bind(userId)
      .all<{ company_id: string }>();
    for (const row of memRes.results ?? []) {
      const cid = typeof row.company_id === 'string' ? row.company_id.trim() : '';
      if (cid) authorizedCompanyIds.add(cid);
    }
  } catch {
    return {
      userId,
      companyIds: new Set<string>(),
      allowedVesselImos: new Set<string>(),
      allowedImosByCompany: new Map<string, ReadonlySet<string>>(),
    };
  }

  // Optional `company_id` filter can ONLY narrow within verified memberships, never widen.
  const requested = typeof requestedCompanyId === 'string' ? requestedCompanyId.trim() : '';
  const activeCompanyIds = requested
    ? authorizedCompanyIds.has(requested)
      ? new Set<string>([requested])
      : new Set<string>()
    : authorizedCompanyIds;

  const allowedVesselImos = new Set<string>();
  const allowedImosByCompany = new Map<string, Set<string>>();

  if (activeCompanyIds.size > 0) {
    try {
      const ids = Array.from(activeCompanyIds);
      const placeholders = ids.map(() => '?').join(', ');
      const shipRes = await db
        .prepare(`SELECT company_id, imo FROM ships WHERE company_id IN (${placeholders})`)
        .bind(...ids)
        .all<{ company_id: string; imo: string }>();
      for (const row of shipRes.results ?? []) {
        const cid = typeof row.company_id === 'string' ? row.company_id.trim() : '';
        const imo = normalizeImo(row.imo);
        if (!cid || !imo) continue;
        allowedVesselImos.add(imo);
        let companySet = allowedImosByCompany.get(cid);
        if (!companySet) {
          companySet = new Set<string>();
          allowedImosByCompany.set(cid, companySet);
        }
        companySet.add(imo);
      }
    } catch {
      // Fail closed with empty IMO set if `ships` table cannot be queried
    }
  }

  return {
    userId,
    companyIds: activeCompanyIds,
    allowedVesselImos,
    allowedImosByCompany,
  };
}

function sanitizeCompanyFields(
  payload: Record<string, unknown>,
  allowedVesselImos: ReadonlySet<string> | null,
  forceEmptyArrays: boolean
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...payload };

  if (forceEmptyArrays || 'affected_company_ships' in out) {
    if (!allowedVesselImos || allowedVesselImos.size === 0 || !Array.isArray(out.affected_company_ships)) {
      out.affected_company_ships = [];
    } else {
      out.affected_company_ships = out.affected_company_ships.filter((imo) =>
        allowedVesselImos.has(normalizeImo(imo))
      );
    }
  }

  if (forceEmptyArrays || 'task06_decisions' in out) {
    if (!allowedVesselImos || allowedVesselImos.size === 0 || !Array.isArray(out.task06_decisions)) {
      out.task06_decisions = [];
    } else {
      out.task06_decisions = out.task06_decisions.filter(
        (item) =>
          Boolean(item) &&
          typeof item === 'object' &&
          allowedVesselImos.has(normalizeImo((item as { imo?: unknown }).imo))
      );
    }
  }

  return out;
}

function filterAndSanitizeDesktopAlert(
  ev: SeaMemoryEvent,
  scope: VerifiedDesktopScope
): ScopedDesktopAlert | null {
  if (!ALLOWED_ALERT_KINDS.has(ev.kind as DesktopAlertKind)) {
    return null;
  }

  let rawPayload: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(ev.payload_json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      rawPayload = parsed as Record<string, unknown>;
    }
  } catch {
    rawPayload = null;
  }
  if (!rawPayload) return null;

  // Fail closed on legacy rows missing `company_id`
  if (!Object.prototype.hasOwnProperty.call(rawPayload, 'company_id')) {
    return null;
  }

  const rawCompanyId = rawPayload.company_id;

  // Case 1: Company-scoped alert (`payload.company_id` is a non-empty string)
  if (typeof rawCompanyId === 'string') {
    const ownerCompanyId = rawCompanyId.trim();
    if (!ownerCompanyId || !scope.companyIds.has(ownerCompanyId)) {
      return null;
    }
    if (ev.subject_kind === 'company' && ev.subject_id !== ownerCompanyId) {
      return null;
    }
    const companyImos = scope.allowedImosByCompany.get(ownerCompanyId) ?? new Set<string>();
    if (ev.subject_kind === 'vessel' && !companyImos.has(normalizeImo(ev.subject_id))) {
      return null;
    }
    const sanitized = sanitizeCompanyFields(rawPayload, companyImos, false);
    sanitized.company_id = ownerCompanyId;
    return {
      id: ev.id,
      kind: ev.kind as DesktopAlertKind,
      subject_kind: ev.subject_kind,
      subject_id: ev.subject_id,
      created_utc: ev.created_utc,
      payload: sanitized,
    };
  }

  // Case 2: Explicitly public alert (`payload.company_id === null`, never company/vessel subject)
  if (rawCompanyId === null) {
    if (ev.subject_kind === 'company' || ev.subject_kind === 'vessel') {
      return null;
    }
    const sanitized = sanitizeCompanyFields(rawPayload, null, true);
    sanitized.company_id = null;
    return {
      id: ev.id,
      kind: ev.kind as DesktopAlertKind,
      subject_kind: ev.subject_kind,
      subject_id: ev.subject_id,
      created_utc: ev.created_utc,
      payload: sanitized,
    };
  }

  // Case 3: Malformed `company_id` -> fail closed
  return null;
}

export async function onRequestGet(
  context: PagesContext,
  opts: { nowFn?: () => number } = {}
): Promise<Response> {
  const nowMs = (opts.nowFn ?? Date.now)();
  const fetchedAtUtc = new Date(nowMs).toISOString();
  const db = context.env?.DB;

  if (!db) {
    return jsonResponse({ ok: false, error: 'AUTH_REQUIRED' }, 401, ALERT_RESPONSE_HEADERS);
  }

  await ensureD1Schema(db);

  let user: { id: string } | null = null;
  try {
    user = await currentUser(db, context.request);
  } catch {
    user = null;
  }
  if (!user) {
    return jsonResponse({ ok: false, error: 'AUTH_REQUIRED' }, 401, ALERT_RESPONSE_HEADERS);
  }

  const url = new URL(context.request.url);
  let sinceIso: string | null = null;
  let sinceMs: number | null = null;
  if (url.searchParams.has('since_utc')) {
    const parsedSince = parseSinceUtc(url.searchParams.get('since_utc') ?? '');
    if (!parsedSince) {
      return jsonResponse({ ok: false, error: 'INVALID_SINCE_UTC' }, 400, ALERT_RESPONSE_HEADERS);
    }
    sinceIso = parsedSince.iso;
    sinceMs = parsedSince.ms;
  }

  const limit = parseLimit(url.searchParams.get('limit'));
  const scope = await resolveVerifiedCompanyScope(
    db,
    user.id,
    url.searchParams.get('company_id')
  );

  const scanLimit = Math.min(MAX_EVENTS_SCAN, Math.max(200, limit * 5));
  const queryRes = sinceIso
    ? await db
        .prepare(
          `SELECT id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by
           FROM events
           WHERE kind IN ('watch_alert', 'conflict', 'regulation_change')
             AND created_utc > ?
           ORDER BY created_utc DESC, id DESC
           LIMIT ?`
        )
        .bind(sinceIso, scanLimit)
        .all<SeaMemoryEvent>()
    : await db
        .prepare(
          `SELECT id, kind, subject_kind, subject_id, payload_json, created_utc, consumed_by
           FROM events
           WHERE kind IN ('watch_alert', 'conflict', 'regulation_change')
           ORDER BY created_utc DESC, id DESC
           LIMIT ?`
        )
        .bind(scanLimit)
        .all<SeaMemoryEvent>();

  const alerts: ScopedDesktopAlert[] = [];
  for (const ev of queryRes.results ?? []) {
    if (sinceMs !== null) {
      const evMs = Date.parse(ev.created_utc);
      if (!Number.isFinite(evMs) || evMs <= sinceMs) continue;
    }
    const safe = filterAndSanitizeDesktopAlert(ev, scope);
    if (safe) {
      alerts.push(safe);
      if (alerts.length >= limit) break;
    }
  }

  let cursorUtc = sinceIso ?? fetchedAtUtc;
  if (alerts.length > 0) {
    cursorUtc = alerts.reduce(
      (latest, item) => (item.created_utc > latest ? item.created_utc : latest),
      alerts[0].created_utc
    );
  }

  const sourceSha256 = await sha256Hex(canonicalJson(alerts));

  return jsonResponse(
    {
      ok: true,
      alerts,
      count: alerts.length,
      fetched_at_utc: fetchedAtUtc,
      cursor_utc: cursorUtc,
      source_sha256: sourceSha256,
      company_ids_count: scope.companyIds.size,
    },
    200,
    ALERT_RESPONSE_HEADERS
  );
}
