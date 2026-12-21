/**
 * `GET /api/v1/sea-twin/queue` (Task 13, Track A3), behind the `sea_twin_beta` flag.
 *
 * Serves the strait and anchorage queue built hourly by .github/workflows/sea-twin-hourly.yml and
 * published as the GitHub Release asset `sea-twin-latest/sea_twin_queue.json`: ships waiting per
 * area, scored queue-length forecasts and completed waiting times (counts and hours only, no MMSI).
 * The UI may show a forecast only for a horizon its area lists under `measured`.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { loadRuntimeFeatureFlags } from '../flags';
import { withReleaseMirror } from '../_release_mirror';

export const SEA_TWIN_QUEUE_URL =
  'https://github.com/borabirhekimoglu8-ops/CAELUS/releases/download/sea-twin-latest/sea_twin_queue.json';

export async function onRequestGet(context: PagesContext, fetchFn: typeof fetch = fetch): Promise<Response> {
  const { flags } = await loadRuntimeFeatureFlags(context);
  if (!flags.sea_twin_beta) {
    return jsonResponse({ ok: false, error: 'FEATURE_OFF', flag: 'sea_twin_beta' }, 404);
  }
  const mirroredFetch = withReleaseMirror(context.env, fetchFn);
  let resp: Response;
  try {
    resp = await mirroredFetch(SEA_TWIN_QUEUE_URL, { cf: { cacheTtl: 600, cacheEverything: true } } as RequestInit);
  } catch (e) {
    return jsonResponse({ ok: false, error: 'QUEUE_UNREACHABLE', detail: String(e), source_url: SEA_TWIN_QUEUE_URL }, 503);
  }
  if (!resp.ok) {
    return jsonResponse(
      {
        ok: false,
        error: resp.status === 404 ? 'NOT_MEASURED_YET' : 'QUEUE_UNREACHABLE',
        upstream_status: resp.status,
        source_url: SEA_TWIN_QUEUE_URL,
      },
      503
    );
  }
  const queue = (await resp.json()) as Record<string, unknown>;
  return jsonResponse({ ok: true, source_url: SEA_TWIN_QUEUE_URL, ...queue }, 200, {
    'Cache-Control': 'public, max-age=300',
  });
}
