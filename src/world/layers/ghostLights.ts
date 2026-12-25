/**
 * Phase 10 ("Second eye from space"): faint ghost lights on the world map for Sentinel-1 SAR
 * CA-CFAR detections with no pass-time AIS match.
 *
 * Visually calm and secondary to live AIS vessels; strictly red/black in bridge night mode.
 */
import type maplibregl from 'maplibre-gl';
import type { GhostLightDetection } from '../data/ghostLights';
import type { Light } from '../light';

export const GHOST_LIGHTS_SOURCE_ID = 'world-ghost-lights';
export const GHOST_LIGHTS_HALO_LAYER = 'world-ghost-lights-halo';
export const GHOST_LIGHTS_CORE_LAYER = 'world-ghost-lights';

export interface GhostLightPalette {
  readonly haloColor: string;
  readonly haloOpacity: number;
  readonly coreColor: string;
  readonly coreOpacity: number;
  readonly strokeColor: string;
  readonly strokeOpacity: number;
}

export function ghostLightPalette(light: Light): GhostLightPalette {
  if (light === 'bridge') {
    return {
      haloColor: '#e86246',
      haloOpacity: 0.16,
      coreColor: '#ff6a4d',
      coreOpacity: 0.45,
      strokeColor: '#ff6a4d',
      strokeOpacity: 0.65,
    };
  }
  if (light === 'day') {
    return {
      haloColor: '#2a3e4d',
      haloOpacity: 0.16,
      coreColor: '#2a3e4d',
      coreOpacity: 0.48,
      strokeColor: '#0a1f30',
      strokeOpacity: 0.65,
    };
  }
  return {
    haloColor: '#dce7f2',
    haloOpacity: 0.18,
    coreColor: '#dce7f2',
    coreOpacity: 0.5,
    strokeColor: '#eef3f7',
    strokeOpacity: 0.52,
  };
}

export function ghostLightFeatures(detections: readonly GhostLightDetection[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: detections.map((d) => ({
      type: 'Feature',
      properties: {
        id: d.id,
        area: d.area,
        sceneId: d.sceneId,
        sceneUtc: d.sceneUtc,
        sizePx20m: d.sizePx20m,
        peakDn: d.peakDn,
      },
      geometry: {
        type: 'Point',
        coordinates: [d.lon, d.lat],
      },
    })),
  };
}

export function drawGhostLights(
  map: maplibregl.Map,
  detections: readonly GhostLightDetection[],
  before: string,
  light: Light
): void {
  const data = ghostLightFeatures(detections);
  const existing = map.getSource(GHOST_LIGHTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
    return;
  }
  if (detections.length === 0) return;

  const palette = ghostLightPalette(light);
  map.addSource(GHOST_LIGHTS_SOURCE_ID, { type: 'geojson', data });
  map.addLayer(
    {
      id: GHOST_LIGHTS_HALO_LAYER,
      type: 'circle',
      source: GHOST_LIGHTS_SOURCE_ID,
      paint: {
        'circle-color': palette.haloColor,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 5, 8, 9, 13, 13],
        'circle-blur': 0.85,
        'circle-opacity': palette.haloOpacity,
      },
    },
    before
  );
  map.addLayer(
    {
      id: GHOST_LIGHTS_CORE_LAYER,
      type: 'circle',
      source: GHOST_LIGHTS_SOURCE_ID,
      paint: {
        'circle-color': palette.coreColor,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 2, 8, 3.5, 13, 5],
        'circle-opacity': palette.coreOpacity,
        'circle-stroke-color': palette.strokeColor,
        'circle-stroke-width': 1,
        'circle-stroke-opacity': palette.strokeOpacity,
      },
    },
    before
  );
}
