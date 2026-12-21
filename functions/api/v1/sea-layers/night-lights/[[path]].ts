import { jsonResponse, type PagesContext } from '../../../_shared';
import { handleNightLightsTile } from '../night-lights';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const pathname = new URL(context.request.url).pathname.replace(/\/+$/, '');
  const match = /^\/api\/v1\/sea-layers\/night-lights\/(\d+)\/(\d+)\/(\d+)$/.exec(pathname);
  if (!match) {
    return jsonResponse({ ok: false, error: 'INVALID_TILE_COORDS' }, 400);
  }
  return handleNightLightsTile(
    context.request,
    match[1],
    match[2],
    match[3],
    fetch,
    context.waitUntil
  );
}
