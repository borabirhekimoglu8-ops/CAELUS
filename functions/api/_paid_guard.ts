import { jsonResponse, type D1DatabaseLike, type PagesContext, type RateLimiterLike } from './_shared';
import { isDesktopAppOrigin } from './_desktop_origin';

// ---------------------------------------------------------------------------
// Guard for the endpoints that spend paid quota (Workers AI, Hugging Face, paid ship-data APIs).
//
// Three checks, cheapest first:
//   1. Same-origin: a browser request sent from another website is refused. Requests with no
//      Origin / Sec-Fetch-Site header (CLI tools, scripts, tests) pass this check.
//   2. Per-IP burst limit: Cloudflare Workers Rate Limiting binding, one per endpoint group,
//      keyed by the caller's IP (CF-Connecting-IP). Limits live in wrangler.jsonc. Chat and
//      translation have no binding here: their per-IP limit and origin allowlist already run in
//      functions/api/_ai_guard.ts (AI_RATE_LIMITER), so this guard only adds the daily budget.
//   3. Daily budget for the whole site: one D1 row per endpoint group per UTC day. Once the cap
//      is reached the endpoint answers 429 until midnight UTC, so a flood of requests from many
//      IPs can cost at most one day's cap. If D1 errors, the most expensive groups (BUDGET_FAIL_CLOSED)
//      answer 503 instead of running without a cap; the other groups keep working.
//
// When a binding is missing (local dev, Vitest, the E2E preview server) its check is skipped.
// ---------------------------------------------------------------------------

export type PaidKind = 'chat' | 'translate' | 'fleet' | 'vision' | 'image3d' | 'ship3d';

/** Site-wide calls allowed per UTC day for each group. */
export const DAILY_CAPS: Record<PaidKind, number> = {
  chat: 300,
  translate: 600,
  fleet: 1500,
  vision: 300,
  image3d: 60,
  // The GPU service itself stops at 40 jobs a day; counting here keeps one visitor from using them all.
  ship3d: 40,
};

/**
 * Groups that stop (503) rather than run uncapped when the daily budget cannot be read from D1.
 * The GPU 3D jobs cost the most per call, so a D1 outage must not lift their daily cap.
 */
export const BUDGET_FAIL_CLOSED: ReadonlySet<PaidKind> = new Set<PaidKind>(['image3d', 'ship3d']);

/**
 * Per-IP limits are set in the `ratelimits` list of wrangler.jsonc and
 * deploy/cloudflare/wrangler.app.jsonc (per minute): fleet 20, vision 6, image3d 3, ship3d 2.
 * Chat and translate use AI_RATE_LIMITER through functions/api/_ai_guard.ts instead.
 */
const LIMITER_BINDING: Partial<Record<PaidKind, 'RL_FLEET' | 'RL_VISION' | 'RL_IMAGE3D' | 'RL_SHIP3D'>> = {
  fleet: 'RL_FLEET',
  vision: 'RL_VISION',
  image3d: 'RL_IMAGE3D',
  ship3d: 'RL_SHIP3D',
};

export type GuardVerdict =
  | { ok: true }
  | {
      ok: false;
      status: 403 | 429 | 503;
      error: 'CROSS_ORIGIN_REJECTED' | 'RATE_LIMITED' | 'DAILY_BUDGET_REACHED' | 'BUDGET_UNAVAILABLE';
      retryAfterSeconds?: number;
    };

export function isCrossSiteBrowserRequest(request: Request): boolean {
  const ownOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  // 'null' is what sandboxed frames and file:// pages send: never our own pages.
  if (origin && origin !== ownOrigin && !isDesktopAppOrigin(origin)) return true;
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return true;
  return false;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP')?.trim() ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

const usageTableReady = new WeakSet<object>();

async function ensureUsageTable(db: D1DatabaseLike): Promise<void> {
  if (usageTableReady.has(db)) return;
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS paid_api_usage (day TEXT NOT NULL, kind TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind))'
    )
    .run();
  usageTableReady.add(db);
}

