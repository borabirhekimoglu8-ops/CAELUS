import { fetchAssetFromContext, jsonResponse, type PagesContext } from '../_shared';

async function serveBasemapPmtiles(context: PagesContext, isHead: boolean): Promise<Response> {
  const rangeHeader = context.request.headers.get('range');
  const forwardHeaders = new Headers();
  if (rangeHeader) {
    forwardHeaders.set('range', rangeHeader);
  }

  const assetResp = await fetchAssetFromContext(context, '/tiles/basemap.pmtiles', {
    method: 'GET',
    headers: forwardHeaders,
  });

  if (!assetResp || !assetResp.ok) {
    return jsonResponse({ error: 'BASEMAP_PMTILES_NOT_FOUND' }, 404);
  }

  const ct = (assetResp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    return jsonResponse({ error: 'BASEMAP_PMTILES_UNAVAILABLE' }, 404);
  }

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'x-caelus-pmtiles': '1',
    'Cache-Control': 'public, max-age=86400',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  };

  // If ASSETS already returned 206 Partial Content, stream directly with x-caelus-pmtiles: 1
  if (assetResp.status === 206) {
    const contentRange = assetResp.headers.get('content-range');
    const contentLength = assetResp.headers.get('content-length');
    if (contentRange) baseHeaders['Content-Range'] = contentRange;
    if (contentLength) baseHeaders['Content-Length'] = contentLength;
    return new Response(isHead ? null : assetResp.body, {
      status: 206,
      headers: baseHeaders,
    });
  }

  const fullBytes = new Uint8Array(await assetResp.arrayBuffer());
  const totalSize = fullBytes.byteLength;

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < totalSize) {
        const sliced = fullBytes.subarray(start, end + 1);
        return new Response(isHead ? null : sliced, {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Content-Length': String(sliced.byteLength),
          },
        });
      }
      return new Response(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes */${totalSize}`,
        },
      });
    }
  }

  return new Response(isHead ? null : fullBytes, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(totalSize),
    },
  });
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  return serveBasemapPmtiles(context, false);
}

export async function onRequestHead(context: PagesContext): Promise<Response> {
  return serveBasemapPmtiles(context, true);
}
