import { jsonResponse, type PagesContext } from '../../_shared';
import { fetchStraitWatchPayload } from '../_straits_watch_edge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const payload = await fetchStraitWatchPayload(context.env);
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=30, s-maxage=30',
  });
}
