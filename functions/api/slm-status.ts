import { jsonResponse, type PagesContext } from './_shared';
import { CORE_CHAT_MODEL } from './v1/core/chat';

/**
 * Which language engine CAELUS Core can use right now. Reports the real Workers AI model when the
 * `AI` binding is present; otherwise says the deterministic resolver is the only engine.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  const hasAi = Boolean(context.env?.AI);
  return jsonResponse({
    engine: hasAi ? 'cloudflare_edge' : 'deterministic_fallback',
    modelName: hasAi ? CORE_CHAT_MODEL : null,
    available: hasAi,
    toolCalling: hasAi,
    timestamp_utc: new Date().toISOString(),
  });
}
