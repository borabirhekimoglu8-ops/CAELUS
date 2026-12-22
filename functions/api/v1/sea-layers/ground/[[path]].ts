import { jsonResponse, type PagesContext } from '../../../_shared';
import { handleGroundTile } from '../ground';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const pathname = new URL(context.request.url).pathname.replace(/\/+$/, '');
  const match = /^\/api\/v1\/sea-layers\/ground\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname);
  if (!match) return jsonResponse({ ok: false, error: 'INVALID_TILE_COORDS' }, 400);
  return handleGroundTile(context.request, match[1]!, match[2]!, match[3]!, fetch, context.waitUntil);
}
