import { jsonResponse } from './_shared';
import { isDesktopAppOrigin } from './_desktop_origin';

/**
 * Guard for the endpoints that spend the account's Workers AI quota (CAELUS chat, translation).
 *
 * 1. Origin check: a browser sends `Origin` on every POST. Only pages served from CAELUS's own
 *    hosts (or local development) may call these endpoints, so another website cannot put the
 *    chat behind its own page. A missing Origin is refused too; scripts that call the API on
 *    purpose (scripts/core-eval.mjs) send one.
 * 2. Rate limit: Cloudflare's built-in rate limiter binding (`AI_RATE_LIMITER` in wrangler,
 *    free on Workers, no outside service), keyed by the caller's IP. When the binding is not
 *    configured (local dev, tests) the check is skipped.
 */

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

const ALLOWED_HOSTS = new Set(['app.caelusmaritime.dev', 'caelusmaritime.dev', 'www.caelusmaritime.dev']);

export function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  if (isDesktopAppOrigin(origin)) return true;
  let host: string;
  let protocol: string;
  try {
    const u = new URL(origin);
    host = u.hostname;
    protocol = u.protocol;
  } catch {
    return false;
  }
  if (host === 'localhost' || host === '127.0.0.1') return true;
  if (protocol !== 'https:') return false;
  if (ALLOWED_HOSTS.has(host)) return true;
  // The worker's own host (preview deployments on workers.dev): same origin as the request.
  try {
    return host === new URL(request.url).hostname;
  } catch {
    return false;
  }
}

function clientKey(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
}

/** Returns a refusal response when the call must not reach the AI binding, or null to go on. */
export async function guardAiRequest(
  request: Request,
  limiter: RateLimiterBinding | undefined,
  scope: string
): Promise<Response | null> {
  if (!isAllowedOrigin(request)) {
    return jsonResponse({ ok: false, error: 'ORIGIN_NOT_ALLOWED' }, 403);
  }
  if (limiter) {
    try {
      const { success } = await limiter.limit({ key: `${scope}:${clientKey(request)}` });
      if (!success) {
        return jsonResponse({ ok: false, error: 'RATE_LIMITED', retry_after_seconds: 60 }, 429, { 'Retry-After': '60' });
      }
    } catch {
      // A limiter outage must not take the chat down; the origin check above still holds.
    }
  }
  return null;
}