/** Adds one call to today's counter and returns the new total. */
export async function countDailyCall(db: D1DatabaseLike, kind: PaidKind, now = new Date()): Promise<number> {
  await ensureUsageTable(db);
  const day = now.toISOString().slice(0, 10);
  const row = await db
    .prepare(
      'INSERT INTO paid_api_usage (day, kind, calls) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET calls = calls + 1 RETURNING calls'
    )
    .bind(day, kind)
    .first<{ calls: number }>();
  const calls = Number(row?.calls ?? 1);
  if (calls === 1) {
    // First call of the day: drop counters older than a week.
    const cutoff = new Date(now.getTime() - 7 * 86400_000).toISOString().slice(0, 10);
    await db.prepare('DELETE FROM paid_api_usage WHERE day < ?').bind(cutoff).run();
  }
  return calls;
}

/** Today's counter without adding to it (0 when nothing was counted yet). */
export async function readDailyCalls(db: D1DatabaseLike, kind: PaidKind, now = new Date()): Promise<number> {
  await ensureUsageTable(db);
  const row = await db
    .prepare('SELECT calls FROM paid_api_usage WHERE day = ? AND kind = ?')
    .bind(now.toISOString().slice(0, 10), kind)
    .first<{ calls: number }>();
  return Number(row?.calls ?? 0);
}

function secondsToUtcMidnight(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

// Tracks requests already approved by `checkPaidCall` so invoking the guard in both
// `deploy/cloudflare/worker-app.ts` and standalone Pages Functions handlers is idempotent
// (never double-counts D1 daily usage or rate-limiter tokens for the same Request instance).
const approvedRequests = new WeakSet<Request>();

export async function checkPaidCall(context: PagesContext, kind: PaidKind, now = new Date()): Promise<GuardVerdict> {
  const { request, env } = context;
  if (approvedRequests.has(request)) {
    return { ok: true };
  }
  if (isCrossSiteBrowserRequest(request)) {
    return { ok: false, status: 403, error: 'CROSS_ORIGIN_REJECTED' };
  }

  const binding = LIMITER_BINDING[kind];
  const limiter = binding ? (env?.[binding] as RateLimiterLike | undefined) : undefined;
  if (limiter && typeof limiter.limit === 'function') {
    try {
      const { success } = await limiter.limit({ key: `${kind}:${clientIp(request)}` });
      if (!success) return { ok: false, status: 429, error: 'RATE_LIMITED', retryAfterSeconds: 60 };
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', event: 'caelus_rate_limiter_error', kind, message: String(err) }));
    }
  }

  if (env?.DB) {
    try {
      const calls = await countDailyCall(env.DB, kind, now);
      if (calls > DAILY_CAPS[kind]) {
        return { ok: false, status: 429, error: 'DAILY_BUDGET_REACHED', retryAfterSeconds: secondsToUtcMidnight(now) };
      }
    } catch (err) {
      console.error(JSON.stringify({ level: 'error', event: 'caelus_paid_budget_error', kind, message: String(err) }));
      // The costliest groups stop while the budget cannot be checked; the others keep working
      // and still have the per-IP limit.
      if (BUDGET_FAIL_CLOSED.has(kind)) {
        return { ok: false, status: 503, error: 'BUDGET_UNAVAILABLE', retryAfterSeconds: 60 };
      }
    }
  }

  approvedRequests.add(request);
  return { ok: true };
}

export function guardResponse(verdict: Exclude<GuardVerdict, { ok: true }>, kind: PaidKind): Response {
  const headers: Record<string, string> = {};
  if (verdict.retryAfterSeconds) headers['Retry-After'] = String(verdict.retryAfterSeconds);
  return jsonResponse({ ok: false, error: verdict.error, scope: kind }, verdict.status, headers);
}

/** Runs the guard and returns a ready error response, or null when the call may go ahead. */
export async function guardPaidEndpoint(context: PagesContext, kind: PaidKind): Promise<Response | null> {
  const verdict = await checkPaidCall(context, kind);
  return verdict.ok ? null : guardResponse(verdict, kind);
}
