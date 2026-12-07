import { LineLayer } from './mapLayerDescriptor';

export interface WindParticleStreak {
  sourcePosition: [number, number];
  targetPosition: [number, number];
  alpha: number;
}

export interface WindParticleParams {
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  windSpeedKnots: number;
  windFromDirectionDeg: number;
  phaseSec: number;
  nightMode: boolean;
}

function clampLon(lon: number): number {
  return Math.max(-179.8, Math.min(179.8, lon));
}

function clampLat(lat: number): number {
  return Math.max(-78, Math.min(78, lat));
}

/**
 * Deterministically generates 180 compact wind/wave flow streaks clipped cleanly within
 * valid WGS-84 bounds (never crossing ±180°).
 */
export function generateWindWaveStreaks(params: WindParticleParams): WindParticleStreak[] {
  const [rawMinLon, rawMinLat, rawMaxLon, rawMaxLat] = params.bbox;
  const rawSpanLon = Math.min(140, Math.max(4.0, Math.abs(rawMaxLon - rawMinLon)));
  const rawSpanLat = Math.min(75, Math.max(3.0, Math.abs(rawMaxLat - rawMinLat)));
  const centerLon = clampLon((rawMinLon + rawMaxLon) * 0.5);
  const centerLat = clampLat((rawMinLat + rawMaxLat) * 0.5);

  const halfLon = Math.min(75, rawSpanLon * 0.62);
  const halfLat = Math.min(42, rawSpanLat * 0.62);

  const loLon = clampLon(centerLon - halfLon);
  const hiLon = clampLon(centerLon + halfLon);
  const loLat = clampLat(centerLat - halfLat);
  const hiLat = clampLat(centerLat + halfLat);

  const spanLon = Math.max(2.0, hiLon - loLon);
  const spanLat = Math.max(2.0, hiLat - loLat);

  const flowRad = (((params.windFromDirectionDeg + 180) % 360) * Math.PI) / 180;
  const speedScale = Math.max(0.45, Math.min(1.8, params.windSpeedKnots / 15.0));
  const streakLenLon = Math.min(2.2, spanLon * 0.022 * speedScale);
  const streakLenLat = Math.min(1.6, spanLat * 0.022 * speedScale);

  const dx = Math.sin(flowRad) * streakLenLon;
  const dy = Math.cos(flowRad) * streakLenLat;

  const count = 180;
  const data: WindParticleStreak[] = [];

  for (let i = 0; i < count; i++) {
    const seedX = (i * 0.61803398875) % 1;
    const seedY = ((i * 0.38196601125) + (i % 17) * 0.0588) % 1;
    const drift = (params.phaseSec * 0.11 * speedScale + i * 0.037) % 1;

    const baseLon = clampLon(loLon + ((seedX + Math.sin(flowRad) * drift * 0.2 + 1) % 1) * spanLon);
    const baseLat = clampLat(loLat + ((seedY + Math.cos(flowRad) * drift * 0.2 + 1) % 1) * spanLat);
    const endLon = clampLon(baseLon + dx);
    const endLat = clampLat(baseLat + dy);

    if (Math.abs(endLon - baseLon) > 45) continue;
    const fade = Math.sin(drift * Math.PI);

    data.push({
      sourcePosition: [Number(baseLon.toFixed(4)), Number(baseLat.toFixed(4))],
      targetPosition: [Number(endLon.toFixed(4)), Number(endLat.toFixed(4))],
      alpha: Math.round(55 + fade * 155),
    });
  }

  return data;
}

/**
 * Native MapLibre GL JS v5 GeoJSON `FeatureCollection` for wind & wave particle streaks.
 * Eliminates `luma.gl` uniform block corruption (`gouraudMaterialUniforms`/`lightingUniforms`)
 * and renders seamlessly on BOTH Mercator and Globe projections within a single WebGL2 context.
 */
export function buildWindWaveGeoJson(params: WindParticleParams): GeoJSON.FeatureCollection {
  const streaks = generateWindWaveStreaks(params);
  return {
    type: 'FeatureCollection',
    features: streaks.map((s) => ({
      type: 'Feature',
      properties: {
        opacity: Number((s.alpha / 255).toFixed(3)),
      },
      geometry: {
        type: 'LineString',
        coordinates: [s.sourcePosition, s.targetPosition],
      },
    })),
  };
}

/**
 * Deck.gl LineLayer adapter retained for unit-test compatibility (never mounted inside
 * MapboxOverlay interleaved mode).
 */
export function buildWindWaveParticleLayer(params: WindParticleParams) {
  const data = generateWindWaveStreaks(params);
  return new LineLayer<WindParticleStreak>({
    id: 'gpu-wind-wave-particles',
    data,
    getSourcePosition: (d: WindParticleStreak) => d.sourcePosition,
    getTargetPosition: (d: WindParticleStreak) => d.targetPosition,
    getColor: (d: WindParticleStreak) =>
      params.nightMode ? [217, 119, 66, d.alpha] : [30, 58, 138, d.alpha],
    getWidth: 1.4,
    widthUnits: 'pixels',
    pickable: false,
  });
}
