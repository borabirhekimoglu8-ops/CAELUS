import { jsonResponse, type PagesContext } from '../../_shared';
import { fetchEightStraitsLivePayload } from '../_live_maritime_edge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const payload = await fetchEightStraitsLivePayload(context.env);
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=120, s-maxage=120',
  });
}
