import { jsonResponse, type PagesContext } from '../../_shared';
import { buildGazettePayload } from '../_gazette_edge';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  const payload = await buildGazettePayload();
  return jsonResponse(payload, 200, {
    'Cache-Control': 'public, max-age=180, s-maxage=300',
  });
}
