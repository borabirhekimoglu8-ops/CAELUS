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
import {
  ALLOWED_VESSEL_PHOTO_HOSTS,
  MAX_VESSEL_PHOTO_BYTES,
  getCachedPhotoBytes,
  putCachedPhotoBytes,
  validatePhotoProxyTargetUrl,
} from './_photo_byte_cache';

export { ALLOWED_VESSEL_PHOTO_HOSTS, validatePhotoProxyTargetUrl };

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const rawTarget = reqUrl.searchParams.get('url') || '';
  const check = validatePhotoProxyTargetUrl(rawTarget);
  if (!check.ok) {
    return jsonResponse({ ok: false, error: check.code }, check.status);
  }

  const normalizedUrl = check.url.toString();
  const cached = getCachedPhotoBytes(normalizedUrl);
  if (cached) {
    return new Response(new Uint8Array(cached.bytes), {
      status: 200,
      headers: {
        'Content-Type': cached.contentType,
        'Content-Length': String(cached.bytes.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Caelus-Photo-Sha256': cached.sha256,
        'X-Caelus-Photo-Source': cached.hostname,
        'X-Caelus-Photo-Cache': 'HIT',
      },
    });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const upstream = await fetch(normalizedUrl, {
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
    if (buf.byteLength < 64 || buf.byteLength > MAX_VESSEL_PHOTO_BYTES) {
      return jsonResponse({ ok: false, error: 'PHOTO_SIZE_OUT_OF_BOUNDS', bytes: buf.byteLength }, 413);
    }

    const digest = await sha256Hex(buf);
    const cleanCt = ct.split(';')[0].trim();
    putCachedPhotoBytes(normalizedUrl, {
      bytes: buf,
      contentType: cleanCt,
      sha256: digest,
      hostname: check.url.hostname,
      storedAtMs: Date.now(),
    });
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': cleanCt,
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
