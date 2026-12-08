import { PathLayer, PolygonLayer, ScatterplotLayer } from './mapLayerDescriptor';
import { haversineNm } from '../routing/maritimeSeaRouter';
import { pickLocaleText } from '../i18n/activeLocale';

export type MarineRadarBand = 'X_BAND_3CM' | 'S_BAND_10CM';

export interface EblVrmCursorState {
  eblBearingDeg: number; // Elektronik Kerteriz Hattı (0..360° Hakiki)
  vrmRangeNm: number;    // Değişken Mesafe Halkası (Deniz Mili)
}

export interface RadarVisibilitySimulationInput {
  ownShipCoord: [number, number];
  ownShipHeadingDeg: number;
  meteorologicalVisibilityNm: number; // Sis / yağış görüş mesafesi (örn. 0.4 NM yoğun sis .. 12 NM açık)
  precipitationMmPerHour?: number;
  radarBand: MarineRadarBand;
  eblVrm: EblVrmCursorState;
  sweepPhaseDeg?: number;
  targetCoords?: readonly [number, number][];
}

export interface RadarVisibilityEvaluation {
  effectiveDetectionRangeNm: number;
  rainClutterAttenuationDb: number;
  restrictedVisibilityRule19Active: boolean;
  eblEndpointCoord: [number, number];
  vrmRingPolygon: [number, number][];
  rangeRingsNm: number[];
  recommendedBand: MarineRadarBand;
  advisoryTr: string;
}

function destinationCoordNm(
  origin: [number, number],
  bearingDeg: number,
  distanceNm: number
): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const cosLat = Math.max(0.15, Math.cos((origin[1] * Math.PI) / 180));
  const dLon = (Math.sin(rad) * distanceNm) / (60 * cosLat);
  const dLat = (Math.cos(rad) * distanceNm) / 60;
  return [Number((origin[0] + dLon).toFixed(6)), Number((origin[1] + dLat).toFixed(6))];
}

function circleRingNm(center: [number, number], radiusNm: number, steps = 64): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(destinationCoordNm(center, (i / steps) * 360, radiusNm));
  }
  return pts;
}

/**
 * Modül 13 — Sis Görüş Mesafesi & X-Band (3 cm) / S-Band (10 cm) Radar Menzil + EBL/VRM Ölçümü:
 * Yağış zayıflamasını, Kural 19 kısıtlı görüş rejimini ve fareyle taşınabilir EBL/VRM
 * kerteriz/mesafe ölçümlerini deterministik olarak hesaplar.
 */
export function evaluateVisibilityAndRadar(
  input: RadarVisibilitySimulationInput
): RadarVisibilityEvaluation {
  const visNm = Math.max(0.05, input.meteorologicalVisibilityNm);
  const rainRate = Math.max(0, input.precipitationMmPerHour ?? 0);

  // ITU-R P.838-3 radar yağış zayıflaması: X-Band (9.4 GHz) yağmurdan S-Band'a (3.0 GHz) göre ~9× fazla etkilenir
  const specificAttenDbPerKm =
    input.radarBand === 'X_BAND_3CM'
      ? 0.012 * Math.pow(rainRate, 1.18)
      : 0.0011 * Math.pow(rainRate, 1.05);

  const nominalMaxRangeNm = input.radarBand === 'X_BAND_3CM' ? 12.0 : 24.0;
  const rainClutterAttenuationDb = Number(
    (specificAttenDbPerKm * nominalMaxRangeNm * 1.852 * 2).toFixed(2)
  );
  const effectiveDetectionRangeNm = Number(
    Math.max(1.5, nominalMaxRangeNm * Math.exp(-rainClutterAttenuationDb / 28)).toFixed(2)
  );

  // COLREGs Kural 19: Görüş mesafesi <= 2.0 NM ise Kısıtlı Görüş seyir ve ses işareti rejimi zorunludur
  const restrictedVisibilityRule19Active = visNm <= 2.0;

  const recommendedBand: MarineRadarBand =
    rainRate >= 8.0 ? 'S_BAND_10CM' : visNm <= 1.5 ? 'X_BAND_3CM' : input.radarBand;

  const cleanEblDeg = ((input.eblVrm.eblBearingDeg % 360) + 360) % 360;
  const cleanVrmNm = Math.max(0.1, Math.min(24, input.eblVrm.vrmRangeNm));
  const eblEndpointCoord = destinationCoordNm(
    input.ownShipCoord,
    cleanEblDeg,
    Math.max(cleanVrmNm * 1.25, 3.0)
  );
  const vrmRingPolygon = circleRingNm(input.ownShipCoord, cleanVrmNm, 64);

  const rangeRingsNm =
    input.radarBand === 'X_BAND_3CM' ? [0.5, 1.0, 2.0, 4.0, 6.0] : [1.0, 3.0, 6.0, 12.0];

  const advisoryTr = restrictedVisibilityRule19Active
    ? pickLocaleText({
        tr: `Kısıtlı Görüş (${visNm} NM — COLREGs Kural 19 Aktif): Emniyetli hıza düşün, sis düdüğünü devreye alın. EBL ${cleanEblDeg.toFixed(1)}°T • VRM ${cleanVrmNm.toFixed(2)} NM.`,
        en: `Restricted Visibility (${visNm} NM — COLREGs Rule 19 Active): Proceed at safe speed and sound fog signals. EBL ${cleanEblDeg.toFixed(1)}°T • VRM ${cleanVrmNm.toFixed(2)} NM.`,
      })
    : pickLocaleText({
        tr: `Açık Görüş (${visNm} NM): EBL ${cleanEblDeg.toFixed(1)}°T • VRM ${cleanVrmNm.toFixed(2)} NM • Etkin menzil ${effectiveDetectionRangeNm} NM.`,
        en: `Clear Visibility (${visNm} NM): EBL ${cleanEblDeg.toFixed(1)}°T • VRM ${cleanVrmNm.toFixed(2)} NM • Effective range ${effectiveDetectionRangeNm} NM.`,
      });

  return {
    effectiveDetectionRangeNm,
    rainClutterAttenuationDb,
    restrictedVisibilityRule19Active,
    eblEndpointCoord,
    vrmRingPolygon,
    rangeRingsNm,
    recommendedBand,
    advisoryTr,
  };
}

