import { jsonResponse, type PagesContext, type PagesEnv } from '../../functions/api/_shared';
import * as geoByName from '../../functions/api/geo/[name]';
import * as glbPipeline from '../../functions/api/glb-pipeline';
import * as health from '../../functions/api/health';
import * as ports from '../../functions/api/ports';
import * as slmStatus from '../../functions/api/slm-status';
import * as slmTranslate from '../../functions/api/slm-translate';
import * as basemapPmtiles from '../../functions/api/tiles/basemap.pmtiles';
import * as v1Agencies from '../../functions/api/v1/agencies';
import * as v1Invariants from '../../functions/api/v1/invariants';
import * as v1Snapshot from '../../functions/api/v1/snapshot';
import * as vessels from '../../functions/api/vessels';

interface WorkerEnv extends Required<PagesEnv> {}

async function finishMethodResponse(method: string, response: Response): Promise<Response> {
  if (method === 'HEAD') {
    return new Response(null, {
      status: response.status,
      headers: response.headers,
    });
  }
  return response;
}

async function routeApiRequest(
  request: Request,
  env: WorkerEnv,
  pathname: string
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'GET, HEAD, POST, OPTIONS',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  }

  const ctx: PagesContext = { request, env, params: {} };

  if (pathname === '/api/health') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await health.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/tiles/basemap.pmtiles') {
    if (method === 'GET') return basemapPmtiles.onRequestGet(ctx);
    if (method === 'HEAD') return basemapPmtiles.onRequestHead(ctx);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/vessels') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await vessels.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/ports') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await ports.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  const geoMatch = /^\/api\/geo\/([^/]+)$/.exec(pathname);
  if (geoMatch) {
    if (method === 'GET' || method === 'HEAD') {
      const geoCtx: PagesContext<{ name: string }> = {
        request,
        env,
        params: { name: decodeURIComponent(geoMatch[1]) },
      };
      return finishMethodResponse(method, await geoByName.onRequestGet(geoCtx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/slm-status') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await slmStatus.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/slm-translate') {
    if (method === 'POST') return slmTranslate.onRequestPost(ctx);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/glb-pipeline') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await glbPipeline.onRequestGet());
    }
    if (method === 'POST') return glbPipeline.onRequestPost(ctx);
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/agencies') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Agencies.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/invariants') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Invariants.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  if (pathname === '/api/v1/snapshot') {
    if (method === 'GET' || method === 'HEAD') {
      return finishMethodResponse(method, await v1Snapshot.onRequestGet(ctx));
    }
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', method, path: pathname }, 405);
  }

  return jsonResponse({ error: 'API_ROUTE_NOT_FOUND', path: pathname }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      try {
        return await routeApiRequest(request, env, pathname);
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'caelus_edge_api_error',
            path: pathname,
            method: request.method,
            message: err instanceof Error ? err.message : String(err),
          })
        );
        return jsonResponse({ error: 'EDGE_INTERNAL_ERROR', path: pathname }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
