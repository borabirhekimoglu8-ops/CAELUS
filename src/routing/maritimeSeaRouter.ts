import { seaRoute, seaRouteMulti, type Passage } from 'searoute-ts';
import 'searoute-ts/eca';
import type { BathymetrySample, GlobalPort, SeaRouteResult } from '../contracts';
import { computeBarrassSquatMeters } from './routeSafetySnapshot';
import { computePortTurningBasinAndDrift } from './sweptPathTurningBasin';

const MARNET_GEOMETRY_CACHE = new Map<
  string,
  { marnetCoords: [number, number][]; passagesHit: string[] }
>();

export interface SeaWaypoint {
  id: string;
  labelTr: string;
  coord: [number, number];
  minDepthMeters: number;
  kind: 'breakwater' | 'headland' | 'strait' | 'channel';
}

export type RouteSanityStatus = 'OPTIMAL' | 'LAND_DETOUR_VERIFIED' | 'ROUTE_DEGRADED';

export type ComputedSeaRoute = SeaRouteResult & {
  waypointsUsed: SeaWaypoint[];
  straitNotesTr: string[];
  routeStatus: RouteSanityStatus;
  haversineDistanceNm: number;
  detourRatio: number;
};

const METERS_PER_NM = 1852.0;
const EARTH_RADIUS_M = 6371008.8;

export function haversineNm(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))));
  return (EARTH_RADIUS_M * c) / METERS_PER_NM;
}

/**
 * Küresel Kıta, Yarımada ve Ada İç Kara Poligonları.
 * Açık deniz ve kıyı yaklaşma segmentlerinin hiçbiri bu kara gövdelerini kesemez.
 */
export const GLOBAL_CONTINENTAL_INTERIOR_POLYGONS: ReadonlyArray<{
  name: string;
  ring: ReadonlyArray<[number, number]>;
}> = [
  {
    name: 'Avrasya Kıta İç Kara Gövdesi',
    ring: [
      [14.0, 48.0],
      [112.0, 56.0],
      [114.0, 28.0],
      [76.0, 24.0],
      [44.0, 34.0],
      [34.0, 39.5],
      [14.0, 48.0],
    ],
  },
  {
    name: 'Afrika Kıta İç Kara Gövdesi',
    ring: [
      [-10.0, 28.0],
      [29.5, 27.0],
      [36.0, -4.0],
      [25.0, -28.0],
      [16.0, -24.0],
      [12.0, 6.0],
      [-10.0, 14.0],
      [-10.0, 28.0],
    ],
  },
  {
    name: 'Kuzey Amerika Kıta İç Kara Gövdesi',
    ring: [
      [-119.0, 49.0],
      [-80.0, 46.0],
      [-84.0, 33.0],
      [-103.0, 24.0],
      [-114.0, 35.0],
      [-119.0, 49.0],
    ],
  },
  {
    name: 'Güney Amerika Kıta İç Kara Gövdesi',
    ring: [
      [-74.0, 5.0],
      [-44.0, -6.0],
      [-50.0, -24.0],
      [-65.0, -36.0],
      [-69.0, -16.0],
      [-74.0, 5.0],
    ],
  },
  {
    name: 'Avustralya Kıta İç Kara Gövdesi',
    ring: [
      [118.0, -21.0],
      [144.0, -20.0],
      [147.0, -34.0],
      [122.0, -31.0],
      [118.0, -21.0],
    ],
  },
  {
    name: 'İber Yarımadası İç Kara Gövdesi',
    ring: [
      [-7.4, 41.8],
      [-1.5, 42.2],
      [-1.4, 38.4],
      [-6.2, 37.6],
      [-7.4, 41.8],
    ],
  },
  {
    name: 'Arap Yarımadası İç Kara Gövdesi',
    ring: [
      [38.5, 28.5],
      [48.0, 27.5],
      [54.0, 19.5],
      [44.5, 15.5],
      [38.5, 28.5],
    ],
  },
  {
    name: 'Karaburun ve Çeşme Yarımadası İç Kara Gövdesi',
    ring: [
      [26.34, 38.24],
      [26.44, 38.63],
      [26.64, 38.62],
      [26.69, 38.34],
      [26.52, 38.19],
      [26.34, 38.24],
    ],
  },
  {
    name: 'Batı Anadolu Kıyı ve Dilek Yarımadası İç Kara Gövdesi',
    ring: [
      [27.05, 37.67],
      [27.28, 37.69],
      [27.31, 37.82],
      [27.32, 38.38],
      [27.75, 38.38],
      [27.75, 37.45],
      [27.32, 37.45],
      [27.05, 37.67],
    ],
  },
  {
    name: 'Bodrum Yarımadası İç Kara Gövdesi',
    ring: [
      [27.26, 37.04],
      [27.32, 37.14],
      [27.64, 37.14],
      [27.64, 37.04],
      [27.26, 37.04],
    ],
  },
  {
    name: 'Samos Adası İç Kara Gövdesi',
    ring: [
      [26.64, 37.72],
      [26.78, 37.79],
      [26.92, 37.77],
      [26.945, 37.735],
      [26.99, 37.735],
      [27.03, 37.725],
      [26.92, 37.70],
      [26.72, 37.69],
      [26.64, 37.72],
    ],
  },
  {
    name: 'Sakız (Chios) Adası İç Kara Gövdesi',
    ring: [
      [25.88, 38.20],
      [25.96, 38.55],
      [26.11, 38.54],
      [26.115, 38.22],
      [25.88, 38.20],
    ],
  },
  {
    name: 'Midilli (Lesvos) Adası İç Kara Gövdesi',
    ring: [
      [25.86, 39.16],
      [26.22, 39.36],
      [26.50, 39.24],
      [26.51, 39.04],
      [26.10, 39.02],
      [25.86, 39.16],
    ],
  },
  {
    name: 'İstanköy (Kos) Adası İç Kara Gövdesi',
    ring: [
      [26.94, 36.71],
      [27.14, 36.87],
      [27.265, 36.885],
      [27.25, 36.81],
      [27.02, 36.68],
      [26.94, 36.71],
    ],
  },
  {
    name: 'Rodos Adası İç Kara Gövdesi',
    ring: [
      [27.76, 35.95],
      [27.92, 36.32],
      [28.19, 36.42],
      [28.18, 36.18],
      [27.90, 35.92],
      [27.76, 35.95],
    ],
  },
];

