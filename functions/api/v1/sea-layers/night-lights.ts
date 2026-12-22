/**
 * Prompt 27 (Part A.4): same-origin tile proxy for NASA GIBS WMTS VIIRS Black Marble night city lights.
 *
 * Route: GET /api/v1/sea-layers/night-lights/:z/:y/:x
 * Upstream: https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png
 * Licence: U.S. Government / public domain (NASA Earth Science Open Data Policy), attribution required.
 *
 * Proxying same-origin keeps `public/_headers` CSP (`img-src 'self'`) and COEP (`require-corp`) intact.
 */
import { GIBS_ATTRIBUTION, GIBS_MAX_ZOOM, proxyGibsTile, type GibsLayer, type TileCoords } from './_gibs_tile';

export { validateTileCoords, type TileCoords } from './_gibs_tile';
export const NASA_GIBS_BLACK_MARBLE_MAX_ZOOM = GIBS_MAX_ZOOM;
export const NASA_GIBS_BLACK_MARBLE_LAYER = 'VIIRS_Black_Marble';
export const NASA_GIBS_BLACK_MARBLE_DATE = '2016-01-01';
export const NASA_GIBS_BLACK_MARBLE_ATTRIBUTION = GIBS_ATTRIBUTION;

export function buildNasaGibsBlackMarbleUrl(coords: TileCoords): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${NASA_GIBS_BLACK_MARBLE_LAYER}/default/${NASA_GIBS_BLACK_MARBLE_DATE}/GoogleMapsCompatible_Level8/${coords.z}/${coords.y}/${coords.x}.png`;
}

const NIGHT_LIGHTS: GibsLayer = { url: buildNasaGibsBlackMarbleUrl, mime: 'image/png', unavailable: 'NIGHT_LIGHTS_UPSTREAM_UNAVAILABLE', maxAgeS: 86_400 };

export function handleNightLightsTile(
  request: Request,
  zRaw: string,
  yRaw: string,
  xRaw: string,
  fetchFn: typeof fetch = fetch,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<Response> {
  return proxyGibsTile(NIGHT_LIGHTS, request, zRaw, yRaw, xRaw, fetchFn, waitUntil);
}
