import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  LIGHTING_CHANGE_EVENT,
  LIGHTING_THEMES,
  readResolvedLightingThemeFromDom,
  type ResolvedLightingTheme,
} from '../../theme/caelusPalette';
import {
  buildNavigationGraticuleGeoJson,
  detectLocalPmtilesArchive,
  registerCaelusPmtilesProtocol,
} from '../../map/pmtilesProtocol';
import { GLOBAL_HERO_GLOBE_PINS, WORLD_HERO_COPY } from '../../data/worldPortGallery';
import { useI18n } from '../../i18n';
import { useSeaDraws } from '../caelus/oneScene';

export interface GlobalHeroFleetMarker {
  readonly id: string;
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  readonly tone: 'ok' | 'warn' | 'alert';
}

interface GlobalHeroGlobeProps {
  focusCoord: { lon: number; lat: number } | null;
  routeLine?: { from: [number, number]; to: [number, number] } | null;
  fleetMarkers?: readonly GlobalHeroFleetMarker[];
}

function buildFleetMarkersGeoJson(
  markers?: readonly GlobalHeroFleetMarker[]
): GeoJSON.FeatureCollection {
  if (!markers || markers.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: markers
      .filter((m) => Number.isFinite(m.lon) && Number.isFinite(m.lat))
      .slice(0, 60)
      .map((m) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
        properties: { id: m.id, name: m.name, tone: m.tone },
      })),
  };
}

function buildPinsGeoJson(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: GLOBAL_HERO_GLOBE_PINS.map((pin) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [pin.lon, pin.lat] },
      properties: { code: pin.code, name: pin.name },
    })),
  };
}

function buildArcGeoJson(routeLine?: { from: [number, number]; to: [number, number] } | null): GeoJSON.FeatureCollection {
  if (!routeLine) return { type: 'FeatureCollection', features: [] };
  const steps = 24;
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lon = routeLine.from[0] + (routeLine.to[0] - routeLine.from[0]) * t;
    const lat = routeLine.from[1] + (routeLine.to[1] - routeLine.from[1]) * t;
    coords.push([lon, lat]);
  }
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }],
  };
}

