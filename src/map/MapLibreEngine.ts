import maplibregl from 'maplibre-gl';
import { MapScene } from '@dvt3d/maplibre-three-plugin';
import {
  ECDIS_BRIDGE_PALETTES,
  type BridgeLightingMode,
} from '../theme/ecdisPalettes';
import { singleWebGLContext, type WebGLLeaseHandle } from '../core/webgl/SingleWebGLContext';
import {
  attachWebGLContextLossGuard,
  type ContextLossGuardHandle,
} from '../core/webgl/ContextLossGuard';

export interface MapLibreEngineConfig {
  container: HTMLElement;
  initialCenter: [number, number];
  globeMode?: boolean;
  lighting?: BridgeLightingMode;
}

export interface ManagedMapLibreInstance {
  map: maplibregl.Map;
  getThreeScene: () => MapScene | null;
  setLighting: (mode: BridgeLightingMode) => void;
  setGlobeMode: (globe: boolean) => void;
  destroy: () => void;
}

export function buildEcdisMapStyle(lighting: BridgeLightingMode): maplibregl.StyleSpecification {
  const pal = ECDIS_BRIDGE_PALETTES[lighting];
  return {
    version: 8,
    name: 'CAELUS Global ECDIS Vector Chart',
    sources: {
      'caelus-land': { type: 'geojson', data: '/api/geo/land' },
      'caelus-coastline': { type: 'geojson', data: '/api/geo/coastline' },
    },
    layers: [
      {
        id: 'abyssal-sea-bg',
        type: 'background',
        paint: { 'background-color': pal.seaBg },
      },
      {
        id: 'continental-land-fill',
        type: 'fill',
        source: 'caelus-land',
        paint: { 'fill-color': pal.landFill, 'fill-opacity': 0.96 },
      },
      {
        id: 'coastal-shelf-glow',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': pal.coastGlow,
          'line-width': 3.0,
          'line-opacity': 0.36,
          'line-blur': 2,
        },
      },
      {
        id: 'coastline-crisp',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': pal.coastLine,
          'line-width': 1.15,
          'line-opacity': 0.76,
        },
      },
    ],
  };
}

/**
 * Tekil WebGL bütçeli (`SingleWebGLContext`) ve 2 sn altı `webglcontextlost`
 * otomatik kurtarmalı MapLibre GL JS + maplibre-three-plugin motoru.
 */
export function createMapLibreEngine(config: MapLibreEngineConfig): ManagedMapLibreInstance {
  let map: maplibregl.Map | null = null;
  let threeScene: MapScene | null = null;
  let contextGuard: ContextLossGuardHandle | null = null;
  let lease: WebGLLeaseHandle | null = null;

  const lighting = config.lighting ?? 'dusk';

  lease = singleWebGLContext.handover('maplibre-engine', () => {
    contextGuard?.detach();
    contextGuard = null;
    threeScene = null;
    if (map) {
      try {
        map.remove();
      } catch {
        // Güvenli kapatma
      }
      map = null;
    }
  });

  map = new maplibregl.Map({
    container: config.container,
    style: buildEcdisMapStyle(lighting),
    center: config.initialCenter,
    zoom: config.globeMode ? 2.4 : 4.4,
    pitch: config.globeMode ? 16 : 50,
    bearing: config.globeMode ? 0 : -12,
    attributionControl: false,
    maxPitch: 72,
  });

  const canvas = map.getCanvas?.();
  if (canvas) {
    contextGuard = attachWebGLContextLossGuard(canvas, {
      ownerId: 'maplibre-engine',
      maxRecoveryTimeoutMs: 2000,
      onRestoreScene: () => {
        if (map) {
          map.triggerRepaint();
        }
      },
    });
  }

  map.on('style.load', () => {
    if (!map) return;
    try {
      map.setProjection({ type: config.globeMode ? 'globe' : 'mercator' } as any);
    } catch {
      // Projeksiyon uyumluluğu
    }
    try {
      threeScene = new MapScene(map as any, {
        enablePostProcessing: false,
        preserveDrawingBuffer: false,
      });
    } catch {
      threeScene = null;
    }
  });

  return {
    map,
    getThreeScene: () => threeScene,
    setLighting: (mode: BridgeLightingMode) => {
      if (!map || !map.isStyleLoaded()) return;
      const pal = ECDIS_BRIDGE_PALETTES[mode];
      map.setPaintProperty('abyssal-sea-bg', 'background-color', pal.seaBg);
      map.setPaintProperty('continental-land-fill', 'fill-color', pal.landFill);
      map.setPaintProperty('coastal-shelf-glow', 'line-color', pal.coastGlow);
      map.setPaintProperty('coastline-crisp', 'line-color', pal.coastLine);
    },
    setGlobeMode: (globe: boolean) => {
      if (!map || !map.isStyleLoaded()) return;
      try {
        map.setProjection({ type: globe ? 'globe' : 'mercator' } as any);
      } catch {
        // Projeksiyon geçişi
      }
    },
    destroy: () => {
      lease?.release();
      lease = null;
    },
  };
}
