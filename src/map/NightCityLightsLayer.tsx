import React, { useEffect, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { BridgeLightingMode } from '../theme/ecdisPalettes';
import {
  NIGHT_LIGHTS_COPY,
  NIGHT_LIGHTS_DEFAULT_OPACITY,
  NIGHT_LIGHTS_LAYER_ID,
  NIGHT_LIGHTS_MAX_ZOOM,
  NIGHT_LIGHTS_SOURCE_ID,
  NIGHT_LIGHTS_TILE_TEMPLATE,
  isNightCityLightsEligible,
  shouldRenderNightCityLightsLayer,
} from '../domain/map/nightCityLights';
import { NightLightsAttributionBadge } from '../components/map/NightLightsAttributionBadge';

export interface NightCityLightsLayerProps {
  readonly map: maplibregl.Map | null;
  readonly styleVersion: number;
  readonly bridgeLighting: BridgeLightingMode;
  readonly blueprintCadMode: boolean;
  readonly enabled: boolean;
}

/**
 * Prompt 27 (Part A.4): MapLibre v5 raster layer mounting NASA GIBS VIIRS Black Marble night city lights.
 * Strictly active ONLY on night lighting mode (`bridgeLighting === 'night' && !blueprintCadMode`).
 */
export const NightCityLightsLayer: React.FC<NightCityLightsLayerProps> = ({
  map,
  styleVersion,
  bridgeLighting,
  blueprintCadMode,
  enabled,
}) => {
  const [userEnabled, setUserEnabled] = useState<boolean>(true);
  const eligible = isNightCityLightsEligible(enabled, bridgeLighting, blueprintCadMode);
  const shouldShow = shouldRenderNightCityLightsLayer({
    flagEnabled: enabled,
    bridgeLighting,
    blueprintCadMode,
    userEnabled,
  });

  useEffect(() => {
    if (!map) return;
    try {
      if (!shouldShow) {
        if (map.getLayer(NIGHT_LIGHTS_LAYER_ID)) {
          map.setLayoutProperty(NIGHT_LIGHTS_LAYER_ID, 'visibility', 'none');
        }
        return;
      }

      if (!map.getSource(NIGHT_LIGHTS_SOURCE_ID)) {
        map.addSource(NIGHT_LIGHTS_SOURCE_ID, {
          type: 'raster',
          tiles: [NIGHT_LIGHTS_TILE_TEMPLATE],
          tileSize: 256,
          maxzoom: NIGHT_LIGHTS_MAX_ZOOM,
          attribution: NIGHT_LIGHTS_COPY.en.attributionFull,
        });
      }

      if (!map.getLayer(NIGHT_LIGHTS_LAYER_ID)) {
        const beforeId = map.getLayer('coastline-crisp')
          ? 'coastline-crisp'
          : map.getLayer('pmtiles-coastline-crisp')
            ? 'pmtiles-coastline-crisp'
            : undefined;
        map.addLayer(
          {
            id: NIGHT_LIGHTS_LAYER_ID,
            type: 'raster',
            source: NIGHT_LIGHTS_SOURCE_ID,
            paint: {
              'raster-opacity': NIGHT_LIGHTS_DEFAULT_OPACITY,
              'raster-fade-duration': 200,
            },
          },
          beforeId
        );
      } else {
        map.setLayoutProperty(NIGHT_LIGHTS_LAYER_ID, 'visibility', 'visible');
      }
    } catch {
      // style transitioning
    }
  }, [map, styleVersion, shouldShow]);

  useEffect(() => {
    return () => {
      if (!map) return;
      try {
        if (map.getLayer(NIGHT_LIGHTS_LAYER_ID)) map.removeLayer(NIGHT_LIGHTS_LAYER_ID);
        if (map.getSource(NIGHT_LIGHTS_SOURCE_ID)) map.removeSource(NIGHT_LIGHTS_SOURCE_ID);
      } catch {
        // map already destroyed
      }
    };
  }, [map]);

  if (!eligible) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: '14px',
        bottom: '14px',
        zIndex: 24,
        pointerEvents: 'auto',
      }}
    >
      <NightLightsAttributionBadge
        eligible={eligible}
        active={shouldShow}
        onToggle={() => setUserEnabled((v) => !v)}
      />
    </div>
  );
};
