/**
 * K8 — Civilian GNSS Safety Warning MapLibre Layer (`src/world/layers/gnssSafety.ts`).
 *
 * Rules (`docs/roadmap/k8-gnss-civilian-design.md` §6):
 * - Draws 0.5° × 0.5° cell boundaries ONLY for non-stale `verified_warning` cells (`N >= 3` commercial ships).
 * - Candidate, normal, unknown, and aged/offline (`stale === true`) cells are NEVER drawn in red on the map.
 * - Uses `#b8452f` dashed stroke in day/dusk/night and monochrome `#ff6a4d` in bridge red-light mode.
 * - Zero pulsing animations (`prefers-reduced-motion` safe at all times).
 */
import type maplibregl from 'maplibre-gl';
import type { GnssSafetyCell } from '../../domain/gnss';
import type { Light } from '../light';

export const GNSS_SAFETY_SOURCE_ID = 'world-gnss-safety';
export const GNSS_SAFETY_FILL_LAYER = 'world-gnss-safety-fill';
export const GNSS_SAFETY_OUTLINE_LAYER = 'world-gnss-safety-outline';

export interface GnssSafetyLayerPalette {
  readonly strokeColor: string;
  readonly fillColor: string;
  readonly fillOpacity: number;
}

export function gnssSafetyPalette(light: Light): GnssSafetyLayerPalette {
  if (light === 'bridge') {
    return {
      strokeColor: '#ff6a4d',
      fillColor: '#ff6a4d',
      fillOpacity: 0.1,
    };
  }
  return {
    strokeColor: '#b8452f',
    fillColor: '#b8452f',
    fillOpacity: 0.08,
  };
}

export function gnssSafetyFeatures(cells: readonly GnssSafetyCell[]): GeoJSON.FeatureCollection {
  const activeVerified = cells.filter((c) => c.status === 'verified_warning' && !c.stale);
  return {
    type: 'FeatureCollection',
    features: activeVerified.map((cell) => {
      const [west, south, east, north] = cell.bbox;
      return {
        type: 'Feature',
        properties: {
          cellId: cell.cellId,
          pairedShips: cell.pairedShips,
          anomalousShips: cell.anomalousShips,
          windowStartUtc: cell.windowStartUtc,
          windowEndUtc: cell.windowEndUtc,
          sha256: cell.sha256,
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [west, south],
              [east, south],
              [east, north],
              [west, north],
              [west, south],
            ],
          ],
        },
      };
    }),
  };
}

export function drawGnssSafetyCells(
  map: maplibregl.Map,
  cells: readonly GnssSafetyCell[],
  before: string,
  light: Light
): void {
  const data = gnssSafetyFeatures(cells);
  const existing = map.getSource(GNSS_SAFETY_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
    return;
  }
  if (data.features.length === 0) return;

  const palette = gnssSafetyPalette(light);
  map.addSource(GNSS_SAFETY_SOURCE_ID, { type: 'geojson', data });
  map.addLayer(
    {
      id: GNSS_SAFETY_FILL_LAYER,
      type: 'fill',
      source: GNSS_SAFETY_SOURCE_ID,
      paint: {
        'fill-color': palette.fillColor,
        'fill-opacity': palette.fillOpacity,
      },
    },
    before
  );
  map.addLayer(
    {
      id: GNSS_SAFETY_OUTLINE_LAYER,
      type: 'line',
      source: GNSS_SAFETY_SOURCE_ID,
      paint: {
        'line-color': palette.strokeColor,
        'line-width': 2,
        'line-dasharray': [4, 2],
      },
    },
    before
  );
}
