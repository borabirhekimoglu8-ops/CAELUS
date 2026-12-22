/**
 * `GET /api/v1/sea-twin/port-twin?port=NLRTM&layer=ships|osm` (Task 13, Track A4), behind the
 * `sea_twin_beta` flag. Serves the port twin's published files from `sea-twin-latest`:
 * - `ships`: the hourly AIS snapshot inside the port box (no MMSI or name);
 * - `osm`: quays, piers, berths, anchorages and basins from OpenStreetMap (ODbL), rebuilt weekly.
 * See ./_asset.ts.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { PORT_TWINS } from '../../../../src/domain/seaTwin/portTwin';
import { SEA_TWIN_RELEASE_BASE, serveSeaTwinAsset } from './_asset';

export const OSM_ATTRIBUTION = '© OpenStreetMap contributors, ODbL';

export function portTwinFileName(unlocode: string, layer: 'ships' | 'osm'): string {
  return layer === 'ships' ? `port_twin_${unlocode.toLowerCase()}_ships.json` : `port_twin_${unlocode.toLowerCase()}_osm.geojson`;
}

export const portTwinUrl = (unlocode: string, layer: 'ships' | 'osm') => SEA_TWIN_RELEASE_BASE + portTwinFileName(unlocode, layer);

export function onRequestGet(context: PagesContext, fetchFn: typeof fetch = fetch): Promise<Response> {
  const q = new URL(context.request.url).searchParams;
  const port = (q.get('port') ?? '').toUpperCase();
  const layer = q.get('layer');
  if (!PORT_TWINS.some((p) => p.unlocode === port)) {
    return Promise.resolve(jsonResponse({ ok: false, error: 'UNKNOWN_PORT_TWIN', ports: PORT_TWINS.map((p) => p.unlocode) }, 400));
  }
  if (layer !== 'ships' && layer !== 'osm') {
    return Promise.resolve(jsonResponse({ ok: false, error: 'BAD_LAYER', layers: ['ships', 'osm'] }, 400));
  }
  return serveSeaTwinAsset(
    context,
    portTwinFileName(port, layer),
    layer === 'ships' ? 'ships' : 'features',
    fetchFn,
    layer === 'osm' ? { attribution: OSM_ATTRIBUTION } : undefined
  );
}
