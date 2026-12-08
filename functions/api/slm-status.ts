import { jsonResponse, type PagesContext } from './_shared';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  return jsonResponse({
    engine: 'cloudflare_edge',
    modelName: 'caelus-edge-maritime-deterministic-v1',
    available: true,
    offlineCapable: true,
    zeroHallucination: true,
    timestamp_utc: new Date().toISOString(),
  });
}
