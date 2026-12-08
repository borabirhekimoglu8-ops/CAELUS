/**
 * CAELUS OS — PMTiles Offline/Hybrid Vector Protocol & Global Maritime Label Registry
 *
 * Registers the `pmtiles://` protocol on MapLibre GL JS v5 idempotently so offline or
 * locally-cached `.pmtiles` vector archives stream directly via HTTP Range requests with
 * zero external network egress (works identically on Cloudflare Pages `app.caelusmaritime.dev`,
 * local preview, and local CARBON daemon setups).
 */

import { Protocol } from 'pmtiles';

let registeredProtocol: Protocol | null = null;

export interface MapLibreProtocolHost {
  addProtocol: (customProtocol: string, loadFn: any) => void;
}

/**
 * Idempotently registers `pmtiles://` on MapLibre GL JS v5.
 */
export function registerCaelusPmtilesProtocol(maplibre: MapLibreProtocolHost): Protocol {
  if (!registeredProtocol) {
    registeredProtocol = new Protocol();
    try {
      maplibre.addProtocol('pmtiles', registeredProtocol.tile);
    } catch {
      // Safe fallback if already registered in hot-reload/test environment
    }
  }
  return registeredProtocol;
}

export interface LocalPmtilesDescriptor {
  available: boolean;
  pmtilesUrl: string | null;
  httpUrl: string | null;
}

let cachedPmtilesCheck: Promise<LocalPmtilesDescriptor> | null = null;

export function resetLocalPmtilesCacheForTests(): void {
  cachedPmtilesCheck = null;
}

async function probePmtilesCandidate(pathUrl: string): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  try {
    // 7-byte Range request verifies both HTTP Range support and real "PMTiles" magic header
    const res = await fetch(pathUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-6' },
      cache: 'no-store',
    });
    const ct = (res.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return false;
    if (res.status !== 200 && res.status !== 206) return false;
    if (res.headers?.get?.('x-caelus-pmtiles') === '1') return true;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength >= 7) {
      const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3], buf[4], buf[5], buf[6]);
      return magic === 'PMTiles';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Checks whether the offline vector `basemap.pmtiles` archive is served via
 * `/api/tiles/basemap.pmtiles` (Cloudflare Pages Function / Vite middleware with `x-caelus-pmtiles: 1`)
 * or static `/tiles/basemap.pmtiles`. Strictly same-origin (zero external requests).
 */
export function detectLocalPmtilesArchive(): Promise<LocalPmtilesDescriptor> {
  if (!cachedPmtilesCheck) {
    cachedPmtilesCheck = (async (): Promise<LocalPmtilesDescriptor> => {
      if (typeof window === 'undefined') {
        return { available: false, pmtilesUrl: null, httpUrl: null };
      }
      const origin = window.location.origin;
      const candidates = ['/api/tiles/basemap.pmtiles', '/tiles/basemap.pmtiles'];
      for (const candidate of candidates) {
        if (await probePmtilesCandidate(candidate)) {
          const fullHttp = `${origin}${candidate}`;
          return {
            available: true,
            pmtilesUrl: `pmtiles://${fullHttp}`,
            httpUrl: fullHttp,
          };
        }
      }
      return { available: false, pmtilesUrl: null, httpUrl: null };
    })();
  }
  return cachedPmtilesCheck;
}

export interface MaritimeSeaLabel {
  id: string;
  label: string;
  coord: [number, number];
  kind: 'ocean' | 'sea' | 'strait';
}

/**
 * Global maritime hydrographic reference labels (all hemispheres, zero regional bias).
 */
export const GLOBAL_MARITIME_LABELS: readonly MaritimeSeaLabel[] = [
  { id: 'lbl-n-atlantic', label: 'NORTH ATLANTIC OCEAN', coord: [-38, 34], kind: 'ocean' },
  { id: 'lbl-s-atlantic', label: 'SOUTH ATLANTIC OCEAN', coord: [-18, -22], kind: 'ocean' },
  { id: 'lbl-indian', label: 'INDIAN OCEAN', coord: [76, -16], kind: 'ocean' },
  { id: 'lbl-n-pacific', label: 'NORTH PACIFIC OCEAN', coord: [-155, 28], kind: 'ocean' },
  { id: 'lbl-s-pacific', label: 'SOUTH PACIFIC OCEAN', coord: [-130, -24], kind: 'ocean' },
  { id: 'lbl-med', label: 'MEDITERRANEAN SEA', coord: [18, 35.2], kind: 'sea' },
  { id: 'lbl-north-sea', label: 'NORTH SEA', coord: [3.2, 56.2], kind: 'sea' },
  { id: 'lbl-red-sea', label: 'RED SEA', coord: [38.2, 20.5], kind: 'sea' },
  { id: 'lbl-arabian', label: 'ARABIAN SEA', coord: [64.5, 15.0], kind: 'sea' },
  { id: 'lbl-s-china', label: 'SOUTH CHINA SEA', coord: [113.5, 13.0], kind: 'sea' },
  { id: 'lbl-gibraltar', label: 'Strait of Gibraltar', coord: [-5.6, 35.95], kind: 'strait' },
  { id: 'lbl-suez', label: 'Suez Canal', coord: [32.35, 30.6], kind: 'strait' },
  { id: 'lbl-bab', label: 'Bab el-Mandeb', coord: [43.3, 12.6], kind: 'strait' },
  { id: 'lbl-hormuz', label: 'Strait of Hormuz', coord: [56.3, 26.55], kind: 'strait' },
  { id: 'lbl-malacca', label: 'Strait of Malacca', coord: [101.2, 2.8], kind: 'strait' },
  { id: 'lbl-panama', label: 'Panama Canal', coord: [-79.7, 9.1], kind: 'strait' },
  { id: 'lbl-bosphorus', label: 'Turkish Straits', coord: [29.05, 41.12], kind: 'strait' },
  { id: 'lbl-english-ch', label: 'English Channel', coord: [-1.5, 50.1], kind: 'strait' },
];

/**
 * Generates a clean 15-degree global navigation graticule GeoJSON for crisp Mercator & Globe depth.
 */
export function buildNavigationGraticuleGeoJson(): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

  for (let lat = -75; lat <= 75; lat += 15) {
    const coords: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 5) {
      coords.push([lon, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { kind: lat === 0 ? 'equator' : 'parallel', value: lat },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  for (let lon = -180; lon <= 180; lon += 15) {
    const coords: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 5) {
      coords.push([lon, lat]);
    }
    features.push({
      type: 'Feature',
      properties: { kind: lon === 0 ? 'prime' : 'meridian', value: lon },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  return { type: 'FeatureCollection', features };
}