function canCreateWebGLContext(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Live MapLibre GL v5 3D Globe backdrop for the Home Hero (Task 11 PR 1).
 *
 * - Strictly zero external network requests (same-origin `/api/tiles/basemap.pmtiles` or `/api/geo/land`).
 * - Single WebGL canvas lifecycle: cleanly disposed via `map.remove()` on unmount, and drawn only
 *   while the speaking sea at the top of the page is not.
 * - Gracefully degrades to a static vector sapphire graticule when WebGL is unavailable.
 */
export const GlobalHeroGlobe: React.FC<GlobalHeroGlobeProps> = ({
  focusCoord,
  routeLine,
  fleetMarkers,
}) => {
  const { locale } = useI18n();
  const copy = WORLD_HERO_COPY[locale] ?? WORLD_HERO_COPY.en;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [fallbackMode, setFallbackMode] = useState<boolean>(() => !canCreateWebGLContext());
  const seaDraws = useSeaDraws();
  const [lighting, setLighting] = useState<ResolvedLightingTheme>(readResolvedLightingThemeFromDom);

  useEffect(() => {
    const onLight = () => setLighting(readResolvedLightingThemeFromDom());
    window.addEventListener(LIGHTING_CHANGE_EVENT, onLight);
    return () => window.removeEventListener(LIGHTING_CHANGE_EVENT, onLight);
  }, []);

  useEffect(() => {
    if (fallbackMode || seaDraws || !containerRef.current) return;
    let disposed = false;
    let map: maplibregl.Map | null = null;

    const boot = async () => {
      try {
        registerCaelusPmtilesProtocol(maplibregl);
        const pmtiles = await detectLocalPmtilesArchive();
        if (disposed || !containerRef.current) return;

        let landGeoJson: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
        if (!pmtiles.available) {
          try {
            const landRes = await fetch('/api/geo/land', { cache: 'force-cache' });
            if (landRes.ok) {
              const parsed = (await landRes.json()) as GeoJSON.FeatureCollection;
              if (parsed && parsed.type === 'FeatureCollection') landGeoJson = parsed;
            }
          } catch {
            // keep empty land fallback
          }
        }
        if (disposed || !containerRef.current) return;

        const theme = LIGHTING_THEMES[readResolvedLightingThemeFromDom()];
        const sources: Record<string, maplibregl.SourceSpecification> = {
          graticule: { type: 'geojson', data: buildNavigationGraticuleGeoJson() },
          pins: { type: 'geojson', data: buildPinsGeoJson() },
          'hero-arc': { type: 'geojson', data: buildArcGeoJson(routeLine) },
          'fleet-vessels': { type: 'geojson', data: buildFleetMarkersGeoJson(fleetMarkers) },
        };
        const layers: maplibregl.LayerSpecification[] = [
          { id: 'bg', type: 'background', paint: { 'background-color': theme.mapSea } },
          {
            id: 'graticule-lines',
            type: 'line',
            source: 'graticule',
            paint: { 'line-color': theme.mapCoast, 'line-opacity': 0.2, 'line-width': 0.7 },
          },
        ];

        if (pmtiles.available && pmtiles.pmtilesUrl) {
          sources.basemap = { type: 'vector', url: pmtiles.pmtilesUrl };
          layers.push(
            {
              id: 'land-fill',
              type: 'fill',
              source: 'basemap',
              'source-layer': 'land',
              paint: { 'fill-color': theme.mapLand },
            },
            {
              id: 'land-outline',
              type: 'line',
              source: 'basemap',
              'source-layer': 'coastline',
              paint: { 'line-color': theme.mapCoast, 'line-opacity': 0.78, 'line-width': 0.9 },
            }
          );
        } else {
          sources.land = { type: 'geojson', data: landGeoJson };
          layers.push(
            { id: 'land-fill', type: 'fill', source: 'land', paint: { 'fill-color': theme.mapLand } },
            {
              id: 'land-outline',
              type: 'line',
              source: 'land',
              paint: { 'line-color': theme.mapCoast, 'line-opacity': 0.72, 'line-width': 0.9 },
            }
          );
        }

        layers.push(
          {
            id: 'hero-arc-line',
            type: 'line',
            source: 'hero-arc',
            paint: { 'line-color': '#2DD4BF', 'line-width': 2.2, 'line-opacity': 0.92 },
          },
          {
            id: 'port-pins-halo',
            type: 'circle',
            source: 'pins',
            paint: { 'circle-radius': 7, 'circle-color': '#C4A66F', 'circle-opacity': 0.24 },
          },
          {
            id: 'port-pins-core',
            type: 'circle',
            source: 'pins',
            paint: {
              'circle-radius': 3.5,
              'circle-color': '#F5E7C6',
              'circle-stroke-color': '#C4A66F',
              'circle-stroke-width': 1.2,
            },
          },
          {
            id: 'fleet-vessels-halo',
            type: 'circle',
            source: 'fleet-vessels',
            paint: {
              'circle-radius': 9,
              'circle-color': [
                'match',
                ['get', 'tone'],
                'alert',
                '#EF4444',
                'warn',
                '#F59E0B',
                '#2DD4BF',
              ],
              'circle-opacity': 0.28,
            },
          },
          {
            id: 'fleet-vessels-core',
            type: 'circle',
            source: 'fleet-vessels',
            paint: {
              'circle-radius': 4.5,
              'circle-color': [
                'match',
                ['get', 'tone'],
                'alert',
                '#EF4444',
                'warn',
                '#F59E0B',
                '#2DD4BF',
              ],
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': 1.2,
            },
          }
        );

        map = new maplibregl.Map({
          container: containerRef.current,
          style: {
            version: 8,
            projection: { type: 'globe' },
            sources,
            layers,
          },
          center: focusCoord ? [focusCoord.lon, focusCoord.lat] : [18, 26],
          zoom: 1.55,
          pitch: 14,
          interactive: true,
          attributionControl: false,
          dragRotate: true,
          scrollZoom: false,
        });
        map.on('error', () => {
          // Swallow optional tile-layer mismatches cleanly to keep zero console errors
        });
        mapRef.current = map;
      } catch {
        if (!disposed) setFallbackMode(true);
      }
    };

    void boot();
    return () => {
      disposed = true;
      if (map) {
        map.remove();
        map = null;
      }
      mapRef.current = null;
    };
  }, [fallbackMode, seaDraws]);

  // Synchronize MapLibre globe paint palette on Day / Dusk / Night changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const theme = LIGHTING_THEMES[lighting];
    try {
      map.setPaintProperty('bg', 'background-color', theme.mapSea);
      if (map.getLayer('land-fill')) map.setPaintProperty('land-fill', 'fill-color', theme.mapLand);
      if (map.getLayer('land-outline')) map.setPaintProperty('land-outline', 'line-color', theme.mapCoast);
      if (map.getLayer('graticule-lines')) map.setPaintProperty('graticule-lines', 'line-color', theme.mapCoast);
    } catch {
      // ignore if style is transitioning
    }
  }, [lighting]);

  // Fly globe smoothly to focused port (instant under prefers-reduced-motion)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusCoord) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      map.easeTo({
        center: [focusCoord.lon, focusCoord.lat],
        zoom: 2.35,
        duration: reduced ? 0 : 900,
      });
    } catch {
      // ignore
    }
  }, [focusCoord]);

  // Update live route arc when origin + destination are selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const src = map.getSource('hero-arc') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildArcGeoJson(routeLine));
    } catch {
      // ignore
    }
  }, [routeLine]);

  // Update live 3D fleet vessel markers without recreating the WebGL context
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const src = map.getSource('fleet-vessels') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(buildFleetMarkersGeoJson(fleetMarkers));
    } catch {
      // ignore
    }
  }, [fleetMarkers]);

  if (fallbackMode) {
    return (
      <div
        data-testid="global-hero-globe"
        data-globe-mode="svg-fallback"
        role="img"
        aria-label={copy.globeAria}
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(circle at 68% 46%, #0E2B4B 0%, #071729 52%, #040B14 100%)',
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
      >
        <svg
          viewBox="0 0 800 420"
          preserveAspectRatio="xMidYMid slice"
          style={{ width: '100%', height: '100%', opacity: 0.48 }}
        >
          <circle cx="560" cy="210" r="175" fill="none" stroke="#C4A66F" strokeOpacity="0.34" strokeWidth="1" />
          <ellipse cx="560" cy="210" rx="175" ry="62" fill="none" stroke="#5B87B5" strokeOpacity="0.35" strokeWidth="0.8" />
          <ellipse cx="560" cy="210" rx="175" ry="122" fill="none" stroke="#5B87B5" strokeOpacity="0.28" strokeWidth="0.8" />
          <ellipse cx="560" cy="210" rx="75" ry="175" fill="none" stroke="#5B87B5" strokeOpacity="0.32" strokeWidth="0.8" />
          <ellipse cx="560" cy="210" rx="135" ry="175" fill="none" stroke="#5B87B5" strokeOpacity="0.25" strokeWidth="0.8" />
          <path d="M 440 165 Q 535 125 650 225" fill="none" stroke="#2DD4BF" strokeWidth="1.5" strokeOpacity="0.7" />
          <circle cx="535" cy="145" r="3.5" fill="#F5E7C6" />
          <circle cx="650" cy="225" r="3.5" fill="#F5E7C6" />
          <circle cx="440" cy="165" r="3.5" fill="#F5E7C6" />
          <circle cx="578" cy="182" r="3.5" fill="#F5E7C6" />
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="global-hero-globe"
      role="group"
      data-globe-mode="maplibre-v5"
      aria-label={copy.globeAria}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
      }}
    />
  );
};
