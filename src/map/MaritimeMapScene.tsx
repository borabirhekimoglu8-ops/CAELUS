import React, { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { VERIFIED_MARITIME_PORTS, type MaritimePort } from '../data/portsRegistry';
import { webglBudgetGuard } from '../webgl/webglBudgetGuard';
import { loadImoVesselGlbFromVault } from '../three/glbVault';
import {
  ECDIS_BRIDGE_PALETTES,
  type BridgeLightingMode,
} from '../theme/ecdisPalettes';
import { splitAntimeridianLineString } from './antimeridian';
import {
  buildNavigationGraticuleGeoJson,
  detectLocalPmtilesArchive,
  GLOBAL_MARITIME_LABELS,
  registerCaelusPmtilesProtocol,
} from './pmtilesProtocol';
import { buildWindWaveGeoJson } from './windWaveParticleLayer';
import {
  evaluateColregsTrafficBatch,
  synthesizeCorridorAisTraffic,
} from './ColregsCpaLayer';
import { evaluateIso15016WaveWindLoss } from './Iso15016WaveLoss';
import { evaluateBathymetryUkcCrossSection } from './BathymetryUKCLayer';
import { evaluateAnchorageCongestionZones } from './AnchorageHeatLayer';
import { GLOBAL_GREEN_CORRIDOR_PORTS } from './GreenCorridorLayer';
import {
  buildSubseaInfrastructureGeoJson,
  evaluateSubseaInfrastructureProximity,
} from './SubseaInfraLayer';
import { GLOBAL_GNSS_JAMMING_ZONES } from './SpoofingAnomalyLayer';
import { computeSynchronizedConvoyFormation } from './ConvoyTacticalLayer';
import {
  DEFAULT_WAVE2_MAP_LAYERS,
  type Wave2MapLayerFlags,
} from '../components/TacticalPhysicsOverlaysDrawer';

interface MaritimeMapSceneProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  globeMode: boolean;
  showPortDensity: boolean;
  showWindParticles: boolean;
  bridgeLighting: BridgeLightingMode;
  voyageProgress: number; // 0..1
  windSpeedKnots: number;
  windDirectionDeg: number;
  wave2Layers?: Wave2MapLayerFlags;
  onSelectPortFromMap?: (port: MaritimePort) => void;
  onUpdateViaPoints?: (viaPoints: [number, number][]) => void;
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const GRATICULE_FC = buildNavigationGraticuleGeoJson();
const SUBSEA_FC = buildSubseaInfrastructureGeoJson();

let cachedBaseGeoPromise: Promise<{
  land: GeoJSON.FeatureCollection;
  coastline: GeoJSON.FeatureCollection;
}> | null = null;

function getCachedBaseGeo(): Promise<{
  land: GeoJSON.FeatureCollection;
  coastline: GeoJSON.FeatureCollection;
}> {
  if (!cachedBaseGeoPromise) {
    cachedBaseGeoPromise = Promise.all([
      fetch('/api/geo/land')
        .then((r) => (r.ok ? r.json() : EMPTY_FC))
        .catch(() => EMPTY_FC),
      fetch('/api/geo/coastline')
        .then((r) => (r.ok ? r.json() : EMPTY_FC))
        .catch(() => EMPTY_FC),
    ]).then(([land, coastline]) => ({ land, coastline }));
  }
  return cachedBaseGeoPromise;
}

function rgbTupleToHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function buildMaritimeVectorStyle(lighting: BridgeLightingMode): maplibregl.StyleSpecification {
  const pal = ECDIS_BRIDGE_PALETTES[lighting];
  const isLight = lighting === 'day';
  const routeHex = rgbTupleToHex(pal.routeRgb);

  return {
    version: 8,
    name: 'CAELUS Unified Spatial & Globe Chart',
    sources: {
      'caelus-graticule': { type: 'geojson', data: GRATICULE_FC },
      'caelus-land': { type: 'geojson', data: EMPTY_FC },
      'caelus-coastline': { type: 'geojson', data: EMPTY_FC },
      'caelus-subsea': { type: 'geojson', data: SUBSEA_FC },
      'caelus-subsea-alerts': { type: 'geojson', data: EMPTY_FC },
      'caelus-wind': { type: 'geojson', data: EMPTY_FC },
      'caelus-spoofing': { type: 'geojson', data: EMPTY_FC },
      'caelus-anchorage': { type: 'geojson', data: EMPTY_FC },
      'caelus-green-ports': { type: 'geojson', data: EMPTY_FC },
      'caelus-turning-basins': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-base': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-shoals': { type: 'geojson', data: EMPTY_FC },
      'caelus-route-progress': { type: 'geojson', data: EMPTY_FC },
      'caelus-colregs': { type: 'geojson', data: EMPTY_FC },
      'caelus-convoy': { type: 'geojson', data: EMPTY_FC },
      'caelus-bend-handles': { type: 'geojson', data: EMPTY_FC },
      'caelus-ports': { type: 'geojson', data: EMPTY_FC },
      'caelus-vessel-cursor': { type: 'geojson', data: EMPTY_FC },
    },
    layers: [
      {
        id: 'abyssal-sea-bg',
        type: 'background',
        paint: {
          'background-color': pal.seaBg,
        },
      },
      {
        id: 'navigation-graticule',
        type: 'line',
        source: 'caelus-graticule',
        paint: {
          'line-color': isLight ? '#94A3B8' : '#334155',
          'line-width': ['case', ['==', ['get', 'kind'], 'equator'], 1.1, 0.55],
          'line-opacity': isLight ? 0.38 : 0.28,
        },
      },
      {
        id: 'continental-land-fill',
        type: 'fill',
        source: 'caelus-land',
        paint: {
          'fill-color': pal.landFill,
          'fill-opacity': 0.98,
        },
      },
      {
        id: 'coastal-shelf-glow',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': pal.coastGlow,
          'line-width': 2.6,
          'line-opacity': isLight ? 0.45 : 0.32,
          'line-blur': 1.5,
        },
      },
      {
        id: 'coastline-crisp',
        type: 'line',
        source: 'caelus-coastline',
        paint: {
          'line-color': pal.coastLine,
          'line-width': 1.1,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'global-port-density-heat',
        type: 'heatmap',
        source: 'caelus-ports',
        layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'maxLoaMeters'], 100, 0.3, 400, 1.0],
          'heatmap-intensity': 1.1,
          'heatmap-radius': 28,
          'heatmap-opacity': 0.62,
        },
      },
      {
        id: 'spoofing-jamming-fill',
        type: 'fill',
        source: 'caelus-spoofing',
        paint: {
          'fill-color': '#DC2626',
          'fill-opacity': 0.12,
        },
      },
      {
        id: 'spoofing-jamming-line',
        type: 'line',
        source: 'caelus-spoofing',
        paint: {
          'line-color': '#B91C1C',
          'line-width': 1.2,
          'line-dasharray': [4, 3],
          'line-opacity': 0.65,
        },
      },
      {
        id: 'subsea-cables-line',
        type: 'line',
        source: 'caelus-subsea',
        paint: {
          'line-color': [
            'case',
            ['==', ['get', 'kind'], 'gas_pipeline'],
            '#B91C1C',
            isLight ? '#2563EB' : '#94A3B8',
          ],
          'line-width': ['case', ['==', ['get', 'kind'], 'gas_pipeline'], 2.0, 1.25],
          'line-opacity': isLight ? 0.52 : 0.45,
          'line-dasharray': [4, 2],
        },
      },
      {
        id: 'subsea-alert-beacons',
        type: 'circle',
        source: 'caelus-subsea-alerts',
        paint: {
          'circle-radius': 8,
          'circle-color': ['case', ['==', ['get', 'alertLevel'], 'critical'], '#B91C1C', '#D97706'],
          'circle-opacity': 0.85,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'wind-wave-flow-streaks',
        type: 'line',
        source: 'caelus-wind',
        paint: {
          'line-color': isLight ? '#1E3A8A' : '#93C5FD',
          'line-width': 1.35,
          'line-opacity': ['coalesce', ['get', 'opacity'], 0.45],
        },
      },
      {
        id: 'turning-basins-fill',
        type: 'fill',
        source: 'caelus-turning-basins',
        paint: {
          'fill-color': '#1E3A8A',
          'fill-opacity': 0.14,
        },
      },
      {
        id: 'turning-basins-line',
        type: 'line',
        source: 'caelus-turning-basins',
        paint: {
          'line-color': '#1E3A8A',
          'line-width': 1.4,
          'line-opacity': 0.72,
        },
      },
      {
        id: 'anchorage-zones-circle',
        type: 'circle',
        source: 'caelus-anchorage',
        paint: {
          'circle-radius': ['coalesce', ['get', 'radiusPx'], 7],
          'circle-color': '#D97706',
          'circle-opacity': 0.35,
          'circle-stroke-width': 1.4,
          'circle-stroke-color': '#B45309',
        },
      },
      {
        id: 'green-corridor-ports',
        type: 'circle',
        source: 'caelus-green-ports',
        paint: {
          'circle-radius': 6,
          'circle-color': '#15803D',
          'circle-opacity': 0.85,
          'circle-stroke-width': 1.6,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'active-sea-route-base',
        type: 'line',
        source: 'caelus-route-base',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isLight ? '#1E3A8A' : routeHex,
          'line-width': 3.2,
          'line-opacity': 0.78,
        },
      },
      {
        id: 'active-sea-route-shoals',
        type: 'line',
        source: 'caelus-route-shoals',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': ['case', ['==', ['get', 'risk'], 'critical'], '#B91C1C', '#D97706'],
          'line-width': 5.0,
          'line-opacity': 0.92,
        },
      },
      {
        id: 'active-sea-route-progress',
        type: 'line',
        source: 'caelus-route-progress',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isLight ? '#0F172A' : '#FFFFFF',
          'line-width': 4.4,
          'line-opacity': 0.95,
        },
      },
      {
        id: 'colregs-targets-circle',
        type: 'circle',
        source: 'caelus-colregs',
        paint: {
          'circle-radius': 5.5,
          'circle-color': ['case', ['==', ['get', 'risk'], 'high'], '#B91C1C', '#0284C7'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'convoy-members-circle',
        type: 'circle',
        source: 'caelus-convoy',
        paint: {
          'circle-radius': 5,
          'circle-color': '#1E3A8A',
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'global-maritime-ports-circle',
        type: 'circle',
        source: 'caelus-ports',
        paint: {
          'circle-radius': [
            'case',
            ['any', ['==', ['get', 'role'], 'origin'], ['==', ['get', 'role'], 'destination']],
            7.5,
            4.2,
          ],
          'circle-color': [
            'case',
            ['==', ['get', 'role'], 'origin'],
            '#1E3A8A',
            ['==', ['get', 'role'], 'destination'],
            '#B91C1C',
            isLight ? '#475569' : '#94A3B8',
          ],
          'circle-stroke-width': 1.6,
          'circle-stroke-color': '#FFFFFF',
          'circle-opacity': 0.92,
        },
      },
      {
        id: 'route-bend-handles-circle',
        type: 'circle',
        source: 'caelus-bend-handles',
        paint: {
          'circle-radius': 6,
          'circle-color': '#FFFFFF',
          'circle-stroke-width': 2.2,
          'circle-stroke-color': '#1E3A8A',
        },
      },
      {
        id: 'active-vessel-cursor-circle',
        type: 'circle',
        source: 'caelus-vessel-cursor',
        paint: {
          'circle-radius': 7.5,
          'circle-color': '#1E3A8A',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#FFFFFF',
        },
      },
    ],
  };
}

