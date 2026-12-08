import { fetchAssetFromContext, jsonResponse, type PagesContext } from './_shared';

interface VesselIndexRow {
  imo?: string;
  mmsi?: string;
  name?: string;
  flag?: string;
  type?: string;
  [key: string]: unknown;
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const imoFilter = (url.searchParams.get('imo') || '').replace(/\D/g, '');
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit')) || 40));

  const assetResp = await fetchAssetFromContext(context, '/data/vessels_index.json');
  if (!assetResp || !assetResp.ok) {
    return jsonResponse({ vessels: [], total: 0, source: 'cloudflare-edge-empty' });
  }
  const ct = (assetResp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    return jsonResponse({ vessels: [], total: 0, source: 'cloudflare-edge-empty' });
  }

  const parsed = (await assetResp.json()) as { vessels?: VesselIndexRow[] } | VesselIndexRow[];
  const all: VesselIndexRow[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.vessels)
      ? parsed.vessels
      : [];

  let filtered = all;
  if (imoFilter) {
    filtered = filtered.filter((v) => String(v.imo || '').includes(imoFilter));
  } else if (q) {
    filtered = filtered.filter(
      (v) =>
        String(v.name || '').toLowerCase().includes(q) ||
        String(v.imo || '').toLowerCase().includes(q) ||
        String(v.mmsi || '').toLowerCase().includes(q)
    );
  }

  return jsonResponse({
    vessels: filtered.slice(0, limit),
    total: filtered.length,
    source: 'cloudflare-edge-index',
  });
}
