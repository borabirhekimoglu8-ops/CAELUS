/**
 * `GET /api/v1/ai-models/<id>`: open AI & formal-solver binary files served from this app's own
 * origin (the app's CSP allows no third-party connections). Static-staged local assets (such as the
 * pinned Z3 5.5.0 WebAssembly runtime) are served directly from same-origin ASSETS; Hugging Face
 * models are streamed and cached at the edge with zero API keys.
 *
 *  - `depth-anything-v2-small`: Depth Anything V2 Small, Apache-2.0 (onnx-community, int8).
 *  - `z3-solver-wasm`: Pinned Z3 5.5.0 gzipped WebAssembly binary (`MIT`, < 25 MiB).
 *  - `z3-solver-js`: Pinned Z3 5.5.0 Emscripten loader script (`MIT`).
 */
import { fetchAssetFromContext, jsonResponse, type PagesContext } from '../_shared';

export interface AiModelEntry {
  url: string;
  assetPath?: string;
  contentType?: string;
  license: string;
  bytes: number;
}

export const AI_MODEL_FILES: Record<string, AiModelEntry> = {
  'depth-anything-v2-small': {
    url: 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx',
    license: 'Apache-2.0',
    bytes: 27_258_801,
  },
};

const SOLVER_WASM_FILES: Record<string, AiModelEntry> = {
  'z3-solver-wasm': {
    url: '/wasm/z3-built.wasm.data',
    assetPath: '/wasm/z3-built.wasm.data',
    contentType: 'application/octet-stream',
    license: 'MIT',
    bytes: 9_282_000,
  },
  'z3-solver-js': {
    url: '/wasm/z3-built.js',
    assetPath: '/wasm/z3-built.js',
    contentType: 'application/javascript; charset=utf-8',
    license: 'MIT',
    bytes: 360_000,
  },
};

function resolveModelEntry(id: string): AiModelEntry | null {
  if (Object.prototype.hasOwnProperty.call(AI_MODEL_FILES, id)) return AI_MODEL_FILES[id];
  if (Object.prototype.hasOwnProperty.call(SOLVER_WASM_FILES, id)) return SOLVER_WASM_FILES[id];
  return null;
}

export function aiModelIdFromPath(pathname: string): string | null {
  const m = /^\/api\/v1\/ai-models\/([a-z0-9-]+)$/.exec(pathname);
  return m && resolveModelEntry(m[1]) ? m[1] : null;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const id = aiModelIdFromPath(new URL(context.request.url).pathname);
  const file = id ? resolveModelEntry(id) : null;
  if (!id || !file) {
    return jsonResponse(
      { ok: false, error: 'UNKNOWN_MODEL', models: [...Object.keys(AI_MODEL_FILES), ...Object.keys(SOLVER_WASM_FILES)] },
      404
    );
  }

  let upstream: Response | null = null;
  if (file.assetPath) {
    upstream = await fetchAssetFromContext(context, file.assetPath);
  } else {
    upstream = await fetch(file.url, {
      redirect: 'follow',
      cf: { cacheEverything: true, cacheTtl: 30 * 24 * 3600 },
    } as RequestInit);
  }

  if (!upstream || !upstream.ok || !upstream.body) {
    return jsonResponse({ ok: false, error: 'MODEL_UPSTREAM', status: upstream?.status ?? 404 }, 502);
  }
  const headers = new Headers({
    'Content-Type': file.contentType ?? 'application/octet-stream',
    'Cache-Control': 'public, max-age=2592000, immutable',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Caelus-Model-License': file.license,
  });
  const len = upstream.headers.get('content-length');
  if (len) headers.set('Content-Length', len);
  return new Response(upstream.body, { status: 200, headers });
}
