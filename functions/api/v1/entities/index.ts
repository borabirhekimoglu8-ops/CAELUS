import type { PagesContext } from '../../_shared';
import { handleEntitiesApi } from './router';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const resp = await handleEntitiesApi(context.request, context.env, url.pathname);
  return resp ?? new Response('Not Found', { status: 404 });
}
