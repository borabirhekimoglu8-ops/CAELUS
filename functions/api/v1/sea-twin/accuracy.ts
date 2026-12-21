/**
 * `GET /api/v1/sea-twin/accuracy` (Task 13, Track A1), behind the `sea_twin_beta` flag.
 *
 * Serves the measured error of sea twin projections, built hourly by
 * .github/workflows/sea-twin-hourly.yml and published as the GitHub Release asset
 * `sea-twin-latest/sea_twin_accuracy.json` (counts and error quantiles only, no per-ship data).
 * The UI may show a horizon only when `measuredHorizons[area]` lists it.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { loadRuntimeFeatureFlags } from '../flags';
import { withReleaseMirror } from '../_release_mirror';

export const SEA_TWIN_ACCURACY_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/sea-twin-latest/sea_twin_accuracy.json';

export async function onRequestGet(context: PagesContext, fetchFn: typeof fetch = fetch): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_twin_beta) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_twin_beta' }, 404);
  }
  const mirroredFetch = withReleaseMirror(context.env, fetchFn);
  let resp: Response;
  try {
    resp = await mirroredFetch(SEA_TWIN_ACCURACY_URL, { cf: { cacheTtl: 600, cacheEverything: true } } as RequestInit);
  } catch (e) {
    return jsonResponse({ ok: false, error: 'ACCURACY_UNREACHABLE', detail: String(e), source_url: SEA_TWIN_ACCURACY_URL }, 503);
  }
  if (!resp.ok) {
    return jsonResponse(
      {
        ok: false,
        error: resp.status === 404 ? 'NOT_MEASURED_YET' : 'ACCURACY_UNREACHABLE',
        upstream_status: resp.status,
        source_url: SEA_TWIN_ACCURACY_URL,
      },
      503
    );
  }
  const accuracy = (await resp.json()) as Record<string, unknown>;
  return jsonResponse({ ok: true, source_url: SEA_TWIN_ACCURACY_URL, ...accuracy }, 200, {
    'Cache-Control': 'public, max-age=300',
  });
}
