import { jsonResponse, type PagesContext } from '../../_shared';
import { fetchLiveAisTrafficPayload } from '../_live_maritime_edge';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const payload = await fetchLiveAisTrafficPayload(context.env);
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=60, s-maxage=60',
  });
}
