/**
 * The land as a satellite sees it: NASA Blue Marble (MODIS, 2004, cloud-free, 500 m a pixel), cut
 * at the coast so that the sea stays the live wave light. Above the plain land, below the coast
 * line, the night shade and every ship. It leaves with the coarse coast it is cut by.
 */
import maplibregl from 'maplibre-gl';
import type { WorldLayer } from './layer';

const ID = 'world-ground';
const SCHEME = 'caelus-ground';
const TILE = 256;
const MAX_ZOOM = 8;

/** One land polygon in Web Mercator, 0 to 1 across the world: rings of x, y pairs, and its box. */
export interface LandShape {
  readonly rings: readonly Float64Array[];
  readonly box: readonly [number, number, number, number];
}

const mercatorY = (lat: number) => {
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

export function landShapes(land: GeoJSON.FeatureCollection): LandShape[] {
  return land.features.flatMap(({ geometry }) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.map((polygon) => {
      const box: [number, number, number, number] = [1, 1, 0, 0];
      const rings = polygon.map((ring) => {
        const flat = new Float64Array(ring.length * 2);
        ring.forEach(([lon, lat], i) => {
          const x = (lon! + 180) / 360;
          const y = mercatorY(lat!);
          flat[i * 2] = x;
          flat[i * 2 + 1] = y;
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
        });
        return flat;
      });
      return { rings, box };
    });
  });
}

/** The polygons that touch a tile. */
export function landInTile(land: readonly LandShape[], z: number, x: number, y: number): LandShape[] {
  const n = 2 ** z;
  return land.filter(({ box }) => box[0] * n < x + 1 && box[2] * n > x && box[1] * n < y + 1 && box[3] * n > y);
}

export function tileOf(url: string): { z: number; x: number; y: number } | null {
  const m = /^caelus-ground:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
  return m ? { z: Number(m[1]), y: Number(m[2]), x: Number(m[3]) } : null;
}

/** Far views are cut by the small coast file (50 KB sent, 1 : 110 million), close ones by the basemap's own. */
export const coastFile = (z: number): string => (z <= 3 ? '/geo/ne_110m_land.geojson' : '/geo/ne_50m_land.geojson');

const coasts = new Map<string, Promise<LandShape[]>>();

/** Each file is read once, and asked for again only if it failed. */
function readCoast(z: number): Promise<LandShape[]> {
  const file = coastFile(z);
  let coast = coasts.get(file);
  if (!coast) {
    coast = fetch(file)
      .then((r) => {
        if (!r.ok) throw new Error(`coast ${r.status}`);
        return r.json();
      })
      .then(landShapes);
    coast.catch(() => coasts.delete(file));
    coasts.set(file, coast);
  }
  return coast;
}

function clear(): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(1, 1));
}

/** Told of every real picture; open sea draws none. */
let pictureDrawn: (() => void) | null = null;

async function drawTile(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const tile = tileOf(url);
  if (!tile) throw new Error(`ground tile ${url}`);
  const { z, x, y } = tile;
  const shapes = landInTile(await readCoast(z), z, x, y);
  // Open sea: nothing to ask the server for.
  if (shapes.length === 0) return clear();
  const reply = await fetch(`/api/v1/sea-layers/ground/${z}/${y}/${x}`, { signal });
  // Cache unavailable tiles as empty clear bitmaps without calling `pictureDrawn`, avoiding per-zoom 404 storms.
  if (!reply.ok) return clear();
  const picture = await createImageBitmap(await reply.blob());
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d canvas');
  context.drawImage(picture, 0, 0, TILE, TILE);
  picture.close();
  const scale = 2 ** z * TILE;
  context.globalCompositeOperation = 'destination-in';
  context.beginPath();
  for (const { rings } of shapes) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const px = ring[i]! * scale - x * TILE;
        const py = ring[i + 1]! * scale - y * TILE;
        if (i === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
    }
  }
  context.fill('evenodd');
  pictureDrawn?.();
  return createImageBitmap(canvas);
}

let registered = false;

/** `onShown` is told once the first picture has arrived, so that its source can be named. */
export function createGroundLayer(before: string, onShown: () => void): WorldLayer<maplibregl.Map> {
  let map: maplibregl.Map | null = null;

  return {
    id: ID,
    mount(host) {
      map = host;
      if (!registered) {
        maplibregl.addProtocol(SCHEME, async ({ url }, abort) => ({ data: await drawTile(url, abort.signal) }));
        registered = true;
      }
      pictureDrawn = () => {
        pictureDrawn = null;
        onShown();
      };
      map.addSource(ID, { type: 'raster', tiles: [`${SCHEME}://{z}/{y}/{x}`], tileSize: TILE, maxzoom: MAX_ZOOM });
      map.addLayer(
        {
          id: ID,
          type: 'raster',
          source: ID,
          maxzoom: 11,
          paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 8, 1, 11, 0], 'raster-fade-duration': 300 },
        },
        map.getLayer(before) ? before : undefined
      );
    },
    update() {},
    setQuality() {},
    dispose() {
      pictureDrawn = null;
      if (map?.getLayer(ID)) map.removeLayer(ID);
      if (map?.getSource(ID)) map.removeSource(ID);
      map = null;
    },
  };
}
