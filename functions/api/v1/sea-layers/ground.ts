/**
 * The world stage's satellite ground: NASA Blue Marble Next Generation, a cloud-free picture of
 * the Earth made from MODIS (Terra) passes of 2004, 500 m per pixel, whole world.
 *
 * Route: GET /api/v1/sea-layers/ground/:z/:y/:x
 * Licence: U.S. Government / public domain (NASA Earth Science Open Data Policy), attribution required.
 */
import { proxyGibsTile, type GibsLayer, type TileCoords } from './_gibs_tile';

export const buildGroundUrl = ({ z, y, x }: TileCoords): string =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`;

/** The picture never changes, so it may be kept for a month. */
const GROUND: GibsLayer = { url: buildGroundUrl, mime: 'image/jpeg', unavailable: 'GROUND_UPSTREAM_UNAVAILABLE', maxAgeS: 30 * 86_400 };

export function handleGroundTile(
  request: Request,
  z: string,
  y: string,
  x: string,
  fetchFn: typeof fetch = fetch,
  waitUntil?: (promise: Promise<unknown>) => void
): Promise<Response> {
  return proxyGibsTile(GROUND, request, z, y, x, fetchFn, waitUntil);
}
