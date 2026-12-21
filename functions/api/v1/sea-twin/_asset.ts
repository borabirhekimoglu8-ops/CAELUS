/**
 * Shared handler for the sea twin's published summaries (Task 13, Track A3), behind `sea_twin_beta`.
 * Each is a GitHub Release asset of `sea-twin-latest`, built hourly by
 * .github/workflows/sea-twin-hourly.yml, read through the KV mirror when one is set.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { loadRuntimeFeatureFlags } from '../flags';
import { withReleaseMirror } from '../_release_mirror';

export const SEA_TWIN_RELEASE_BASE = 'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/sea-twin-latest/';

export async function serveSeaTwinAsset(
  context: PagesContext,
  fileName: string,
  listKey: string,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_twin_beta) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_twin_beta' }, 404);
  }
  const url = SEA_TWIN_RELEASE_BASE + fileName;
  const mirroredFetch = withReleaseMirror(context.env, fetchFn);
  let resp: Response;
  try {
    resp = await mirroredFetch(url, { cf: { cacheTtl: 600, cacheEverything: true } } as RequestInit);
  } catch (e) {
    return jsonResponse({ ok: false, error: 'SUMMARY_UNREACHABLE', detail: String(e), source_url: url }, 503);
  }
  if (!resp.ok) {
    return jsonResponse(
      { ok: false, error: resp.status === 404 ? 'NOT_MEASURED_YET' : 'SUMMARY_UNREACHABLE', upstream_status: resp.status, source_url: url },
      503
    );
  }
  const body = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || !Array.isArray(body[listKey])) {
    return jsonResponse({ ok: false, error: 'SUMMARY_UNREACHABLE', detail: 'unexpected shape', source_url: url }, 503);
  }
  return jsonResponse({ ok: true, source_url: url, ...body }, 200, { 'Cache-Control': 'public, max-age=300' });
}
