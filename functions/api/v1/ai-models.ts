/**
 * `GET /api/v1/ai-models/<id>`: open AI model files for the in-browser ship modelling, served from
 * this app's own origin (the app's CSP allows no third-party connections). Only the files listed here
 * are passed through, from their public Hugging Face repositories (no key), and cached at the edge.
 *
 *  - `depth-anything-v2-small`: Depth Anything V2 Small, Apache-2.0 (onnx-community, int8).
 */
import { jsonResponse, type PagesContext } from '../_shared';

export const AI_MODEL_FILES: Record<string, { url: string; license: string; bytes: number }> = {
  'depth-anything-v2-small': {
    url: 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx',
    license: 'Apache-2.0',
    bytes: 27_258_801,
  },
};

export function aiModelIdFromPath(pathname: string): string | null {
  const m = /^\/api\/v1\/ai-models\/([a-z0-9-]+)$/.exec(pathname);
  return m && Object.prototype.hasOwnProperty.call(AI_MODEL_FILES, m[1]) ? m[1] : null;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const id = aiModelIdFromPath(new URL(context.request.url).pathname);
  if (!id) return jsonResponse({ ok: false, error: 'UNKNOWN_MODEL', models: Object.keys(AI_MODEL_FILES) }, 404);
  const file = AI_MODEL_FILES[id];
  const upstream = await fetch(file.url, {
    redirect: 'follow',
    cf: { cacheEverything: true, cacheTtl: 30 * 24 * 3600 },
  } as RequestInit);
  if (!upstream.ok || !upstream.body) return jsonResponse({ ok: false, error: 'MODEL_UPSTREAM', status: upstream.status }, 502);
  const headers = new Headers({
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'public, max-age=2592000, immutable',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Caelus-Model-License': file.license,
  });
  const len = upstream.headers.get('content-length');
  if (len) headers.set('Content-Length', len);
  return new Response(upstream.body, { status: 200, headers });
}