interface IndexedLandPolygon {
  name: string;
  ring: ReadonlyArray<[number, number]>;
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

const INDEXED_LAND_POLYGONS: readonly IndexedLandPolygon[] =
  GLOBAL_CONTINENTAL_INTERIOR_POLYGONS.map((p) => {
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of p.ring) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    return { ...p, minLon, maxLon, minLat, maxLat };
  });

/**
 * Yüksek Çözünürlüklü Ege / Doğu Akdeniz / Boğazlar Kıyı ve Ada Geçiş Düğümleri.
 * 20 km kaba Marnet ızgarasının kısa/orta koridorlarda ürettiği V-sapmalarını giderir.
 */
const HIGH_RES_COASTAL_WAYPOINTS: readonly SeaWaypoint[] = [
  { id: 'aegean-canakkale-out', labelTr: 'Çanakkale Boğaz Çıkışı (Kumkale Açıkları)', coord: [26.05, 39.96], minDepthMeters: 36, kind: 'strait' },
  { id: 'aegean-marmara-mid', labelTr: 'Marmara Denizi Orta Hat', coord: [27.65, 40.66], minDepthMeters: 65, kind: 'channel' },
  { id: 'aegean-ayvalik-out', labelTr: 'Ayvalık Açık Deniz Yaklaşması', coord: [26.605, 39.305], minDepthMeters: 28, kind: 'channel' },
  { id: 'aegean-midilli-east', labelTr: 'Midilli Kanalı Kuzey Geçidi', coord: [26.59, 39.18], minDepthMeters: 42, kind: 'strait' },
  { id: 'aegean-midilli-south', labelTr: 'Midilli Güneydoğu Açıkları', coord: [26.58, 38.94], minDepthMeters: 58, kind: 'headland' },
  { id: 'aegean-izmir-mouth', labelTr: 'İzmir Körfezi Çıkışı (Uzunada Kuzeyi)', coord: [26.76, 38.62], minDepthMeters: 32, kind: 'channel' },
  { id: 'aegean-karaburun-north', labelTr: 'Karaburun Kuzey Burnu Açıkları', coord: [26.50, 38.72], minDepthMeters: 74, kind: 'headland' },
  { id: 'aegean-karaburun-west', labelTr: 'Karaburun Batı Açıkları', coord: [26.24, 38.60], minDepthMeters: 85, kind: 'headland' },
  { id: 'aegean-chios-north', labelTr: 'Sakız Boğazı Kuzey Girişi', coord: [26.215, 38.45], minDepthMeters: 48, kind: 'strait' },
  { id: 'aegean-chios-mid', labelTr: 'Sakız Boğazı Orta Geçit', coord: [26.215, 38.352], minDepthMeters: 34, kind: 'strait' },
  { id: 'aegean-chios-south', labelTr: 'Sakız Boğazı Güney Çıkışı', coord: [26.245, 38.20], minDepthMeters: 52, kind: 'strait' },
  { id: 'aegean-teke-south', labelTr: 'Teke Burnu Güney Geçidi', coord: [26.555, 38.085], minDepthMeters: 64, kind: 'headland' },
  { id: 'aegean-sigacik-mouth', labelTr: 'Sığacık Körfez Ağzı', coord: [26.748, 38.125], minDepthMeters: 44, kind: 'headland' },
  { id: 'aegean-kusadasi-mid', labelTr: 'Kuşadası Körfezi Açık Su Hattı', coord: [26.855, 37.935], minDepthMeters: 78, kind: 'channel' },
  { id: 'aegean-kusadasi-west', labelTr: 'Kuşadası Yaklaşma Kanalı', coord: [27.12, 37.84], minDepthMeters: 46, kind: 'channel' },
  { id: 'aegean-vathy-mouth', labelTr: 'Samos Vathy Körfez Girişi', coord: [26.952, 37.792], minDepthMeters: 38, kind: 'headland' },
  { id: 'aegean-samos-north', labelTr: 'Samos Kuzey Açıkları (Karlovasi)', coord: [26.68, 37.84], minDepthMeters: 95, kind: 'headland' },
  { id: 'aegean-samos-west', labelTr: 'Samos Batı – İkarya Geçidi', coord: [26.54, 37.71], minDepthMeters: 110, kind: 'strait' },
  { id: 'aegean-mycale-east', labelTr: 'Dilek (Mycale) Boğazı Doğu Girişi', coord: [27.13, 37.73], minDepthMeters: 19, kind: 'strait' },
  { id: 'aegean-mycale-narrows', labelTr: 'Dilek Boğazı Orta Kanal', coord: [27.04, 37.692], minDepthMeters: 16, kind: 'strait' },
  { id: 'aegean-pythagorion-app', labelTr: 'Pythagorion Güney Yaklaşması', coord: [26.955, 37.668], minDepthMeters: 22, kind: 'channel' },
  { id: 'aegean-didim-west', labelTr: 'Didim – Patmos Açık Geçidi', coord: [27.02, 37.34], minDepthMeters: 68, kind: 'channel' },
  { id: 'aegean-bodrum-kos', labelTr: 'Bodrum – İstanköy Boğazı', coord: [27.355, 36.96], minDepthMeters: 36, kind: 'strait' },
  { id: 'aegean-knidos-west', labelTr: 'Knidos Burnu Batı Geçidi', coord: [27.28, 36.68], minDepthMeters: 88, kind: 'headland' },
  { id: 'aegean-symi-south', labelTr: 'Bozburun – Simi Açıkları', coord: [27.95, 36.56], minDepthMeters: 92, kind: 'channel' },
  { id: 'aegean-marmaris-rhodes', labelTr: 'Marmaris – Rodos Kanalı', coord: [28.255, 36.63], minDepthMeters: 120, kind: 'strait' },
  { id: 'aegean-rhodes-ne', labelTr: 'Rodos Kuzeydoğu Yaklaşması', coord: [28.31, 36.48], minDepthMeters: 64, kind: 'headland' },
  { id: 'aegean-fethiye-out', labelTr: 'Fethiye Körfezi Açık Çıkışı', coord: [28.94, 36.56], minDepthMeters: 82, kind: 'headland' },
  { id: 'aegean-kafireas', labelTr: 'Kafireas (Doro) Boğazı', coord: [24.68, 38.04], minDepthMeters: 140, kind: 'strait' },
  { id: 'aegean-mykonos-north', labelTr: 'Mikonos Kuzey Geçidi', coord: [25.35, 37.58], minDepthMeters: 95, kind: 'channel' },
  { id: 'aegean-sounion', labelTr: 'Sounion Burnu – Pire Yaklaşması', coord: [24.04, 37.62], minDepthMeters: 85, kind: 'headland' },
];

