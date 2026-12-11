import { jsonResponse, type D1DatabaseLike, type PagesContext, type RateLimiterLike } from './_shared';

// ---------------------------------------------------------------------------
// Guard for the endpoints that spend paid quota (Workers AI, Hugging Face, paid ship-data APIs).
//
// Three checks, cheapest first:
//   1. Same-origin: a browser request sent from another website is refused. Requests with no
//      Origin / Sec-Fetch-Site header (CLI tools, scripts, tests) pass this check.
//   2. Per-IP burst limit: Cloudflare Workers Rate Limiting binding, one per endpoint group,
//      keyed by the caller's IP (CF-Connecting-IP). Limits live in wrangler.jsonc.
//   3. Daily budget for the whole site: one D1 row per endpoint group per UTC day. Once the cap
//      is reached the endpoint answers 429 until midnight UTC, so a flood of requests from many
//      IPs can cost at most one day's cap.
//
// When a binding is missing (local dev, Vitest, the E2E preview server) its check is skipped.
// ---------------------------------------------------------------------------

export type PaidKind = 'chat' | 'translate' | 'fleet' | 'vision' | 'image3d';

/** Site-wide calls allowed per UTC day for each group. */
export const DAILY_CAPS: Record<PaidKind, number> = {
  chat: 300,
  translate: 600,
  fleet: 1500,
  vision: 300,
  image3d: 60,
};

/**
 * Per-IP limits are set in the `ratelimits` blocks of wrangler.jsonc and
 * deploy/cloudflare/wrangler.app.jsonc (per minute): chat 6, translate 12, fleet 20, vision 6, image3d 3.
 */
const LIMITER_BINDING: Record<PaidKind, keyof NonNullable<PagesContext['env']>> = {
  chat: 'RL_CHAT',
  translate: 'RL_TRANSLATE',
  fleet: 'RL_FLEET',
  vision: 'RL_VISION',
  image3d: 'RL_IMAGE3D',
};

export type GuardVerdict =
  | { ok: true }
  | { ok: false; status: 403 | 429; error: 'CROSS_ORIGIN_REJECTED' | 'RATE_LIMITED' | 'DAILY_BUDGET_REACHED'; retryAfterSeconds?: number };

export function isCrossSiteBrowserRequest(request: Request): boolean {
  const ownOrigin = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  // 'null' is what sandboxed frames and file:// pages send: never our own pages.
  if (origin && origin !== ownOrigin) return true;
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

function secondsToUtcMidnight(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

export async function checkPaidCall(context: PagesContext, kind: PaidKind, now = new Date()): Promise<GuardVerdict> {
  const { request, env } = context;
  if (isCrossSiteBrowserRequest(request)) {
    return { ok: false, status: 403, error: 'CROSS_ORIGIN_REJECTED' };
  }

  const limiter = env?.[LIMITER_BINDING[kind]] as RateLimiterLike | undefined;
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
      // A D1 hiccup must not take the feature down; the per-IP limit still applies.
      console.error(JSON.stringify({ level: 'error', event: 'caelus_paid_budget_error', kind, message: String(err) }));
    }
  }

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
