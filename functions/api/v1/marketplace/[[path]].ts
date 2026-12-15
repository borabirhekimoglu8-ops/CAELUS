import { jsonResponse, type PagesContext } from '../../_shared';
import { handleMarketplaceApi } from './router';

export async function onRequest(context: PagesContext): Promise<Response> {
  const pathname = new URL(context.request.url).pathname.replace(/\/+$/, '') || '/';
  const res = await handleMarketplaceApi(context.request, context.env, pathname);
  return res ?? jsonResponse({ ok: false, error: 'MARKETPLACE_ENDPOINT_NOT_FOUND', path: pathname }, 404);
}
