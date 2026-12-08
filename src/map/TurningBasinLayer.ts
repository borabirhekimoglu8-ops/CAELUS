import { PathLayer, PolygonLayer } from './mapLayerDescriptor';
import type { GlobalPort, TurningBasinSpec } from '../contracts';
import { computePortTurningBasinAndDrift } from '../routing/sweptPathTurningBasin';
import { pickLocaleText } from '../i18n/activeLocale';

export interface TurningBasinManeuverAudit {
  basin: TurningBasinSpec;
  loaMeters: number;
  lateralWindForceKn: number;
  tugAssistanceRequired: boolean;
  advisoryTr: string;
}

/**
 * PIANC Liman Manevra Havzası (2.5× LOA çap) ve yan rüzgâr düşme (leeway) denetimi.
 */
export function evaluateHarborTurningBasin(params: {
  port: GlobalPort;
  vesselLoaMeters: number;
  beamMeters?: number;
  freeboardMeters?: number;
  windSpeedKnots: number;
  windFromDirectionDeg: number;
}): TurningBasinManeuverAudit {
  const loa = Math.max(24, params.vesselLoaMeters);
  const freeboard = Math.max(3.5, params.freeboardMeters ?? loa * 0.085);
  const basin = computePortTurningBasinAndDrift({
    port: params.port,
    vesselLoaMeters: loa,
    windSpeedKnots: params.windSpeedKnots,
    windFromDirectionDeg: params.windFromDirectionDeg,
  });

  // Yanal rüzgâr alanı A_L ≈ LOA × Freeboard; F_wind = 0.5 * rho_air * Cd * A_L * V^2
  const windMs = params.windSpeedKnots * 0.514444;
  const lateralAreaM2 = loa * freeboard;
  const lateralWindForceKn = Number(
    ((0.5 * 1.225 * 1.08 * lateralAreaM2 * windMs * windMs) / 1000).toFixed(1)
  );

  const tugAssistanceRequired =
    params.windSpeedKnots >= 22 || (loa >= 170 && params.windSpeedKnots >= 15);

  const advisoryTr = tugAssistanceRequired
    ? pickLocaleText({
        tr: `${params.port.name}: 2.5× LOA dönüş çapı ${basin.diameterMeters} m, yanal rüzgâr yükü ${lateralWindForceKn} kN — Römorkör desteği önerilir.`,
        en: `${params.port.name}: 2.5× LOA turning diameter ${basin.diameterMeters} m, lateral wind load ${lateralWindForceKn} kN — Tug assistance advised.`,
      })
    : pickLocaleText({
        tr: `${params.port.name}: Dönüş dairesi ${basin.diameterMeters} m ve sürüklenme (${basin.windDriftVector.driftSpeedKnots} kn) emniyet sınırları içinde.`,
        en: `${params.port.name}: Turning basin ${basin.diameterMeters} m and leeway drift (${basin.windDriftVector.driftSpeedKnots} kn) within safe limits.`,
      });

  return {
    basin,
    loaMeters: loa,
    lateralWindForceKn,
    tugAssistanceRequired,
    advisoryTr,
  };
}

/**
 * Kalkış ve varış limanlarındaki 2.5× LOA manevra süpürme dairelerini ve
 * rüzgâr sürüklenme oklarını 2 toplu deck.gl katmanıyla çizer.
 */
export function buildTurningBasinLayers(
  basins: readonly TurningBasinSpec[],
  nightMode = false
): any[] {
  return [
    new PolygonLayer({
      id: 'pianc-turning-basins-25x-loa',
      data: basins,
      pickable: true,
      getPolygon: (d: TurningBasinSpec) => d.polygonRing,
      getFillColor: nightMode ? [200, 90, 45, 44] : [12, 83, 155, 50],
      getLineColor: nightMode ? [229, 159, 104, 215] : [180, 153, 111, 220],
      getLineWidth: 2,
      lineWidthUnits: 'pixels',
      stroked: true,
      filled: true,
    }),
    new PathLayer({
      id: 'pianc-wind-drift-vectors',
      data: basins,
      getPath: (d: TurningBasinSpec) => [
        d.windDriftVector.fromCoord,
        d.windDriftVector.toCoord,
      ],
      getColor: [185, 51, 28, 235],
      getWidth: 2.8,
      widthUnits: 'pixels',
    }),
  ];
}
