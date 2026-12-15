/**
 * `GET /api/v1/flags`
 *
 * Lightweight feature-flag reader compatible with KV `CAELUS_FLAGS` (optional) and
 * env/query overrides (`CAELUS_FEATURE_FLAGS`, `?flags=...`). Zero new Wrangler bindings required.
 */
import { jsonResponse, type PagesContext } from '../_shared';
import {
  parseFlagOverrideString,
  resolveFeatureFlags,
  type CaelusFeatureFlagMap,
} from '../../../src/domain/flags/featureFlags';

export async function loadRuntimeFeatureFlags(context: Pick<PagesContext, 'request' | 'env'>): Promise<{
  flags: CaelusFeatureFlagMap;
  source: 'kv' | 'env' | 'default';
}> {
  let kvLayer: Partial<Record<string, unknown>> | null = null;
  let source: 'kv' | 'env' | 'default' = 'default';

  if (context.env?.CAELUS_FLAGS) {
    try {
      const buf = await context.env.CAELUS_FLAGS.get('flags:v1', 'arrayBuffer');
      if (buf) {
        const parsed = JSON.parse(new TextDecoder().decode(buf)) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          kvLayer = parsed;
          source = 'kv';
        }
      }
    } catch {
      // fall through cleanly
    }
  }

  const envLayer = parseFlagOverrideString(context.env?.CAELUS_FEATURE_FLAGS);
  if (Object.keys(envLayer).length > 0 && source === 'default') source = 'env';

  let queryLayer: Partial<CaelusFeatureFlagMap> = {};
  try {
    const url = new URL(context.request.url);
    queryLayer = parseFlagOverrideString(url.searchParams.get('flags'));
  } catch {
    // ignore
  }

  return {
    flags: resolveFeatureFlags(kvLayer, envLayer, queryLayer),
    source,
  };
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const { flags, source } = await loadRuntimeFeatureFlags(context);
  return jsonResponse({
    ok: true,
    flags,
    source,
    fetched_at_utc: new Date().toISOString(),
  });
}