/**
 * Fare sürükleme koordinatından yeni EBL (hakiki derece) ve VRM (deniz mili) değerini çözer.
 */
export function computeEblVrmFromMapCoordinate(
  ownShipCoord: [number, number],
  cursorCoord: [number, number]
): EblVrmCursorState {
  const vrmRangeNm = Number(Math.max(0.1, haversineNm(ownShipCoord, cursorCoord)).toFixed(2));
  const cosLat = Math.max(0.15, Math.cos((ownShipCoord[1] * Math.PI) / 180));
  const dx = (cursorCoord[0] - ownShipCoord[0]) * cosLat;
  const dy = cursorCoord[1] - ownShipCoord[1];
  const eblBearingDeg = Number(((((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360).toFixed(1));
  return { eblBearingDeg, vrmRangeNm };
}

/**
 * Sis görüş perdesini, X/S-Band menzil halkalarını, radar ekolarını ve etkileşimli EBL/VRM çizgilerini
 * 3 toplu deck.gl katmanıyla çizer.
 */
export function buildVisibilityRadarLayers(
  input: RadarVisibilitySimulationInput,
  evalResult: RadarVisibilityEvaluation,
  onDragEblVrm?: (next: EblVrmCursorState) => void,
  nightMode = false
): any[] {
  const fogPolygon = circleRingNm(input.ownShipCoord, input.meteorologicalVisibilityNm, 56);
  const ringPaths = evalResult.rangeRingsNm.map((rNm) => ({
    path: circleRingNm(input.ownShipCoord, rNm, 48),
    isVrm: false,
  }));
  ringPaths.push({ path: evalResult.vrmRingPolygon, isVrm: true });

  const eblLine = {
    path: [input.ownShipCoord, evalResult.eblEndpointCoord],
    isVrm: true,
  };

  const echoes = (input.targetCoords ?? []).filter(
    (pt) => haversineNm(input.ownShipCoord, pt) <= evalResult.effectiveDetectionRangeNm
  );

  return [
    new PolygonLayer({
      id: 'visibility-fog-horizon-veil',
      data: [{ ring: fogPolygon }],
      getPolygon: (d: any) => d.ring,
      getFillColor: evalResult.restrictedVisibilityRule19Active
        ? [180, 195, 210, 42]
        : [12, 83, 155, 18],
      getLineColor: evalResult.restrictedVisibilityRule19Active
        ? [229, 206, 159, 190]
        : [12, 83, 155, 110],
      getLineWidth: 1.5,
      lineWidthUnits: 'pixels',
      stroked: true,
      filled: true,
    }),
    new PathLayer({
      id: 'radar-range-rings-and-ebl-vrm',
      data: [...ringPaths, eblLine],
      pickable: Boolean(onDragEblVrm),
      onDrag: (info: any) => {
        if (info?.coordinate && onDragEblVrm) {
          onDragEblVrm(
            computeEblVrmFromMapCoordinate(input.ownShipCoord, [
              info.coordinate[0],
              info.coordinate[1],
            ])
          );
        }
      },
      getPath: (d: any) => d.path,
      getColor: (d: any) =>
        d.isVrm
          ? [229, 206, 159, 245]
          : nightMode
            ? [200, 95, 52, 145]
            : [64, 196, 156, 145],
      getWidth: (d: any) => (d.isVrm ? 2.6 : 1.3),
      widthUnits: 'pixels',
    }),
    new ScatterplotLayer({
      id: 'radar-echo-blips',
      data: echoes,
      getPosition: (d: [number, number]) => d,
      getFillColor: nightMode ? [229, 159, 104, 245] : [94, 234, 182, 245],
      getRadius: 5.5,
      radiusUnits: 'pixels',
    }),
  ];
}