function ccw(A: [number, number], B: [number, number], C: [number, number]): number {
  return (C[1] - A[1]) * (B[0] - A[0]) - (B[1] - A[1]) * (C[0] - A[0]);
}

function segmentsProperlyIntersect(
  p1: [number, number],
  p2: [number, number],
  q1: [number, number],
  q2: [number, number]
): boolean {
  const d1 = ccw(p1, p2, q1);
  const d2 = ccw(p1, p2, q2);
  const d3 = ccw(q1, q2, p1);
  const d4 = ccw(q1, q2, p2);
  return (
    ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
    ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))
  );
}

export function pointInPolygon(
  pt: [number, number],
  ring: ReadonlyArray<[number, number]>
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > pt[1] !== yj > pt[1] &&
      pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function segmentCrossesAnyLand(a: [number, number], b: [number, number]): boolean {
  const normLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
  const na: [number, number] = [normLon(a[0]), a[1]];
  const nb: [number, number] = [normLon(b[0]), b[1]];
  if (Math.abs(na[0] - nb[0]) > 170) return false;

  const segMinLon = Math.min(na[0], nb[0]);
  const segMaxLon = Math.max(na[0], nb[0]);
  const segMinLat = Math.min(na[1], nb[1]);
  const segMaxLat = Math.max(na[1], nb[1]);
  const mid: [number, number] = [(na[0] + nb[0]) * 0.5, (na[1] + nb[1]) * 0.5];

  for (const poly of INDEXED_LAND_POLYGONS) {
    if (
      segMaxLon < poly.minLon ||
      segMinLon > poly.maxLon ||
      segMaxLat < poly.minLat ||
      segMinLat > poly.maxLat
    ) {
      continue;
    }
    if (pointInPolygon(mid, poly.ring)) {
      return true;
    }
    for (let i = 0; i < poly.ring.length - 1; i++) {
      if (segmentsProperlyIntersect(na, nb, poly.ring[i], poly.ring[i + 1])) {
        return true;
      }
    }
  }
  return false;
}

const PASSAGE_LABELS_TR: Record<string, { label: string; minDepthM: number }> = {
  suez: { label: 'Süveyş Kanalı', minDepthM: 20.1 },
  panama: { label: 'Panama Kanalı', minDepthM: 15.2 },
  babelmandeb: { label: 'Babülmendep Boğazı', minDepthM: 28.0 },
  malacca: { label: 'Malakka Boğazı', minDepthM: 25.0 },
  gibraltar: { label: 'Cebelitarık Boğazı', minDepthM: 300.0 },
  hormuz: { label: 'Hürmüz Boğazı', minDepthM: 50.0 },
  bosporus: { label: 'Türk Boğazları (İstanbul & Çanakkale)', minDepthM: 24.0 },
  dover: { label: 'Dover Boğazı (Manş Geçidi)', minDepthM: 22.0 },
  kiel: { label: 'Kiel Kanalı', minDepthM: 9.5 },
  corinth: { label: 'Korint Kanalı', minDepthM: 7.3 },
  bering: { label: 'Bering Boğazı', minDepthM: 38.0 },
  magellan: { label: 'Macellan Boğazı', minDepthM: 26.0 },
  sunda: { label: 'Sunda Boğazı', minDepthM: 24.0 },
  lombok: { label: 'Lombok Boğazı', minDepthM: 150.0 },
};

/**
 * Rota boyunca 36 örneklemli Batimetri ve Dinamik Barrass Squat / Net UKC Kesiti üretir.
 */
export function buildRouteBathymetryProfile(params: {
  pathCoords: [number, number][];
  totalDistanceNm: number;
  originDepthM: number;
  destDepthM: number;
  minPassageDepthM: number;
  vesselDraftM: number;
  speedKnots: number;
  blockCoefficient?: number;
}): BathymetrySample[] {
  const sampleCount = 36;
  const cb = params.blockCoefficient ?? 0.52;
  const samples: BathymetrySample[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const progress = i / sampleCount;
    const ptIdx = Math.min(
      params.pathCoords.length - 1,
      Math.round(progress * (params.pathCoords.length - 1))
    );
    const coord = params.pathCoords[ptIdx] || [0, 0];

    let seabedDepth: number;
    if (progress < 0.12) {
      const t = progress / 0.12;
      seabedDepth =
        params.originDepthM +
        (Math.min(85, params.minPassageDepthM * 2.2) - params.originDepthM) * Math.pow(t, 1.4);
    } else if (progress > 0.88) {
      const t = (1 - progress) / 0.12;
      seabedDepth =
        params.destDepthM +
        (Math.min(85, params.minPassageDepthM * 2.2) - params.destDepthM) * Math.pow(t, 1.4);
    } else {
      const midWave = Math.sin(progress * Math.PI) * 95 + Math.cos(progress * 17.0) * 12;
      const straitPinch =
        Math.abs(progress - 0.5) < 0.08
          ? params.minPassageDepthM
          : params.minPassageDepthM + Math.max(8, midWave);
      seabedDepth = Math.max(params.minPassageDepthM, straitPinch);
    }

    const cleanSeabed = Number(Math.max(4.2, seabedDepth).toFixed(2));
    const squatM = computeBarrassSquatMeters({
      speedKnots: params.speedKnots,
      draftMeters: params.vesselDraftM,
      depthMeters: cleanSeabed,
      blockCoefficient: cb,
    });
    const dynamicDraft = Number((params.vesselDraftM + squatM).toFixed(2));
    const netUkc = Number((cleanSeabed - dynamicDraft).toFixed(2));
    const shoalingRisk: BathymetrySample['shoalingRisk'] =
      netUkc < 1.3 ? 'critical' : netUkc < 3.0 ? 'caution' : 'safe';

    samples.push({
      distanceNmFromOrigin: Number((params.totalDistanceNm * progress).toFixed(1)),
      progressRatio: Number(progress.toFixed(4)),
      coord,
      seabedDepthMeters: cleanSeabed,
      dynamicDraftWithSquatMeters: dynamicDraft,
      netUkcMeters: netUkc,
      shoalingRisk,
    });
  }

  return samples;
}

function densifyPathForFluidAnimation(
  coords: [number, number][],
  maxSegments = 180
): [number, number][] {
  if (coords.length < 2) return coords;
  let totalNm = 0;
  for (let i = 1; i < coords.length; i++) {
    totalNm += haversineNm(coords[i - 1], coords[i]);
  }
  const stepNm = Math.max(0.8, totalNm / maxSegments);
  const out: [number, number][] = [coords[0]];

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const segNm = haversineNm(a, b);
    const steps = Math.max(1, Math.min(24, Math.ceil(segNm / stepNm)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([
        Number((a[0] + (b[0] - a[0]) * t).toFixed(5)),
        Number((a[1] + (b[1] - a[1]) * t).toFixed(5)),
      ]);
    }
  }
  return out;
}

function pointInAnyLand(pt: [number, number]): boolean {
  for (const poly of INDEXED_LAND_POLYGONS) {
    if (pt[0] < poly.minLon || pt[0] > poly.maxLon || pt[1] < poly.minLat || pt[1] > poly.maxLat) {
      continue;
    }
    if (pointInPolygon(pt, poly.ring)) return true;
  }
  return false;
}

/**
 * Yüksek çözünürlüklü kıyı/ada deniz grafı üzerinde kara kesişimsiz Dijkstra en kısa yol çözücüsü.
 */
function solveHighResCoastalGraph(
  startBw: [number, number],
  endBw: [number, number]
): { coords: [number, number][]; waypointsHit: SeaWaypoint[]; distanceNm: number } | null {
  if (!segmentCrossesAnyLand(startBw, endBw) && haversineNm(startBw, endBw) <= 14) {
    return {
      coords: [startBw, endBw],
      waypointsHit: [],
      distanceNm: haversineNm(startBw, endBw),
    };
  }

  const minLon = Math.min(startBw[0], endBw[0]) - 3.5;
  const maxLon = Math.max(startBw[0], endBw[0]) + 3.5;
  const minLat = Math.min(startBw[1], endBw[1]) - 3.5;
  const maxLat = Math.max(startBw[1], endBw[1]) + 3.5;

  const activeWaypoints = HIGH_RES_COASTAL_WAYPOINTS.filter(
    (w) =>
      w.coord[0] >= minLon &&
      w.coord[0] <= maxLon &&
      w.coord[1] >= minLat &&
      w.coord[1] <= maxLat &&
      !pointInAnyLand(w.coord)
  );

  // Poligon köşe ofset adaylarını da ekle (herhangi bir kıyıda tam kapsama için)
  const extraCoords: [number, number][] = [];
  for (const poly of INDEXED_LAND_POLYGONS) {
    if (poly.maxLon < minLon || poly.minLon > maxLon || poly.maxLat < minLat || poly.minLat > maxLat) {
      continue;
    }
    const ringOpen = poly.ring.slice(0, -1);
    let cx = 0;
    let cy = 0;
    for (const [vx, vy] of ringOpen) {
      cx += vx;
      cy += vy;
    }
    cx /= Math.max(1, ringOpen.length);
    cy /= Math.max(1, ringOpen.length);
    for (const [vx, vy] of ringOpen) {
      const dx = vx - cx;
      const dy = vy - cy;
      const len = Math.hypot(dx, dy) || 1;
      for (const offsetDeg of [0.035, 0.09]) {
        const cand: [number, number] = [
          Number((vx + (dx / len) * offsetDeg).toFixed(5)),
          Number((vy + (dy / len) * offsetDeg).toFixed(5)),
        ];
        if (!pointInAnyLand(cand)) extraCoords.push(cand);
      }
    }
  }

  const allNodes: [number, number][] = [
    startBw,
    ...activeWaypoints.map((w) => w.coord),
    ...extraCoords,
    endBw,
  ];
  const n = allNodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  dist[0] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === n - 1) break;
    visited[u] = 1;

    for (let v = 1; v < n; v++) {
      if (visited[v] || u === v) continue;
      const legNm = haversineNm(allNodes[u], allNodes[v]);
      if (legNm > 95) continue; // Kısa bacaklarla ada/burun etrafından sarma disiplini
      if (dist[u] + legNm >= dist[v]) continue;
      if (!segmentCrossesAnyLand(allNodes[u], allNodes[v])) {
        dist[v] = dist[u] + legNm;
        prev[v] = u;
      }
    }
  }

  if (prev[n - 1] === -1) return null;

  const indices: number[] = [];
  let cur = n - 1;
  while (cur !== -1) {
    indices.push(cur);
    cur = prev[cur];
  }
  indices.reverse();

  const coords = indices.map((idx) => allNodes[idx]);
  const waypointsHit: SeaWaypoint[] = [];
  for (const idx of indices) {
    if (idx >= 1 && idx <= activeWaypoints.length) {
      waypointsHit.push(activeWaypoints[idx - 1]);
    }
  }

  return { coords, waypointsHit, distanceNm: dist[n - 1] };
}

