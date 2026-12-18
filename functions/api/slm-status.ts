import { jsonResponse, type PagesContext } from './_shared';
import { loadRuntimeFeatureFlags } from './v1/flags';
import { planCoreModels } from './v1/core/chat';

/**
 * Which language engine CAELUS Core can use right now. Reports the real Workers AI model (and its
 * fallback) when the `AI` binding is present; otherwise says the deterministic resolver is the only engine.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  const hasAi = Boolean(context.env?.AI);
  const { flags } = await loadRuntimeFeatureFlags(context);
  const plan = planCoreModels({ coreModelNext: flags.core_model_next, cheapMode: false });
  return jsonResponse({
    engine: hasAi ? 'cloudflare_edge' : 'deterministic_fallback',
    modelName: hasAi ? plan.primary : null,
    fallbackModelName: hasAi ? plan.fallback : null,
    available: hasAi,
    toolCalling: hasAi,
    timestamp_utc: new Date().toISOString(),
  });
}
