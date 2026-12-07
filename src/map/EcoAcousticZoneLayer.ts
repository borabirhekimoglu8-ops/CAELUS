import { PolygonLayer } from './mapLayerDescriptor';
import { pointInPolygon } from '../routing/maritimeSeaRouter';

export interface MarineEcoSensitiveZone {
  id: string;
  nameTr: string;
  designation: 'IMO_PSSA' | 'CETACEAN_SLOWDOWN_CORRIDOR';
  mandatoryMaxSpeedKnots: number;
  targetSpeciesTr: string;
  polygonRing: [number, number][];
}

export const GLOBAL_PSSA_AND_MAMMAL_ZONES: readonly MarineEcoSensitiveZone[] = [
  {
    id: 'pssa-bonifacio',
    nameTr: 'Bonifacio Boğazı IMO Hassas Deniz Alanı (PSSA)',
    designation: 'IMO_PSSA',
    mandatoryMaxSpeedKnots: 10.0,
    targetSpeciesTr: 'Akdeniz Uzun Balinası & Kıyı Ekosistemi',
    polygonRing: [
      [8.85, 41.15],
      [9.55, 41.15],
      [9.55, 41.48],
      [8.85, 41.48],
      [8.85, 41.15],
    ],
  },
  {
    id: 'cetacean-pelagos',
    nameTr: 'Pelagos Deniz Memelileri Koruma Alanı (Kuzeybatı Akdeniz)',
    designation: 'CETACEAN_SLOWDOWN_CORRIDOR',
    mandatoryMaxSpeedKnots: 12.0,
    targetSpeciesTr: 'Uzun Balina & İspermeçet Balinası',
    polygonRing: [
      [6.1, 42.3],
      [10.2, 42.3],
      [10.2, 44.2],
      [6.1, 44.2],
      [6.1, 42.3],
    ],
  },
  {
    id: 'cetacean-hellenic-trench',
    nameTr: 'Helen Çukuru İspermeçet Balinası Yavaşlama Koridoru',
    designation: 'CETACEAN_SLOWDOWN_CORRIDOR',
    mandatoryMaxSpeedKnots: 10.0,
    targetSpeciesTr: 'Doğu Akdeniz İspermeçet Balinası',
    polygonRing: [
      [20.8, 35.2],
      [25.2, 34.6],
      [25.6, 36.1],
      [21.2, 36.8],
      [20.8, 35.2],
    ],
  },
  {
    id: 'pssa-wadden-sea',
    nameTr: 'Wadden Denizi IMO Hassas Deniz Alanı (Kuzey Denizi)',
    designation: 'IMO_PSSA',
    mandatoryMaxSpeedKnots: 12.0,
    targetSpeciesTr: 'Liman Foku & Gelgit Sığlıkları',
    polygonRing: [
      [4.6, 52.9],
      [8.9, 53.3],
      [8.9, 55.1],
      [4.6, 54.4],
      [4.6, 52.9],
    ],
  },
  {
    id: 'cetacean-santa-barbara',
    nameTr: 'Santa Barbara Kanalı Mavi Balina Hız Sınırı Kuşağı',
    designation: 'CETACEAN_SLOWDOWN_CORRIDOR',
    mandatoryMaxSpeedKnots: 10.0,
    targetSpeciesTr: 'Kuzeydoğu Pasifik Mavi ve Kambur Balinası',
    polygonRing: [
      [-120.6, 33.8],
      [-118.8, 33.6],
      [-118.8, 34.45],
      [-120.6, 34.5],
      [-120.6, 33.8],
    ],
  },
];

export interface UnderwaterAcousticEvaluation {
  sourceLevelDbRe1uPaAt1m: number;
  disturbanceRadius120DbMeters: number;
  cavitationInceptionExceeded: boolean;
  intersectedZones: MarineEcoSensitiveZone[];
  speedReductionRequired: boolean;
  recommendedEcoSpeedKnots: number;
  acousticFootprintPolygon: [number, number][];
  advisoryTr: string;
}