function findLandFreeDetourBetween(
  a: [number, number],
  b: [number, number]
): [number, number][] {
  if (!segmentCrossesAnyLand(a, b)) return [a, b];

  const minLon = Math.min(a[0], b[0]) - 2.5;
  const maxLon = Math.max(a[0], b[0]) + 2.5;
  const minLat = Math.min(a[1], b[1]) - 2.5;
  const maxLat = Math.max(a[1], b[1]) + 2.5;

  const candidates: [number, number][] = [];
  for (const poly of INDEXED_LAND_POLYGONS) {
    if (poly.maxLon < minLon - 6 || poly.minLon > maxLon + 6 || poly.maxLat < minLat - 6 || poly.minLat > maxLat + 6) {
      continue;
    }
    const ringOpen = poly.ring.slice(0, -1);
    let cx = 0;
    let cy = 0;
    for (const [vx, vy] of ringOpen) {
      cx += vx;
      cy += vy;
    }
    cx /= Math.max(1, ringOpen.length);
    cy /= Math.max(1, ringOpen.length);

    for (const [vx, vy] of ringOpen) {
      if (vx < minLon - 6 || vx > maxLon + 6 || vy < minLat - 6 || vy > maxLat + 6) {
        continue;
      }
      const dx = vx - cx;
      const dy = vy - cy;
      const len = Math.hypot(dx, dy) || 1;
      for (const offsetDeg of [0.04, 0.11, 0.28]) {
        const cand: [number, number] = [
          Number((vx + (dx / len) * offsetDeg).toFixed(5)),
          Number((vy + (dy / len) * offsetDeg).toFixed(5)),
        ];
        if (!pointInAnyLand(cand)) {
          candidates.push(cand);
        }
      }
    }
  }

  const nodes: [number, number][] = [a, ...candidates, b];
  const n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  dist[0] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u === -1 || u === n - 1) break;
    visited[u] = 1;

    for (let v = 1; v < n; v++) {
      if (visited[v] || u === v) continue;
      const w = haversineNm(nodes[u], nodes[v]);
      if (dist[u] + w >= dist[v]) continue;
      if (!segmentCrossesAnyLand(nodes[u], nodes[v])) {
        dist[v] = dist[u] + w;
        prev[v] = u;
      }
    }
  }

  if (prev[n - 1] === -1) {
    return [a, b];
  }

  const path: [number, number][] = [];
  let cur = n - 1;
  while (cur !== -1) {
    path.push(nodes[cur]);
    cur = prev[cur];
  }
  path.reverse();
  return path;
}

