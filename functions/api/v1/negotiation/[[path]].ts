import { jsonResponse, type PagesContext } from '../../_shared';
import { handleNegotiationApi } from './router';

export async function onRequest(context: PagesContext): Promise<Response> {
  const pathname = new URL(context.request.url).pathname.replace(/\/+$/, '') || '/';
  const res = await handleNegotiationApi(context.request, context.env, pathname);
  return res ?? jsonResponse({ ok: false, error: 'NEGOTIATION_ENDPOINT_NOT_FOUND', path: pathname }, 404);
}
