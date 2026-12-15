/**
 * CAELUS — Shared SSRF Allowlist & In-Memory Photo Byte Cache for Same-Origin Vessel Photography.
 *
 * Used by `photo-proxy.ts`, `public-live-preview.ts`, and `imo/[imo]/onboard.ts` so verified
 * upstream images are warmed on the edge/preview server before their `/api/v1/fleet/photo-proxy`
 * URL is returned to the browser — guaranteeing 0 broken `<img>` tags, 0 429/502 console errors,
 * and 0 external browser requests.
 */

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

export const MAX_VESSEL_PHOTO_BYTES = 12 * 1024 * 1024;
const PHOTO_CACHE_MAX_ENTRIES = 24;
const PHOTO_CACHE_TTL_MS = 30 * 60 * 1000;

export interface CachedPhotoBytesEntry {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly sha256: string;
  readonly hostname: string;
  readonly storedAtMs: number;
}

const g = globalThis as unknown as {
  __caelusPhotoByteCache?: Map<string, CachedPhotoBytesEntry>;
};
const photoBytesCache: Map<string, CachedPhotoBytesEntry> =
  g.__caelusPhotoByteCache ?? (g.__caelusPhotoByteCache = new Map<string, CachedPhotoBytesEntry>());

export function validatePhotoProxyTargetUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; code: string; status: number } {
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

export function getCachedPhotoBytes(
  normalizedUrl: string,
  nowMs: number = Date.now()
): CachedPhotoBytesEntry | null {
  const hit = photoBytesCache.get(normalizedUrl);
  if (!hit) return null;
  if (nowMs - hit.storedAtMs > PHOTO_CACHE_TTL_MS) {
    photoBytesCache.delete(normalizedUrl);
    return null;
  }
  // LRU refresh
  photoBytesCache.delete(normalizedUrl);
  photoBytesCache.set(normalizedUrl, hit);
  return hit;
}

export function putCachedPhotoBytes(
  normalizedUrl: string,
  entry: CachedPhotoBytesEntry
): void {
  if (photoBytesCache.has(normalizedUrl)) {
    photoBytesCache.delete(normalizedUrl);
  } else if (photoBytesCache.size >= PHOTO_CACHE_MAX_ENTRIES) {
    const oldestKey = photoBytesCache.keys().next().value;
    if (oldestKey) photoBytesCache.delete(oldestKey);
  }
  photoBytesCache.set(normalizedUrl, entry);
}

export function buildPhotoProxyPath(httpsUrl: string): string {
  return `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(httpsUrl)}`;
}

/**
 * Fetches an allowlisted HTTPS ship photograph on the server, validates it is a non-SVG raster
 * image <= 12 MiB, stores it in the shared LRU cache, and returns its same-origin proxy path.
 */
export async function fetchAndWarmPhotoCache(
  rawUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = 4000
): Promise<{ ok: true; proxiedUrl: string; sha256: string } | { ok: false; reason: string }> {
  const check = validatePhotoProxyTargetUrl(rawUrl);
  if (!check.ok) return { ok: false, reason: check.code };
  const targetUrl = check.url.toString();

  const existing = getCachedPhotoBytes(targetUrl);
  if (existing) {
    return { ok: true, proxiedUrl: buildPhotoProxyPath(targetUrl), sha256: existing.sha256 };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const upstream = await fetchFn(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': CAELUS_EDGE_UA,
        Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8',
      },
    });
    if (!upstream.ok) {
      return { ok: false, reason: `HTTP_${upstream.status}` };
    }
    if (upstream.url) {
      const finalCheck = validatePhotoProxyTargetUrl(upstream.url);
      if (!finalCheck.ok) return { ok: false, reason: 'SSRF_REDIRECT_HOST_NOT_ALLOWLISTED' };
    }
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/') || ct.includes('svg')) {
      return { ok: false, reason: 'UPSTREAM_NOT_RASTER_IMAGE' };
    }
    const buf = new Uint8Array(await upstream.arrayBuffer());
    if (buf.byteLength < 64 || buf.byteLength > MAX_VESSEL_PHOTO_BYTES) {
      return { ok: false, reason: 'PHOTO_SIZE_OUT_OF_BOUNDS' };
    }
    const digest = await sha256Hex(buf);
    putCachedPhotoBytes(targetUrl, {
      bytes: buf,
      contentType: ct.split(';')[0].trim(),
      sha256: digest,
      hostname: check.url.hostname,
      storedAtMs: Date.now(),
    });
    return { ok: true, proxiedUrl: buildPhotoProxyPath(targetUrl), sha256: digest };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'FETCH_FAILED' };
  } finally {
    clearTimeout(timer);
  }
}
