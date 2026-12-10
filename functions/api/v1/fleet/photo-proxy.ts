/**
 * CAELUS v6.5 — SSRF-Protected Same-Origin Maritime Vessel Photo Proxy (`LIVE-02`).
 *
 * `GET /api/v1/fleet/photo-proxy?url={encoded_https_url}`
 *
 * Strictly enforces:
 * - Only `https:` scheme on standard port 443.
 * - Strict host allowlist of verified open/official ship photography CDNs (`upload.wikimedia.org`,
 *   `commons.wikimedia.org`, `photos.marinetraffic.com`, `static.vesselfinder.net`,
 *   `images.shipspotting.com`, `www.shipspotting.com`).
 * - Blocks all literal IPs, userinfo `@`, `localhost`, private/loopback/metadata domains, and
 *   non-`image/*` responses (never forwards HTML or WAF pages!).
 * - Emits `Cross-Origin-Resource-Policy: same-origin` so WebGL / Three.js / Canvas UV texture bakers
 *   can read high-resolution pixels under `COEP: require-corp` without CORS taint.
 */

import { jsonResponse, type PagesContext } from '../../_shared';
import { CAELUS_EDGE_UA, sha256Hex } from '../_live_maritime_edge';

export const ALLOWED_VESSEL_PHOTO_HOSTS: ReadonlySet<string> = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
  'photos.marinetraffic.com',
  'static.vesselfinder.net',
  'images.shipspotting.com',
  'www.shipspotting.com',
  // Flickr static CDN: open-licence photos found through the Openverse API by the Vessel Photo Agent
  'live.staticflickr.com',
]);

const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

export function validatePhotoProxyTargetUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; code: string; status: number } {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\r\n\t\\]/.test(trimmed)) {
    return { ok: false, code: 'SSRF_INVALID_URL', status: 400 };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'SSRF_MALFORMED_URL', status: 400 };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, code: 'SSRF_HTTPS_REQUIRED', status: 403 };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'SSRF_USERINFO_FORBIDDEN', status: 403 };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, code: 'SSRF_PORT_FORBIDDEN', status: 403 };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^[0-9.]+$/.test(host) ||
    host.includes(':')
  ) {
    return { ok: false, code: 'SSRF_HOST_FORBIDDEN', status: 403 };
  }
  if (!ALLOWED_VESSEL_PHOTO_HOSTS.has(host)) {
    return { ok: false, code: 'SSRF_HOST_NOT_ALLOWLISTED', status: 403 };
  }
  return { ok: true, url: parsed };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const rawTarget = reqUrl.searchParams.get('url') || '';
  const check = validatePhotoProxyTargetUrl(rawTarget);
  if (!check.ok) {
    return jsonResponse({ ok: false, error: check.code }, check.status);
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const upstream = await fetch(check.url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
      },
    });
    if (!upstream.ok) {
      return jsonResponse(
        { ok: false, error: 'UPSTREAM_PHOTO_HTTP_ERROR', upstream_status: upstream.status },
        502
      );
    }

    // Re-validate final post-redirect URL against the exact same SSRF host allowlist
    if (upstream.url) {
      const finalCheck = validatePhotoProxyTargetUrl(upstream.url);
      if (!finalCheck.ok) {
        return jsonResponse({ ok: false, error: 'SSRF_REDIRECT_HOST_NOT_ALLOWLISTED' }, 403);
      }
    }

    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/') || ct.includes('svg')) {
      return jsonResponse({ ok: false, error: 'UPSTREAM_NOT_RASTER_IMAGE', content_type: ct }, 415);
    }

    const buf = new Uint8Array(await upstream.arrayBuffer());
    if (buf.byteLength < 64 || buf.byteLength > MAX_PHOTO_BYTES) {
      return jsonResponse({ ok: false, error: 'PHOTO_SIZE_OUT_OF_BOUNDS', bytes: buf.byteLength }, 413);
    }

    const digest = await sha256Hex(buf);
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': ct.split(';')[0].trim(),
        'Content-Length': String(buf.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Caelus-Photo-Sha256': digest,
        'X-Caelus-Photo-Source': check.url.hostname,
      },
    });
  } catch (err) {
    return jsonResponse(
      {
        ok: false,
        error: 'PHOTO_PROXY_FETCH_FAILED',
        detail: err instanceof Error ? err.message : String(err),
      },
      502
    );
  } finally {
    clearTimeout(timer);
  }
}
