import { fetchAssetFromContext, jsonResponse, type PagesContext } from '../_shared';

const GEO_ASSET_MAP: Record<string, string> = {
  land: '/geo/ne_50m_land.geojson',
  coastline: '/geo/ne_50m_coastline.geojson',
  'ne_110m_land.geojson': '/geo/ne_110m_land.geojson',
  'ne_50m_land.geojson': '/geo/ne_50m_land.geojson',
  'ne_50m_coastline.geojson': '/geo/ne_50m_coastline.geojson',
};

export async function onRequestGet(context: PagesContext<{ name: string }>): Promise<Response> {
  const rawName = String(context.params?.name || '').trim().toLowerCase();
  const assetPath = Object.prototype.hasOwnProperty.call(GEO_ASSET_MAP, rawName) ? GEO_ASSET_MAP[rawName] : undefined;
  if (!assetPath) {
    return jsonResponse({ error: 'GEO_LAYER_NOT_FOUND', requested: rawName }, 404);
  }

  const assetResp = await fetchAssetFromContext(context, assetPath);
  if (!assetResp || !assetResp.ok) {
    return jsonResponse({ error: 'GEO_ASSET_UNAVAILABLE', assetPath }, 404);
  }

  const ct = (assetResp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    return jsonResponse({ error: 'GEO_ASSET_UNAVAILABLE', assetPath }, 404);
  }

  return new Response(assetResp.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
