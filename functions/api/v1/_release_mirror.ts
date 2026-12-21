/**
 * Release file mirror in Cloudflare KV.
 *
 * The scheduled GitHub Actions jobs (sea-layers-build.yml, sea-twin-hourly.yml) publish their
 * JSON packs as GitHub Release assets. A Release asset is only downloadable without a token
 * while the repository is public. The same jobs now also write each file to the app's own KV
 * namespace (binding `CAELUS_FLAGS`, key `files:<tag>/<file>`), and the edge reads the KV copy
 * first. The GitHub URL stays as the fallback, so nothing changes until the first mirrored run.
 */
import type { PagesEnv } from '../_shared';

export const GITHUB_RELEASE_BASE = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/';
export const RELEASE_MIRROR_PREFIX = 'files:';

/** `files:<tag>/<file>` for a URL under the release base, otherwise null. */
export function releaseMirrorKey(url: string): string | null {
  if (!url.startsWith(GITHUB_RELEASE_BASE)) return null;
  const rest = url.slice(GITHUB_RELEASE_BASE.length).split(/[?#]/)[0];
  const parts = rest.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  if (parts.some((p) => p === '.' || p === '..' || !/^[A-Za-z0-9._-]+$/.test(p))) return null;
  return `${RELEASE_MIRROR_PREFIX}${parts[0]}/${parts[1]}`;
}

/**
 * Wraps a fetch so that release asset URLs are answered from KV when a mirrored copy exists.
 * Any other URL, a missing key or a KV error goes to the wrapped fetch unchanged.
 */
export function withReleaseMirror(env: Pick<PagesEnv, 'CAELUS_FLAGS'> | undefined, fetchFn: typeof fetch): typeof fetch {
  const kv = env?.CAELUS_FLAGS;
  if (!kv) return fetchFn;
  const mirrored = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const key = releaseMirrorKey(url);
    if (key) {
      try {
        const buf = await kv.get(key, 'arrayBuffer');
        if (buf) {
          return new Response(buf, {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Caelus-Source': 'kv-mirror' },
          });
        }
      } catch {
        // KV unavailable: fall back to the release URL.
      }
    }
    return fetchFn(input, init);
  };
  return mirrored as typeof fetch;
}
