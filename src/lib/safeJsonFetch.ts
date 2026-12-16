/**
 * CAELUS OS — Static Hosting Safe Fetch Helpers
 *
 * On static hosts like Cloudflare Pages (with SPA fallback `/* /index.html 200`),
 * unimplemented `/api/*` endpoints return `200 OK` with `Content-Type: text/html`.
 * These helpers strictly validate response headers so HTML fallbacks never crash
 * `resp.json()` or corrupt binary `.glb` / `.pmtiles` loaders.
 */

import { isTauriRuntime } from '../platform/dataAccess';

let staticHtmlFallbackObserved = false;

export function markStaticHtmlHostDetected(): void {
  staticHtmlFallbackObserved = true;
}

/**
 * Returns `true` when running a built production bundle on a static host (e.g., Cloudflare Pages)
 * with no local Vite `/api/*` bridge — avoiding wasted `200 text/html` round-trips.
 * Always `false` in Vite dev server, Vitest, and jsdom tests.
 */
export function isStaticProductionHost(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  // Tauri penceresinde `/api/*` istekleri yerel uçlara ya da canlı API'ye yönlendirilir.
  if (isTauriRuntime()) return false;
  if (/jsdom/i.test(navigator.userAgent || '')) return false;
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env?.VITEST) return false;
  const env = (import.meta as { env?: { DEV?: boolean; PROD?: boolean } }).env;
  if (env?.DEV) return false;
  if (staticHtmlFallbackObserved) return true;
  if (!env?.PROD) return false;
  const host = (window.location?.hostname || '').toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  return !isLoopback;
}

export function isJsonResponse(resp: Response): boolean {
  const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
  if (!ct) return true; // Mocked Response objects in unit tests may omit content-type
  return ct.includes('application/json') || ct.includes('+json');
}

export function isHtmlResponse(resp: Response): boolean {
  const ct = (resp.headers?.get?.('content-type') || '').toLowerCase();
  return ct.includes('text/html');
}

export async function fetchJsonIfAvailable<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<T | null> {
  try {
    const resp = await fetch(url, init);
    if (isHtmlResponse(resp)) {
      if (url.startsWith('/api/')) markStaticHtmlHostDetected();
      return null;
    }
    if (!resp.ok || !isJsonResponse(resp)) {
      return null;
    }
    return (await resp.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchBinaryIfAvailable(
  url: string,
  init?: RequestInit
): Promise<Uint8Array | null> {
  try {
    const resp = await fetch(url, init);
    if (isHtmlResponse(resp)) {
      if (url.startsWith('/api/')) markStaticHtmlHostDetected();
      return null;
    }
    if (resp.status !== 200) {
      return null;
    }
    const ab = await resp.arrayBuffer();
    if (ab.byteLength === 0) return null;
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}
