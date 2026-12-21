import { jsonResponse, type PagesContext } from '../../_shared';
import { handleSavedFiltersApi } from './router';

export async function onRequest(context: PagesContext): Promise<Response> {
  const pathname = new URL(context.request.url).pathname.replace(/\/+$/, '') || '/';
  const res = await handleSavedFiltersApi(context.request, context.env, pathname);
  return res ?? jsonResponse({ ok: false, error: 'SAVED_FILTERS_ENDPOINT_NOT_FOUND', path: pathname }, 404);
}
