import { jsonResponse, type PagesContext } from '../_shared';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 50));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const unlocode = (url.searchParams.get('unlocode') || '').trim().toUpperCase() || null;

  return jsonResponse({
    items: [],
    total: 0,
    limit,
    offset,
    unlocode,
    mode: 'cloudflare_edge_empty_vault',
    zero_fake_enforced: true,
    timestamp_utc: new Date().toISOString(),
  });
}