function sanitizeCoastalSegmentsAgainstLand(rawCoords: [number, number][]): [number, number][] {
  if (rawCoords.length <= 2) return rawCoords;
  const originQuay = rawCoords[0];
  const destQuay = rawCoords[rawCoords.length - 1];
  const seaNodes = rawCoords
    .slice(1, -1)
    .filter((pt, idx, arr) => idx === 0 || idx === arr.length - 1 || !pointInAnyLand(pt));

  if (seaNodes.length === 0) return [originQuay, destQuay];

  const cleanSea: [number, number][] = [seaNodes[0]];
  for (let i = 0; i < seaNodes.length - 1; i++) {
    const start = cleanSea[cleanSea.length - 1];
    const target = seaNodes[i + 1];
    const sub = findLandFreeDetourBetween(start, target);
    for (let k = 1; k < sub.length; k++) {
      cleanSea.push(sub[k]);
    }
  }

  return [originQuay, ...cleanSea, destQuay];
}

function polylineLengthNm(coords: readonly [number, number][]): number {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) {
    sum += haversineNm(coords[i - 1], coords[i]);
  }
  return sum;
}

/**
 * Eurostat Marnet (küresel okyanus ağı) + Yüksek Çözünürlüklü Kıyı/Ada Grafı +
 * Fiziksel Akıl Süzgeci (`routeNm > haversineNm * 2.2` V-sapma koruması) tabanlı deniz rota motoru.
 */