function buildFootprintCircle(center: [number, number], radiusMeters: number): [number, number][] {
  const cosLat = Math.max(0.15, Math.cos((center[1] * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const dLon = (Math.cos(a) * radiusMeters) / (111320 * cosLat);
    const dLat = (Math.sin(a) * radiusMeters) / 110540;
    ring.push([Number((center[0] + dLon).toFixed(5)), Number((center[1] + dLat).toFixed(5))]);
  }
  return ring;
}

/**
 * Modül 14 — Su Altı Akustik Gürültü (IMO MEPC.1/Circ.833 / Ross Kavitasyon Yasası) ve
 * IMO PSSA / Deniz Memelisi Koruma Alanı Denetçisi.
 */
export function evaluateEcoAcousticImpact(params: {
  shipCoord: [number, number];
  routeCoords?: readonly [number, number][];
  shipSpeedKnots: number;
  loaMeters: number;
  cavitationInceptionSpeedKnots?: number;
  zones?: readonly MarineEcoSensitiveZone[];
}): UnderwaterAcousticEvaluation {
  const v = Math.max(2, params.shipSpeedKnots);
  const loa = Math.max(24, params.loaMeters);
  const vCav = Math.max(8, params.cavitationInceptionSpeedKnots ?? 11.5);
  const zones = params.zones ?? GLOBAL_PSSA_AND_MAMMAL_ZONES;

  // Ross su altı pervane kavitasyon gürültü kaynak seviyesi (dB re 1 µPa @ 1m)
  const lengthTerm = 20 * Math.log10(loa / 100);
  const cavitationExceeded = v > vCav;
  const speedTerm = cavitationExceeded
    ? 60 * Math.log10(v / vCav)
    : 25 * Math.log10(v / vCav);
  const sourceLevelDb = Number((168.5 + lengthTerm + speedTerm).toFixed(1));

  // Küresel-silindirik yayılım kaybı TL = 18 * log10(R) ile 120 dB davranışsal etki yarıçapı
  const deltaDb = Math.max(0, sourceLevelDb - 120);
  const disturbanceRadiusMeters = Number(
    Math.min(18000, Math.max(120, Math.pow(10, deltaDb / 18))).toFixed(0)
  );

  const checkPts = params.routeCoords?.length ? params.routeCoords : [params.shipCoord];
  const intersectedZones = zones.filter((z) =>
    checkPts.some((pt) => pointInPolygon(pt, z.polygonRing))
  );

  const strictestSpeedLimit = intersectedZones.reduce(
    (minSpd, z) => Math.min(minSpd, z.mandatoryMaxSpeedKnots),
    Infinity
  );

  const speedReductionRequired =
    intersectedZones.length > 0 && v > strictestSpeedLimit;
  const recommendedEcoSpeedKnots = Number.isFinite(strictestSpeedLimit)
    ? Math.min(v, strictestSpeedLimit)
    : v;

  const advisoryTr = speedReductionRequired
    ? `${intersectedZones[0].nameTr} içindesiniz: Su altı gürültüsü ${sourceLevelDb} dB (etki yarıçapı ${disturbanceRadiusMeters} m) — Hızı <= ${strictestSpeedLimit} kn seviyesine düşürün.`
    : `Su altı akustik kaynak seviyesi ${sourceLevelDb} dB • 120 dB etki yarıçapı ${disturbanceRadiusMeters} m.`;

  return {
    sourceLevelDbRe1uPaAt1m: sourceLevelDb,
    disturbanceRadius120DbMeters: disturbanceRadiusMeters,
    cavitationInceptionExceeded: cavitationExceeded,
    intersectedZones,
    speedReductionRequired,
    recommendedEcoSpeedKnots,
    acousticFootprintPolygon: buildFootprintCircle(params.shipCoord, disturbanceRadiusMeters),
    advisoryTr,
  };
}

/**
 * IMO PSSA / Deniz Memelisi koruma alanlarını ve anlık pervane akustik gürültü ayak izini
 * 2 toplu PolygonLayer ile çizer.
 */
export function buildEcoAcousticZoneLayers(
  evaluation: UnderwaterAcousticEvaluation,
  zones: readonly MarineEcoSensitiveZone[] = GLOBAL_PSSA_AND_MAMMAL_ZONES,
  nightMode = false
): any[] {
  return [
    new PolygonLayer({
      id: 'imo-pssa-and-cetacean-zones',
      data: zones,
      pickable: true,
      stroked: true,
      filled: true,
      getPolygon: (d: MarineEcoSensitiveZone) => d.polygonRing,
      getFillColor: nightMode ? [140, 88, 48, 38] : [36, 152, 136, 44],
      getLineColor: nightMode ? [229, 159, 104, 195] : [82, 214, 192, 210],
      getLineWidth: 1.8,
      lineWidthUnits: 'pixels',
    }),
    new PolygonLayer({
      id: 'propeller-cavitation-noise-footprint',
      data: [evaluation],
      stroked: true,
      filled: true,
      getPolygon: (d: UnderwaterAcousticEvaluation) => d.acousticFootprintPolygon,
      getFillColor: (d: UnderwaterAcousticEvaluation) =>
        d.speedReductionRequired ? [185, 51, 28, 72] : [180, 153, 111, 48],
      getLineColor: (d: UnderwaterAcousticEvaluation) =>
        d.speedReductionRequired ? [255, 102, 76, 235] : [229, 206, 159, 190],
      getLineWidth: 2,
      lineWidthUnits: 'pixels',
    }),
  ];
}