export const MaritimeMapScene: React.FC<MaritimeMapSceneProps> = ({
  route,
  vessel,
  globeMode,
  showPortDensity,
  showWindParticles,
  bridgeLighting,
  voyageProgress,
  windSpeedKnots,
  windDirectionDeg,
  wave2Layers = DEFAULT_WAVE2_MAP_LAYERS,
  onSelectPortFromMap,
  onUpdateViaPoints,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef<boolean>(false);
  const mapSceneRef = useRef<any>(null);
  const shipGroupRef = useRef<any>(null);
  const animTimerRef = useRef<number>(0);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const draggingViaIdxRef = useRef<number | null>(null);
  const routeRef = useRef(route);
  const globeModeRef = useRef(globeMode);
  const onUpdateViaPointsRef = useRef(onUpdateViaPoints);
  const onSelectPortRef = useRef(onSelectPortFromMap);

  routeRef.current = route;
  globeModeRef.current = globeMode;
  onUpdateViaPointsRef.current = onUpdateViaPoints;
  onSelectPortRef.current = onSelectPortFromMap;

  // Single WebGL2 Context Initialization (MapLibre GL JS v5 — Native Mercator <-> Globe)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;

    const releaseBudget = webglBudgetGuard.acquire('maplibre-deck', () => {
      disposed = true;
      window.cancelAnimationFrame(animTimerRef.current);
      for (const mk of markersRef.current) {
        try {
          mk.remove();
        } catch {
          // safe cleanup
        }
      }
      markersRef.current = [];

      if (mapSceneRef.current) {
        try {
          const ms: any = mapSceneRef.current;
          ms._cameraSync?.dispose?.();
          ms._renderer?.dispose?.();
          ms.dispose?.();
          if (mapRef.current?.getLayer('map_scene_layer')) {
            mapRef.current.removeLayer('map_scene_layer');
          }
        } catch {
          // safe Three.js cleanup
        }
        mapSceneRef.current = null;
      }
      shipGroupRef.current = null;

      if (mapRef.current) {
        try {
          const m = mapRef.current;
          const gl =
            m.getCanvas()?.getContext('webgl2') ||
            m.getCanvas()?.getContext('webgl');
          m.remove();
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {
          // safe map cleanup
        }
        mapRef.current = null;
      }
    });

    // Idempotent PMTiles protocol registration on MapLibre GL JS v5
    registerCaelusPmtilesProtocol(maplibregl as any);

    const midIdx = Math.floor(route.pathCoords.length / 2);
    const initialCenter = route.pathCoords[midIdx] || [12.0, 28.0];

    const isJsdom =
      typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');

    if (isJsdom) {
      return () => {
        releaseBudget();
      };
    }

    const map = new maplibregl.Map({
      container: el,
      style: buildMaritimeVectorStyle(bridgeLighting),
      center: initialCenter,
      zoom: globeMode ? 2.1 : 4.2,
      pitch: globeMode ? 12 : 42,
      bearing: globeMode ? 0 : -8,
      attributionControl: false,
      maxPitch: 70,
    });

    mapRef.current = map;

    map.on('style.load', () => {
      if (disposed) return;
      styleReadyRef.current = true;
      try {
        map.setProjection({ type: globeModeRef.current ? 'globe' : 'mercator' } as any);
        if (typeof (map as any).setSky === 'function') {
          (map as any).setSky({
            'sky-color': '#DCE8F5',
            'sky-horizon-blend': 0.35,
            'horizon-color': '#F8FAFC',
            'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 5, 0.45, 7, 0],
          });
        }
      } catch {
        // projection fallback
      }

      // Optional local offline PMTiles archive detection (zero external network)
      detectLocalPmtilesArchive().then((desc) => {
        if (disposed || mapRef.current !== map || !desc.available || !desc.pmtilesUrl) return;
        try {
          if (!map.getSource('caelus-pmtiles-basemap')) {
            map.addSource('caelus-pmtiles-basemap', {
              type: 'vector',
              url: desc.pmtilesUrl,
            });
          }
        } catch {
          // optional vector archive
        }
      });

      getCachedBaseGeo().then(({ land, coastline }) => {
        if (disposed || mapRef.current !== map) return;
        try {
          (map.getSource('caelus-land') as maplibregl.GeoJSONSource | undefined)?.setData(land);
          (map.getSource('caelus-coastline') as maplibregl.GeoJSONSource | undefined)?.setData(
            coastline
          );
        } catch {
          // style closing safely
        }
      });
    });

    // Click handler for ports & route bending
    map.on('click', 'global-maritime-ports-circle', (ev) => {
      const feat = ev.features?.[0];
      const code = feat?.properties?.unlocode;
      if (code && onSelectPortRef.current) {
        const found = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === code);
        if (found) onSelectPortRef.current(found);
      }
    });

    map.on('click', 'active-sea-route-base', (ev) => {
      if (onUpdateViaPointsRef.current) {
        const clicked: [number, number] = [
          Number(ev.lngLat.lng.toFixed(4)),
          Number(ev.lngLat.lat.toFixed(4)),
        ];
        onUpdateViaPointsRef.current([...routeRef.current.viaPoints, clicked]);
      }
    });

    map.on('mousedown', 'route-bend-handles-circle', (ev) => {
      const feat = ev.features?.[0];
      if (!feat || !onUpdateViaPointsRef.current) return;
      ev.preventDefault();
      map.dragPan.disable();
      const isVirtual = Boolean(feat.properties?.isVirtual);
      const idx = Number(feat.properties?.idx ?? 0);
      if (isVirtual) {
        const coord: [number, number] = [
          Number(ev.lngLat.lng.toFixed(4)),
          Number(ev.lngLat.lat.toFixed(4)),
        ];
        onUpdateViaPointsRef.current([coord]);
        draggingViaIdxRef.current = 0;
      } else {
        draggingViaIdxRef.current = idx;
      }
    });

    const onMouseMove = (ev: maplibregl.MapMouseEvent) => {
      if (draggingViaIdxRef.current === null || !onUpdateViaPointsRef.current) return;
      const idx = draggingViaIdxRef.current;
      const next = [...routeRef.current.viaPoints];
      next[idx] = [Number(ev.lngLat.lng.toFixed(4)), Number(ev.lngLat.lat.toFixed(4))];
      onUpdateViaPointsRef.current(next);
    };

    const onMouseUp = () => {
      if (draggingViaIdxRef.current !== null) {
        draggingViaIdxRef.current = null;
        map.dragPan.enable();
      }
    };

    map.on('mousemove', onMouseMove);
    map.on('mouseup', onMouseUp);

    return () => {
      styleReadyRef.current = false;
      map.off('mousemove', onMouseMove);
      map.off('mouseup', onMouseUp);
      releaseBudget();
    };
  }, []);

  // Crisp Maritime Labels via MapLibre Markers (auto-occluded behind 3D globe horizon, zero external font requests)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const mk of markersRef.current) {
      try {
        mk.remove();
      } catch {
        // safe
      }
    }
    markersRef.current = [];

    const isLight = bridgeLighting === 'day';
    const nextMarkers: maplibregl.Marker[] = [];

    // Active Origin & Destination UN/LOCODE institutional tags
    const portTags: Array<{ port: MaritimePort; role: 'origin' | 'destination' }> = [
      { port: route.origin, role: 'origin' },
      { port: route.destination, role: 'destination' },
    ];
    for (const { port, role } of portTags) {
      const node = document.createElement('div');
      node.style.cssText = [
        'pointer-events:none',
        'font-family:var(--font-mono)',
        'font-size:10.5px',
        'font-weight:700',
        'letter-spacing:0.04em',
        'padding:2px 6px',
        'border-radius:4px',
        'white-space:nowrap',
        role === 'origin'
          ? 'background:#1E3A8A;color:#FFFFFF;border:1px solid #FFFFFF;'
          : 'background:#B91C1C;color:#FFFFFF;border:1px solid #FFFFFF;',
        'box-shadow:0 2px 6px rgba(15,23,42,0.22)',
      ].join(';');
      node.textContent = `${port.unlocode} · ${port.name}`;
      const mk = new maplibregl.Marker({
        element: node,
        anchor: 'bottom',
        offset: [0, -10],
        opacityWhenCovered: '0',
      } as any)
        .setLngLat([port.lon, port.lat])
        .addTo(map);
      nextMarkers.push(mk);
    }

    // Hydrographic ocean/sea/strait reference labels
    for (const lbl of GLOBAL_MARITIME_LABELS) {
      const node = document.createElement('div');
      node.style.cssText = [
        'pointer-events:none',
        'user-select:none',
        'white-space:nowrap',
        lbl.kind === 'ocean'
          ? 'font-size:10px;font-weight:600;letter-spacing:0.18em;opacity:0.55;'
          : lbl.kind === 'sea'
            ? 'font-size:9.5px;font-weight:600;letter-spacing:0.12em;opacity:0.65;'
            : 'font-size:9px;font-weight:500;letter-spacing:0.04em;opacity:0.75;',
        `color:${isLight ? '#334155' : '#94A3B8'}`,
        `text-shadow:${isLight ? '0 1px 2px rgba(255,255,255,0.85)' : '0 1px 2px rgba(0,0,0,0.8)'}`,
      ].join(';');
      node.textContent = lbl.label;
      const mk = new maplibregl.Marker({
        element: node,
        anchor: 'center',
        opacityWhenCovered: '0',
      } as any)
        .setLngLat(lbl.coord)
        .addTo(map);
      nextMarkers.push(mk);
    }

    markersRef.current = nextMarkers;
    return () => {
      for (const mk of nextMarkers) {
        try {
          mk.remove();
        } catch {
          // safe
        }
      }
    };
  }, [route.origin.unlocode, route.destination.unlocode, bridgeLighting]);

  // Dynamic Lighting Palette Update (Institutional Swiss Light / Dusk / Night)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const pal = ECDIS_BRIDGE_PALETTES[bridgeLighting];
    const isLight = bridgeLighting === 'day';
    const routeHex = rgbTupleToHex(pal.routeRgb);
    try {
      map.setPaintProperty('abyssal-sea-bg', 'background-color', pal.seaBg);
      map.setPaintProperty('continental-land-fill', 'fill-color', pal.landFill);
      map.setPaintProperty('coastal-shelf-glow', 'line-color', pal.coastGlow);
      map.setPaintProperty('coastline-crisp', 'line-color', pal.coastLine);
      map.setPaintProperty('navigation-graticule', 'line-color', isLight ? '#94A3B8' : '#334155');
      map.setPaintProperty('wind-wave-flow-streaks', 'line-color', isLight ? '#1E3A8A' : '#93C5FD');
      map.setPaintProperty('active-sea-route-base', 'line-color', isLight ? '#1E3A8A' : routeHex);
      map.setPaintProperty('active-sea-route-progress', 'line-color', isLight ? '#0F172A' : '#FFFFFF');
    } catch {
      // style loading
    }
  }, [bridgeLighting]);

  // Single-Context MapLibre v5 Projection Switch: Mercator <-> Native 3D Globe (60 FPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyProjection = () => {
      try {
        map.setProjection({ type: globeMode ? 'globe' : 'mercator' } as any);
        const midIdx = Math.floor(routeRef.current.pathCoords.length / 2);
        const center = routeRef.current.pathCoords[midIdx] || [18.0, 26.0];
        if (globeMode) {
          map.easeTo({
            center,
            zoom: 1.55,
            pitch: 10,
            bearing: 0,
            duration: 700,
          });
        } else if (routeRef.current.pathCoords.length >= 2) {
          const bounds = new maplibregl.LngLatBounds(
            routeRef.current.pathCoords[0],
            routeRef.current.pathCoords[0]
          );
          for (const pt of routeRef.current.pathCoords) bounds.extend(pt);
          map.fitBounds(bounds, {
            padding: { top: 82, bottom: 112, left: 96, right: 82 },
            pitch: 42,
            bearing: -8,
            duration: 700,
            maxZoom: 10.2,
          });
        }
      } catch {
        // safe transition
      }
    };

    if (styleReadyRef.current || map.isStyleLoaded()) {
      applyProjection();
    } else {
      map.once('style.load', applyProjection);
    }
  }, [globeMode]);

  // Fit bounds when origin/destination changes in Mercator mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || globeMode || route.pathCoords.length < 2) return;
    const bounds = new maplibregl.LngLatBounds(route.pathCoords[0], route.pathCoords[0]);
    for (const pt of route.pathCoords) {
      bounds.extend(pt);
    }
    try {
      map.fitBounds(bounds, {
        padding: { top: 82, bottom: 112, left: 96, right: 82 },
        pitch: 42,
        bearing: -8,
        duration: 750,
        maxZoom: 10.2,
      });
    } catch {
      // antimeridian safe
    }
  }, [route.origin.unlocode, route.destination.unlocode, globeMode]);

  // Place verified 3D `.glb` digital twin on Mercator map when vault holds a model
  useEffect(() => {
    let active = true;
    const mapScene = mapSceneRef.current;
    const cleanupPlacedGroups = () => {
      if (!mapScene || !shipGroupRef.current) return;
      const list = Array.isArray(shipGroupRef.current)
        ? shipGroupRef.current
        : [shipGroupRef.current];
      for (const grp of list) {
        try {
          mapScene.removeObject(grp);
        } catch {
          // cleanup
        }
      }
      shipGroupRef.current = null;
    };

    cleanupPlacedGroups();
    if (!vessel || !mapRef.current || globeMode) return;

    loadImoVesselGlbFromVault(vessel.imo, vessel).then(async (bytes) => {
      if (!active || !bytes || !mapRef.current || globeMode) return;
      const [{ Creator, MapScene }, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('@dvt3d/maplibre-three-plugin'),
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('meshoptimizer'),
      ]);
      if (!active || !mapRef.current || globeMode) return;
      if (!mapSceneRef.current && (styleReadyRef.current || mapRef.current.isStyleLoaded())) {
        try {
          mapSceneRef.current = new MapScene(mapRef.current as any, {
            enablePostProcessing: false,
            preserveDrawingBuffer: false,
          });
        } catch {
          mapSceneRef.current = null;
        }
      }
      if (!mapSceneRef.current) return;
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder as any);
      loader.parse(
        bytes.slice().buffer,
        '',
        (gltf) => {
          if (!active || !mapSceneRef.current) return;
          if (wave2Layers.convoyTactical) {
            const snap = computeSynchronizedConvoyFormation({
              route,
              voyageProgress,
              leadVessel: vessel,
            });
            const placed: any[] = [];
            for (const member of snap.members) {
              const rtc = Creator.createRTCGroup(
                [member.position[0], member.position[1], 0],
                [0, 0, (-member.headingDeg * Math.PI) / 180],
                [1, 1, 1]
              );
              rtc.add(gltf.scene.clone(true));
              mapSceneRef.current.addObject(rtc);
              placed.push(rtc);
            }
            shipGroupRef.current = placed;
          } else {
            const activeIdx = Math.min(
              route.pathCoords.length - 1,
              Math.round(voyageProgress * (route.pathCoords.length - 1))
            );
            const shipPt = route.pathCoords[activeIdx] || [route.origin.lon, route.origin.lat];
            const rtcGroup = Creator.createRTCGroup(
              [shipPt[0], shipPt[1], 0],
              [0, 0, 0],
              [1, 1, 1]
            );
            rtcGroup.add(gltf.scene);
            mapSceneRef.current.addObject(rtcGroup);
            shipGroupRef.current = [rtcGroup];
          }
        },
        () => {
          // silent fallback
        }
      );
    });

    return () => {
      active = false;
      cleanupPlacedGroups();
    };
  }, [vessel, route, voyageProgress, wave2Layers.convoyTactical, globeMode]);

  // Synchronize all native MapLibre GeoJSON sources & gentle wind/wave flow animation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pushStaticSources = () => {
      const setSourceData = (id: string, fc: GeoJSON.FeatureCollection) => {
        try {
          (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(fc);
        } catch {
          // source initializing
        }
      };

      const shipIdx = Math.min(
        route.pathCoords.length - 1,
        Math.max(0, Math.round(voyageProgress * (route.pathCoords.length - 1)))
      );
      const activeShipCoord = route.pathCoords[shipIdx] || [route.origin.lon, route.origin.lat];
      const loaMeters = vessel?.loaMeters ?? 120;
      const draftMeters = vessel?.draftMeters ?? 5.5;
      const calmSpeedKnots = vessel?.serviceSpeedKnots ?? 20;

      // 1. Subsea Infrastructure (RFC 7946 split MultiLineString + proximity alerts)
      if (wave2Layers.subseaInfra) {
        setSourceData('caelus-subsea', SUBSEA_FC);
        const hits = evaluateSubseaInfrastructureProximity([
          activeShipCoord,
          route.origin.breakwaterExit,
          route.destination.breakwaterExit,
          route.destinationTurningBasin.windDriftVector.toCoord,
        ]).filter((h) => h.alertLevel !== 'safe');
        setSourceData('caelus-subsea-alerts', {
          type: 'FeatureCollection',
          features: hits.map((h) => ({
            type: 'Feature',
            properties: { alertLevel: h.alertLevel, nameTr: h.asset.nameTr },
            geometry: { type: 'Point', coordinates: h.closestPointOnAsset },
          })),
        });
      } else {
        setSourceData('caelus-subsea', EMPTY_FC);
        setSourceData('caelus-subsea-alerts', EMPTY_FC);
      }

      // 2. Active Sea Route (RFC 7946 antimeridian split) & Progress Trail
      const splitRoute = splitAntimeridianLineString(route.pathCoords);
      setSourceData('caelus-route-base', {
        type: 'FeatureCollection',
        features: splitRoute.map((coords) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        })),
      });

      const progressSlice = route.pathCoords.slice(0, Math.max(2, shipIdx + 1));
      const splitProgress = splitAntimeridianLineString(progressSlice);
      setSourceData('caelus-route-progress', {
        type: 'FeatureCollection',
        features: splitProgress.map((coords) => ({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        })),
      });

      // 3. Bathymetry / UKC Shoaling Warning Segments + ISO 15016 Evaluation
      const shoalFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
      const ukcAudit = wave2Layers.bathymetryUkc
        ? evaluateBathymetryUkcCrossSection({
            route,
            vesselDraftMeters: draftMeters,
            speedKnots: calmSpeedKnots,
          })
        : null;
      const bathy = ukcAudit ? ukcAudit.samples : route.bathymetryProfile;
      for (let i = 0; i < bathy.length - 1; i++) {
        const s0: any = bathy[i];
        const s1: any = bathy[i + 1];
        const risk0 = s0.shoalingRisk ?? s0.riskLevel ?? 'safe';
        const risk1 = s1.shoalingRisk ?? s1.riskLevel ?? 'safe';
        if (risk0 !== 'safe' || risk1 !== 'safe') {
          const c0 = s0.coord;
          const c1 = s1.coord;
          if (c0 && c1 && Math.abs(c1[0] - c0[0]) <= 180) {
            shoalFeatures.push({
              type: 'Feature',
              properties: {
                risk: risk0 === 'critical' || risk1 === 'critical' ? 'critical' : 'caution',
              },
              geometry: { type: 'LineString', coordinates: [c0, c1] },
            });
          }
        }
      }
      if (wave2Layers.iso15016WaveLoss) {
        evaluateIso15016WaveWindLoss({
          pathCoords: route.pathCoords,
          calmWaterSpeedKnots: calmSpeedKnots,
          displacementTons: Math.max(
            250,
            loaMeters * (vessel?.beamMeters ?? 18) * draftMeters * 0.58 * 1.025
          ),
          loaMeters,
          waveHeightMeters: Math.max(0.6, windSpeedKnots * 0.085),
          waveFromDirectionDeg: windDirectionDeg,
          windSpeedKnots,
          windFromDirectionDeg: windDirectionDeg,
        });
      }
      setSourceData('caelus-route-shoals', { type: 'FeatureCollection', features: shoalFeatures });

      // 4. Turning Basins
      if (wave2Layers.turningBasin) {
        setSourceData('caelus-turning-basins', {
          type: 'FeatureCollection',
          features: [route.originTurningBasin, route.destinationTurningBasin].map((tb) => ({
            type: 'Feature',
            properties: { port: tb.portUnlocode },
            geometry: { type: 'Polygon', coordinates: [tb.polygonRing] },
          })),
        });
      } else {
        setSourceData('caelus-turning-basins', EMPTY_FC);
      }

      // 5. GNSS Spoofing / Jamming Zones
      if (wave2Layers.spoofingAnomaly) {
        setSourceData('caelus-spoofing', {
          type: 'FeatureCollection',
          features: GLOBAL_GNSS_JAMMING_ZONES.map((z) => ({
            type: 'Feature',
            properties: { id: z.id, severity: z.severity },
            geometry: { type: 'Polygon', coordinates: [z.polygonRing] },
          })),
        });
      } else {
        setSourceData('caelus-spoofing', EMPTY_FC);
      }

      // 6. Anchorage Congestion Zones
      if (wave2Layers.anchorageHeat) {
        const zones = evaluateAnchorageCongestionZones(route.origin, route.destination);
        setSourceData('caelus-anchorage', {
          type: 'FeatureCollection',
          features: zones.map((z: any) => ({
            type: 'Feature',
            properties: { radiusPx: Math.min(18, Math.max(6, Math.round((z.congestionIndex ?? 0.5) * 16))) },
            geometry: { type: 'Point', coordinates: z.coord },
          })),
        });
      } else {
        setSourceData('caelus-anchorage', EMPTY_FC);
      }

      // 7. Green Corridor Ports
      if (wave2Layers.greenCorridor) {
        setSourceData('caelus-green-ports', {
          type: 'FeatureCollection',
          features: GLOBAL_GREEN_CORRIDOR_PORTS.map((gp) => ({
            type: 'Feature',
            properties: { unlocode: gp.unlocode },
            geometry: { type: 'Point', coordinates: gp.coord },
          })),
        });
      } else {
        setSourceData('caelus-green-ports', EMPTY_FC);
      }

      // 8. COLREGs CPA Traffic & Convoy Tactical Formation
      if (wave2Layers.colregsCpa) {
        const { ownShip, targets } = synthesizeCorridorAisTraffic(route, voyageProgress);
        const assessed = evaluateColregsTrafficBatch(ownShip, targets);
        setSourceData('caelus-colregs', {
          type: 'FeatureCollection',
          features: assessed.map((a: any) => ({
            type: 'Feature',
            properties: { risk: a.riskLevel === 'critical' || a.riskLevel === 'high' ? 'high' : 'low' },
            geometry: { type: 'Point', coordinates: a.target?.coord ?? a.coord ?? activeShipCoord },
          })),
        });
      } else {
        setSourceData('caelus-colregs', EMPTY_FC);
      }

      if (wave2Layers.convoyTactical) {
        const snap = computeSynchronizedConvoyFormation({
          route,
          voyageProgress,
          leadVessel: vessel,
        });
        setSourceData('caelus-convoy', {
          type: 'FeatureCollection',
          features: snap.members.map((m) => ({
            type: 'Feature',
            properties: { id: m.imo },
            geometry: { type: 'Point', coordinates: m.position },
          })),
        });
      } else {
        setSourceData('caelus-convoy', EMPTY_FC);
      }

      // 9. Ports, Route Bend Handles, Active Vessel Cursor & Density Heatmap Visibility
      setSourceData('caelus-ports', {
        type: 'FeatureCollection',
        features: VERIFIED_MARITIME_PORTS.map((p) => ({
          type: 'Feature',
          properties: {
            unlocode: p.unlocode,
            maxLoaMeters: p.maxLoaMeters,
            role:
              p.unlocode === route.origin.unlocode
                ? 'origin'
                : p.unlocode === route.destination.unlocode
                  ? 'destination'
                  : 'network',
          },
          geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        })),
      });

      try {
        map.setLayoutProperty(
          'global-port-density-heat',
          'visibility',
          showPortDensity ? 'visible' : 'none'
        );
      } catch {
        // safe
      }

      const midCoord = route.pathCoords[Math.floor(route.pathCoords.length * 0.5)] || [0, 0];
      const handles =
        route.viaPoints.length > 0
          ? route.viaPoints.map((coord, idx) => ({ coord, idx, isVirtual: false }))
          : [{ coord: midCoord, idx: 0, isVirtual: true }];
      setSourceData('caelus-bend-handles', {
        type: 'FeatureCollection',
        features: handles.map((h) => ({
          type: 'Feature',
          properties: { idx: h.idx, isVirtual: h.isVirtual },
          geometry: { type: 'Point', coordinates: h.coord },
        })),
      });

      setSourceData('caelus-vessel-cursor', {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: activeShipCoord },
          },
        ],
      });
    };

    if (styleReadyRef.current || map.isStyleLoaded()) {
      pushStaticSources();
    } else {
      map.once('style.load', pushStaticSources);
    }

    // Smooth native MapLibre line animation for Wind/Wave Particles (zero Deck.gl / luma.gl uniform corruption)
    if (!showWindParticles) {
      if (styleReadyRef.current || map.isStyleLoaded()) {
        (map.getSource('caelus-wind') as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
      }
      return;
    }

    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of route.pathCoords) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
    const routeBbox: [number, number, number, number] = Number.isFinite(minLon)
      ? [minLon, minLat, maxLon, maxLat]
      : [-20, 10, 100, 55];

    const startMs = performance.now();
    let lastUpdateMs = 0;

    const tickWind = (nowMs: number) => {
      if (mapRef.current !== map) return;
      if ((styleReadyRef.current || map.isStyleLoaded()) && (lastUpdateMs === 0 || nowMs - lastUpdateMs >= 80)) {
        lastUpdateMs = nowMs;
        const phaseSec = (nowMs - startMs) / 1000;
        const windFc = buildWindWaveGeoJson({
          bbox: routeBbox,
          windSpeedKnots,
          windFromDirectionDeg: windDirectionDeg,
          phaseSec,
          nightMode: bridgeLighting === 'night',
        });
        (map.getSource('caelus-wind') as maplibregl.GeoJSONSource | undefined)?.setData(windFc);
      }
      animTimerRef.current = window.requestAnimationFrame(tickWind);
    };

    animTimerRef.current = window.requestAnimationFrame(tickWind);
    return () => {
      window.cancelAnimationFrame(animTimerRef.current);
    };
  }, [
    route,
    vessel,
    showPortDensity,
    showWindParticles,
    bridgeLighting,
    voyageProgress,
    windSpeedKnots,
    windDirectionDeg,
    wave2Layers,
  ]);

  return (
    <div
      ref={containerRef}
      data-testid="passage-map-canvas"
      data-projection={globeMode ? 'globe' : 'mercator'}
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
        background: ECDIS_BRIDGE_PALETTES[bridgeLighting].seaBg,
      }}
    />
  );
};