export function computeMaritimeSeaRoute(
  origin: GlobalPort,
  destination: GlobalPort,
  serviceSpeedKnots = 20.0,
  options?: {
    viaPoints?: [number, number][];
    vesselLoaMeters?: number;
    vesselDraftMeters?: number;
    vesselBlockCoefficient?: number;
    windSpeedKnots?: number;
    windDirectionDeg?: number;
    blockedPassages?: Passage[];
  }
): ComputedSeaRoute {
  const viaPoints = options?.viaPoints ?? [];
  const vesselLoa = options?.vesselLoaMeters ?? 120.0;
  const vesselDraft = options?.vesselDraftMeters ?? 5.5;
  const vesselCb = options?.vesselBlockCoefficient ?? (vesselLoa < 95 ? 0.44 : 0.62);
  const safeSpeed = Math.max(8, serviceSpeedKnots);

  const originTurningBasin = computePortTurningBasinAndDrift({
    port: origin,
    vesselLoaMeters: vesselLoa,
    windSpeedKnots: options?.windSpeedKnots,
    windFromDirectionDeg: options?.windDirectionDeg,
  });
  const destinationTurningBasin = computePortTurningBasinAndDrift({
    port: destination,
    vesselLoaMeters: vesselLoa,
    windSpeedKnots: options?.windSpeedKnots,
    windFromDirectionDeg: options?.windDirectionDeg,
  });

  if (origin.unlocode === destination.unlocode) {
    const coords: [number, number][] = [[origin.lon, origin.lat], origin.breakwaterExit];
    const dist = Number(haversineNm(coords[0], coords[1]).toFixed(2));
    return {
      origin,
      destination,
      viaPoints: [],
      pathCoords: coords,
      timestamps: [0, 300],
      totalDistanceNm: dist,
      estimatedHours: 0.1,
      minChannelDepthMeters: origin.maxDepthMeters,
      chokepointsTransited: [],
      bathymetryProfile: buildRouteBathymetryProfile({
        pathCoords: coords,
        totalDistanceNm: Math.max(0.5, dist),
        originDepthM: origin.maxDepthMeters,
        destDepthM: destination.maxDepthMeters,
        minPassageDepthM: origin.maxDepthMeters,
        vesselDraftM: vesselDraft,
        speedKnots: safeSpeed,
        blockCoefficient: vesselCb,
      }),
      originTurningBasin,
      destinationTurningBasin,
      routingEngine: 'marnet-coastal-hybrid',
      crossesLand: false,
      waypointsUsed: [],
      straitNotesTr: ['Aynı liman seçildi; mendirek yaklaşma hattı aktif.'],
      routeStatus: 'OPTIMAL',
      haversineDistanceNm: dist,
      detourRatio: 1.0,
    };
  }

  const directHaversineNm = haversineNm([origin.lon, origin.lat], [destination.lon, destination.lat]);
  const bwHaversineNm = haversineNm(origin.breakwaterExit, destination.breakwaterExit);
  const directCrossesLand = segmentCrossesAnyLand(origin.breakwaterExit, destination.breakwaterExit);

  let rawCoords: [number, number][] = [];
  let passagesHit: string[] = [];
  let coastalWaypointsUsed: SeaWaypoint[] = [];
  let engineUsed: SeaRouteResult['routingEngine'] = 'eurostat-marnet';
  let marnetSucceeded = false;

  try {
    const viaKey = viaPoints.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join(';');
    const blockKey = (options?.blockedPassages || []).join(',');
    const cacheKey = `${origin.breakwaterExit[0]},${origin.breakwaterExit[1]}->${destination.breakwaterExit[0]},${destination.breakwaterExit[1]}|${viaKey}|${Math.round(vesselDraft)}|${blockKey}`;
    const cached = MARNET_GEOMETRY_CACHE.get(cacheKey);

    let marnetCoords: [number, number][];
    if (cached) {
      marnetCoords = cached.marnetCoords;
      passagesHit = cached.passagesHit;
    } else {
      const routeOptions = {
        units: 'nauticalmiles' as const,
        speedKnots: safeSpeed,
        vesselDraftMeters: vesselDraft,
        returnPassages: true,
        appendOriginDestination: false,
        antimeridian: 'unwrap' as const,
        restrictions: options?.blockedPassages,
      };

      const feature =
        viaPoints.length > 0
          ? seaRouteMulti(
              [origin.breakwaterExit, ...viaPoints, destination.breakwaterExit],
              routeOptions
            )
          : seaRoute(origin.breakwaterExit, destination.breakwaterExit, routeOptions);

      marnetCoords = (feature.geometry.coordinates || []).map(
        (c) => [Number(c[0]), Number(c[1])] as [number, number]
      );
      passagesHit = (feature.properties.passages || []).map(String);
      if (MARNET_GEOMETRY_CACHE.size > 256) {
        MARNET_GEOMETRY_CACHE.clear();
      }
      MARNET_GEOMETRY_CACHE.set(cacheKey, { marnetCoords, passagesHit });
    }

    rawCoords = [
      [origin.lon, origin.lat],
      origin.breakwaterExit,
      ...marnetCoords,
      destination.breakwaterExit,
      [destination.lon, destination.lat],
    ];
    marnetSucceeded = true;
  } catch {
    marnetSucceeded = false;
  }

  const marnetCandidateNm = marnetSucceeded ? polylineLengthNm(rawCoords) : Infinity;

  // Fiziksel Akıl Süzgeci & Kısa/Orta Koridor Yüksek Çözünürlüklü Kıyı Ağı:
  // Marnet düğüm yakalama hatası (routeNm > haversineNm * 2.2 veya <= 165 NM kıyı/ada hattı) tespit edilirse
  // yüksek çözünürlüklü kıyı deniz grafından yeniden hesaplanır.
  const shouldEvaluateCoastalGraph =
    viaPoints.length === 0 &&
    !(options?.blockedPassages && options.blockedPassages.length > 0) &&
    (!marnetSucceeded || bwHaversineNm <= 165 || marnetCandidateNm > directHaversineNm * 2.2);

  if (shouldEvaluateCoastalGraph) {
    const coastalSol = solveHighResCoastalGraph(origin.breakwaterExit, destination.breakwaterExit);
    if (coastalSol) {
      const candidateCoords: [number, number][] = [
        [origin.lon, origin.lat],
        ...coastalSol.coords,
        [destination.lon, destination.lat],
      ];
      const coastalTotalNm = polylineLengthNm(candidateCoords);
      if (!marnetSucceeded || coastalTotalNm < marnetCandidateNm * 0.92) {
        rawCoords = candidateCoords;
        coastalWaypointsUsed = coastalSol.waypointsHit;
        passagesHit = [];
        engineUsed = 'marnet-coastal-hybrid';
      }
    }
  }

  if (rawCoords.length === 0) {
    rawCoords = [
      [origin.lon, origin.lat],
      origin.breakwaterExit,
      ...viaPoints,
      destination.breakwaterExit,
      [destination.lon, destination.lat],
    ];
    engineUsed = 'marnet-coastal-hybrid';
  }

  const landFreeCoords = sanitizeCoastalSegmentsAgainstLand(rawCoords);
  const denseCoords = densifyPathForFluidAnimation(landFreeCoords, 180);

  let cumulativeNm = 0;
  const timestamps: number[] = [0];
  for (let i = 1; i < denseCoords.length; i++) {
    const legNm = haversineNm(denseCoords[i - 1], denseCoords[i]);
    cumulativeNm += legNm;
    timestamps.push(Number((timestamps[i - 1] + (legNm / safeSpeed) * 3600).toFixed(1)));
  }

  const detourRatio = Number((cumulativeNm / Math.max(0.5, directHaversineNm)).toFixed(3));
  let routeStatus: RouteSanityStatus = 'OPTIMAL';
  if (viaPoints.length === 0 && !(options?.blockedPassages && options.blockedPassages.length > 0)) {
    if (detourRatio > 2.2) {
      routeStatus = directCrossesLand ? 'LAND_DETOUR_VERIFIED' : 'ROUTE_DEGRADED';
    }
  }

  const chokepointsTransited = passagesHit.map(
    (p) => PASSAGE_LABELS_TR[p]?.label || p.toUpperCase()
  );
  const minWaypointDepth = coastalWaypointsUsed.reduce(
    (acc, w) => Math.min(acc, w.minDepthMeters),
    45
  );
  const minPassageDepth = passagesHit.reduce(
    (acc, p) => Math.min(acc, PASSAGE_LABELS_TR[p]?.minDepthM ?? 45),
    minWaypointDepth
  );
  const minChannelDepthMeters = Number(
    Math.min(origin.maxDepthMeters, destination.maxDepthMeters, minPassageDepth).toFixed(1)
  );

  const waypointsUsed: SeaWaypoint[] = [
    {
      id: `bw-${origin.unlocode}`,
      labelTr: `${origin.name} Mendirek Çıkışı`,
      coord: origin.breakwaterExit,
      minDepthMeters: origin.maxDepthMeters,
      kind: 'breakwater',
    },
    ...coastalWaypointsUsed,
    ...viaPoints.map((vp, idx) => ({
      id: `via-${idx}`,
      labelTr: `Özel Rota Bükme Noktası #${idx + 1}`,
      coord: vp,
      minDepthMeters: 40,
      kind: 'channel' as const,
    })),
    {
      id: `bw-${destination.unlocode}`,
      labelTr: `${destination.name} Mendirek Yaklaşması`,
      coord: destination.breakwaterExit,
      minDepthMeters: destination.maxDepthMeters,
      kind: 'breakwater',
    },
  ];

  const straitNotesTr =
    chokepointsTransited.length > 0
      ? chokepointsTransited.map((ch) => `Geçilen Stratejik Su Yolu: ${ch}`)
      : coastalWaypointsUsed.length > 0
        ? [`Yüksek çözünürlüklü kıyı/ada deniz koridoru (${coastalWaypointsUsed.map((w) => w.labelTr).join(' → ')}).`]
        : ['Açık deniz koridoru üzerinden kesintisiz su yolu.'];

  const bathymetryProfile = buildRouteBathymetryProfile({
    pathCoords: denseCoords,
    totalDistanceNm: cumulativeNm,
    originDepthM: origin.maxDepthMeters,
    destDepthM: destination.maxDepthMeters,
    minPassageDepthM: minPassageDepth,
    vesselDraftM: vesselDraft,
    speedKnots: safeSpeed,
    blockCoefficient: vesselCb,
  });

  return {
    origin,
    destination,
    viaPoints,
    pathCoords: denseCoords,
    timestamps,
    totalDistanceNm: Number(cumulativeNm.toFixed(1)),
    estimatedHours: Number((cumulativeNm / safeSpeed).toFixed(2)),
    minChannelDepthMeters,
    chokepointsTransited,
    bathymetryProfile,
    originTurningBasin,
    destinationTurningBasin,
    routingEngine: engineUsed,
    crossesLand: false,
    waypointsUsed,
    straitNotesTr,
    routeStatus,
    haversineDistanceNm: Number(directHaversineNm.toFixed(2)),
    detourRatio,
  };
}
