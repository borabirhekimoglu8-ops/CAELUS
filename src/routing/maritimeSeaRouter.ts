import { seaRoute, seaRouteMulti, type Passage } from 'searoute-ts';
import 'searoute-ts/eca';
import type { BathymetrySample, GlobalPort, SeaRouteResult } from '../contracts';
import { computeBarrassSquatMeters } from './routeSafetySnapshot';
import { computePortTurningBasinAndDrift } from './sweptPathTurningBasin';
import { pickLocaleText } from '../i18n/activeLocale';
import { tightestLimit } from '../domain/ports/portLimits';

const MARNET_GEOMETRY_CACHE = new Map<
  string,
  { marnetCoords: [number, number][]; passagesHit: string[] }
>();

export interface SeaWaypoint {
  id: string;
  labelTr: string;
  coord: [number, number];
  /** Null when no source gives the depth there. */
  minDepthMeters: number | null;
  kind: 'breakwater' | 'headland' | 'strait' | 'channel';
}

export type RouteSanityStatus = 'OPTIMAL' | 'LAND_DETOUR_VERIFIED' | 'ROUTE_DEGRADED';

export type ComputedSeaRoute = SeaRouteResult & {
  waypointsUsed: SeaWaypoint[];
  straitNotesTr: string[];
  routeStatus: RouteSanityStatus;
  haversineDistanceNm: number;
  detourRatio: number;
  /** searoute passage ids the Marnet path used (e.g. `suez`, `gibraltar`); empty for coastal or fallback paths. */
  searoutePassages?: string[];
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
const RAW_CONTINENTAL_POLYGONS: ReadonlyArray<{
  name: { tr: string; en: string };
  ring: ReadonlyArray<[number, number]>;
}> = [
  {
    name: { tr: 'Avrasya Kıta İç Kara Gövdesi', en: 'Eurasia Continental Interior Landmass' },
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
    name: { tr: 'Afrika Kıta İç Kara Gövdesi', en: 'Africa Continental Interior Landmass' },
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
    name: { tr: 'Kuzey Amerika Kıta İç Kara Gövdesi', en: 'North America Continental Interior Landmass' },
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
    name: { tr: 'Güney Amerika Kıta İç Kara Gövdesi', en: 'South America Continental Interior Landmass' },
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
    name: { tr: 'Avustralya Kıta İç Kara Gövdesi', en: 'Australia Continental Interior Landmass' },
    ring: [
      [118.0, -21.0],
      [144.0, -20.0],
      [147.0, -34.0],
      [122.0, -31.0],
      [118.0, -21.0],
    ],
  },
  {
    name: { tr: 'İber Yarımadası İç Kara Gövdesi', en: 'Iberian Peninsula Interior Landmass' },
    ring: [
      [-7.4, 41.8],
      [-1.5, 42.2],
      [-1.4, 38.4],
      [-6.2, 37.6],
      [-7.4, 41.8],
    ],
  },
  {
    name: { tr: 'Arap Yarımadası İç Kara Gövdesi', en: 'Arabian Peninsula Interior Landmass' },
    ring: [
      [38.5, 28.5],
      [48.0, 27.5],
      [54.0, 19.5],
      [44.5, 15.5],
      [38.5, 28.5],
    ],
  },
  {
    name: { tr: 'Karaburun ve Çeşme Yarımadası İç Kara Gövdesi', en: 'Karaburun & Cesme Peninsula Interior Landmass' },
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
    name: { tr: 'Batı Anadolu Kıyı ve Dilek Yarımadası İç Kara Gövdesi', en: 'Western Anatolia & Dilek Peninsula Interior Landmass' },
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
    name: { tr: 'Bodrum Yarımadası İç Kara Gövdesi', en: 'Bodrum Peninsula Interior Landmass' },
    ring: [
      [27.26, 37.04],
      [27.32, 37.14],
      [27.64, 37.14],
      [27.64, 37.04],
      [27.26, 37.04],
    ],
  },
  {
    name: { tr: 'Samos Adası İç Kara Gövdesi', en: 'Samos Island Interior Landmass' },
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
    name: { tr: 'Sakız (Chios) Adası İç Kara Gövdesi', en: 'Chios Island Interior Landmass' },
    ring: [
      [25.88, 38.20],
      [25.96, 38.55],
      [26.11, 38.54],
      [26.115, 38.22],
      [25.88, 38.20],
    ],
  },
  {
    name: { tr: 'Midilli (Lesvos) Adası İç Kara Gövdesi', en: 'Lesvos Island Interior Landmass' },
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
    name: { tr: 'İstanköy (Kos) Adası İç Kara Gövdesi', en: 'Kos Island Interior Landmass' },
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
    name: { tr: 'Rodos Adası İç Kara Gövdesi', en: 'Rhodes Island Interior Landmass' },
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

export const GLOBAL_CONTINENTAL_INTERIOR_POLYGONS: ReadonlyArray<{
  name: string;
  ring: ReadonlyArray<[number, number]>;
}> = RAW_CONTINENTAL_POLYGONS.map((p) => ({
  get name(): string {
    return pickLocaleText(p.name);
  },
  ring: p.ring,
}));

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
const HIGH_RES_COASTAL_WAYPOINT_SEEDS: ReadonlyArray<{
  id: string;
  label: { tr: string; en: string };
  coord: [number, number];
  minDepthMeters: number;
  kind: SeaWaypoint['kind'];
}> = [
  { id: 'aegean-canakkale-out', label: { tr: 'Çanakkale Boğaz Çıkışı (Kumkale Açıkları)', en: 'Dardanelles Exit (Off Kumkale)' }, coord: [26.05, 39.96], minDepthMeters: 36, kind: 'strait' },
  { id: 'aegean-marmara-mid', label: { tr: 'Marmara Denizi Orta Hat', en: 'Sea of Marmara Mid-Channel' }, coord: [27.65, 40.66], minDepthMeters: 65, kind: 'channel' },
  { id: 'aegean-ayvalik-out', label: { tr: 'Ayvalık Açık Deniz Yaklaşması', en: 'Ayvalik Offshore Approach' }, coord: [26.605, 39.305], minDepthMeters: 28, kind: 'channel' },
  { id: 'aegean-midilli-east', label: { tr: 'Midilli Kanalı Kuzey Geçidi', en: 'Lesvos Channel North Passage' }, coord: [26.59, 39.18], minDepthMeters: 42, kind: 'strait' },
  { id: 'aegean-midilli-south', label: { tr: 'Midilli Güneydoğu Açıkları', en: 'Southeast Lesvos Offshore' }, coord: [26.58, 38.94], minDepthMeters: 58, kind: 'headland' },
  { id: 'aegean-izmir-mouth', label: { tr: 'İzmir Körfezi Çıkışı (Uzunada Kuzeyi)', en: 'Gulf of Izmir Exit (North Uzunada)' }, coord: [26.76, 38.62], minDepthMeters: 32, kind: 'channel' },
  { id: 'aegean-karaburun-north', label: { tr: 'Karaburun Kuzey Burnu Açıkları', en: 'North Cape Karaburun Offshore' }, coord: [26.50, 38.72], minDepthMeters: 74, kind: 'headland' },
  { id: 'aegean-karaburun-west', label: { tr: 'Karaburun Batı Açıkları', en: 'West Karaburun Offshore' }, coord: [26.24, 38.60], minDepthMeters: 85, kind: 'headland' },
  { id: 'aegean-chios-north', label: { tr: 'Sakız Boğazı Kuzey Girişi', en: 'Chios Strait North Entrance' }, coord: [26.215, 38.45], minDepthMeters: 48, kind: 'strait' },
  { id: 'aegean-chios-mid', label: { tr: 'Sakız Boğazı Orta Geçit', en: 'Chios Strait Mid Passage' }, coord: [26.215, 38.352], minDepthMeters: 34, kind: 'strait' },
  { id: 'aegean-chios-south', label: { tr: 'Sakız Boğazı Güney Çıkışı', en: 'Chios Strait South Exit' }, coord: [26.245, 38.20], minDepthMeters: 52, kind: 'strait' },
  { id: 'aegean-teke-south', label: { tr: 'Teke Burnu Güney Geçidi', en: 'Cape Teke South Passage' }, coord: [26.555, 38.085], minDepthMeters: 64, kind: 'headland' },
  { id: 'aegean-sigacik-mouth', label: { tr: 'Sığacık Körfez Ağzı', en: 'Sigacik Bay Mouth' }, coord: [26.748, 38.125], minDepthMeters: 44, kind: 'headland' },
  { id: 'aegean-kusadasi-mid', label: { tr: 'Kuşadası Körfezi Açık Su Hattı', en: 'Gulf of Kusadasi Open Water Lane' }, coord: [26.855, 37.935], minDepthMeters: 78, kind: 'channel' },
  { id: 'aegean-kusadasi-west', label: { tr: 'Kuşadası Yaklaşma Kanalı', en: 'Kusadasi Approach Channel' }, coord: [27.12, 37.84], minDepthMeters: 46, kind: 'channel' },
  { id: 'aegean-vathy-mouth', label: { tr: 'Samos Vathy Körfez Girişi', en: 'Samos Vathy Bay Entrance' }, coord: [26.952, 37.792], minDepthMeters: 38, kind: 'headland' },
  { id: 'aegean-samos-north', label: { tr: 'Samos Kuzey Açıkları (Karlovasi)', en: 'North Samos Offshore (Karlovasi)' }, coord: [26.68, 37.84], minDepthMeters: 95, kind: 'headland' },
  { id: 'aegean-samos-west', label: { tr: 'Samos Batı – İkarya Geçidi', en: 'West Samos – Ikaria Passage' }, coord: [26.54, 37.71], minDepthMeters: 110, kind: 'strait' },
  { id: 'aegean-mycale-east', label: { tr: 'Dilek (Mycale) Boğazı Doğu Girişi', en: 'Mycale Strait East Entrance' }, coord: [27.13, 37.73], minDepthMeters: 19, kind: 'strait' },
  { id: 'aegean-mycale-narrows', label: { tr: 'Dilek Boğazı Orta Kanal', en: 'Mycale Strait Mid-Channel' }, coord: [27.04, 37.692], minDepthMeters: 16, kind: 'strait' },
  { id: 'aegean-pythagorion-app', label: { tr: 'Pythagorion Güney Yaklaşması', en: 'Pythagorion South Approach' }, coord: [26.955, 37.668], minDepthMeters: 22, kind: 'channel' },
  { id: 'aegean-didim-west', label: { tr: 'Didim – Patmos Açık Geçidi', en: 'Didim – Patmos Open Passage' }, coord: [27.02, 37.34], minDepthMeters: 68, kind: 'channel' },
  { id: 'aegean-bodrum-kos', label: { tr: 'Bodrum – İstanköy Boğazı', en: 'Bodrum – Kos Strait' }, coord: [27.355, 36.96], minDepthMeters: 36, kind: 'strait' },
  { id: 'aegean-knidos-west', label: { tr: 'Knidos Burnu Batı Geçidi', en: 'Cape Knidos West Passage' }, coord: [27.28, 36.68], minDepthMeters: 88, kind: 'headland' },
  { id: 'aegean-symi-south', label: { tr: 'Bozburun – Simi Açıkları', en: 'Bozburun – Symi Offshore' }, coord: [27.95, 36.56], minDepthMeters: 92, kind: 'channel' },
  { id: 'aegean-marmaris-rhodes', label: { tr: 'Marmaris – Rodos Kanalı', en: 'Marmaris – Rhodes Channel' }, coord: [28.255, 36.63], minDepthMeters: 120, kind: 'strait' },
  { id: 'aegean-rhodes-ne', label: { tr: 'Rodos Kuzeydoğu Yaklaşması', en: 'Northeast Rhodes Approach' }, coord: [28.31, 36.48], minDepthMeters: 64, kind: 'headland' },
  { id: 'aegean-fethiye-out', label: { tr: 'Fethiye Körfezi Açık Çıkışı', en: 'Gulf of Fethiye Open Exit' }, coord: [28.94, 36.56], minDepthMeters: 82, kind: 'headland' },
  { id: 'aegean-kafireas', label: { tr: 'Kafireas (Doro) Boğazı', en: 'Kafireas (Doro) Strait' }, coord: [24.68, 38.04], minDepthMeters: 140, kind: 'strait' },
  { id: 'aegean-mykonos-north', label: { tr: 'Mikonos Kuzey Geçidi', en: 'North Mykonos Passage' }, coord: [25.35, 37.58], minDepthMeters: 95, kind: 'channel' },
  { id: 'aegean-sounion', label: { tr: 'Sounion Burnu – Pire Yaklaşması', en: 'Cape Sounion – Piraeus Approach' }, coord: [24.04, 37.62], minDepthMeters: 85, kind: 'headland' },
];

const HIGH_RES_COASTAL_WAYPOINTS: readonly SeaWaypoint[] = HIGH_RES_COASTAL_WAYPOINT_SEEDS.map((w) => ({
  id: w.id,
  get labelTr(): string {
    return pickLocaleText(w.label);
  },
  coord: w.coord,
  minDepthMeters: w.minDepthMeters,
  kind: w.kind,
}));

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

const PASSAGE_LABELS: Record<string, { tr: string; en: string; minDepthM: number }> = {
  suez: { tr: 'Süveyş Kanalı', en: 'Suez Canal', minDepthM: 20.1 },
  panama: { tr: 'Panama Kanalı', en: 'Panama Canal', minDepthM: 15.2 },
  babelmandeb: { tr: 'Babülmendep Boğazı', en: 'Bab el-Mandeb Strait', minDepthM: 28.0 },
  malacca: { tr: 'Malakka Boğazı', en: 'Strait of Malacca', minDepthM: 25.0 },
  gibraltar: { tr: 'Cebelitarık Boğazı', en: 'Strait of Gibraltar', minDepthM: 300.0 },
  hormuz: { tr: 'Hürmüz Boğazı', en: 'Strait of Hormuz', minDepthM: 50.0 },
  bosporus: { tr: 'Türk Boğazları (İstanbul & Çanakkale)', en: 'Turkish Straits (Bosphorus & Dardanelles)', minDepthM: 24.0 },
  dover: { tr: 'Dover Boğazı (Manş Geçidi)', en: 'Strait of Dover (English Channel)', minDepthM: 22.0 },
  kiel: { tr: 'Kiel Kanalı', en: 'Kiel Canal', minDepthM: 9.5 },
  corinth: { tr: 'Korint Kanalı', en: 'Corinth Canal', minDepthM: 7.3 },
  bering: { tr: 'Bering Boğazı', en: 'Bering Strait', minDepthM: 38.0 },
  magellan: { tr: 'Macellan Boğazı', en: 'Strait of Magellan', minDepthM: 26.0 },
  sunda: { tr: 'Sunda Boğazı', en: 'Sunda Strait', minDepthM: 24.0 },
  lombok: { tr: 'Lombok Boğazı', en: 'Lombok Strait', minDepthM: 150.0 },
};

/**
 * Boğaz geçiş kapıları: boğazın en dar yerinde iki kıyıyı birleştiren çizgi.
 * searoute ağı yalnızca İstanbul Boğazı kenarını "bosporus" geçidi olarak işaretler; Marmara'daki
 * bir limandan Ege'ye giden rota yalnızca Çanakkale'den geçtiği için geçit listesi boş dönüyordu.
 * Bu yüzden boğazlar, son rota çizgisinin bu kapı çizgilerini kesip kesmediğine bakılarak da bulunur.
 * Kapı uçları kara üzerindedir; açık denizdeki bir rota bu çizgileri kesemez.
 */
const STRAIT_GATES: ReadonlyArray<{
  id: string;
  label: { tr: string; en: string; el: string; fr: string };
  gate: [[number, number], [number, number]];
}> = [
  {
    id: 'bosphorus',
    label: { tr: 'İstanbul Boğazı', en: 'Bosphorus Strait', el: 'Στενά του Βοσπόρου', fr: 'Détroit du Bosphore' },
    // Rumelihisarı – Anadoluhisarı hizası
    gate: [[28.98, 41.085], [29.15, 41.085]],
  },
  {
    id: 'dardanelles',
    label: { tr: 'Çanakkale Boğazı', en: 'Dardanelles Strait', el: 'Στενά των Δαρδανελλίων', fr: 'Détroit des Dardanelles' },
    // Kilitbahir – Çanakkale dar geçidi hizası
    gate: [[26.33, 40.15], [26.5, 40.15]],
  },
];

/** Rota çizgisinin geçtiği boğaz kapılarını rota sırasıyla döndürür. */
export function detectStraitGateCrossings(pathCoords: ReadonlyArray<[number, number]>): string[] {
  const hits: Array<{ id: string; index: number }> = [];
  for (const strait of STRAIT_GATES) {
    for (let i = 0; i < pathCoords.length - 1; i++) {
      if (segmentsProperlyIntersect(pathCoords[i], pathCoords[i + 1], strait.gate[0], strait.gate[1])) {
        hits.push({ id: strait.id, index: i });
        break;
      }
    }
  }
  return hits.sort((a, b) => a.index - b.index).map((h) => h.id);
}

/** searoute geçitlerini ve kapı geçişlerini tek, tekrarsız ve yerelleştirilmiş boğaz listesine çevirir. */
export function labelTransitedStraits(passagesHit: string[], gateHits: string[]): string[] {
  // Kapılar İstanbul ve Çanakkale boğazlarını ayrı ayrı bulduğunda genel "Türk Boğazları" etiketi tekrara düşer.
  const passages = gateHits.length > 0 ? passagesHit.filter((p) => p !== 'bosporus') : passagesHit;
  const labels = passages.map((p) => {
    const entry = PASSAGE_LABELS[p];
    return entry ? pickLocaleText({ tr: entry.tr, en: entry.en }) : p.toUpperCase();
  });
  for (const id of gateHits) {
    const strait = STRAIT_GATES.find((g) => g.id === id);
    if (strait) labels.push(pickLocaleText(strait.label));
  }
  return Array.from(new Set(labels));
}

/**
 * Rota boyunca 36 örneklemli Batimetri ve Dinamik Barrass Squat / Net UKC Kesiti üretir.
 * Açık deniz batimetri taraması yüklü değilken bilinen kalkış/varış limanı derinlikleri arasında
 * (ve varsa geçilen kayıtlı boğaz eşiğiyle sınırlı) muhafazakâr doğrusal ara değerleme yapar;
 * yapay derinlik tümseği veya sinüs/kosinüs dalgalanması uydurmaz.
 */
export function buildRouteBathymetryProfile(params: {
  pathCoords: [number, number][];
  totalDistanceNm: number;
  originDepthM: number | null;
  destDepthM: number | null;
  /** Recorded limiting depth of a transited named strait, or null/undefined when none applies. */
  minPassageDepthM?: number | null;
  vesselDraftM: number;
  speedKnots: number;
  blockCoefficient?: number;
}): BathymetrySample[] {
  const { originDepthM, destDepthM } = params;
  // A curve drawn between made-up end depths would read as a measured one.
  if (
    originDepthM === null ||
    destDepthM === null ||
    !Number.isFinite(originDepthM) ||
    !Number.isFinite(destDepthM) ||
    originDepthM <= 0 ||
    destDepthM <= 0
  ) {
    return [];
  }
  const sampleCount = 36;
  const cb = params.blockCoefficient ?? 0.52;
  const straitLimitM =
    typeof params.minPassageDepthM === 'number' &&
    Number.isFinite(params.minPassageDepthM) &&
    params.minPassageDepthM > 0
      ? params.minPassageDepthM
      : null;
  const samples: BathymetrySample[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const progress = i / sampleCount;
    const isEndpoint = i === 0 || i === sampleCount;
    const ptIdx = Math.min(
      params.pathCoords.length - 1,
      Math.round(progress * (params.pathCoords.length - 1))
    );
    const coord = params.pathCoords[ptIdx] || [0, 0];

    const linearDepth =
      i === 0
        ? originDepthM
        : i === sampleCount
          ? destDepthM
          : originDepthM + (destDepthM - originDepthM) * progress;

    // Between ports, never fabricate deeper open-sea water or oscillating shoals;
    // clamp strictly by any recorded strait threshold shallower than the linear ramp.
    const seabedDepth =
      !isEndpoint && straitLimitM !== null ? Math.min(linearDepth, straitLimitM) : linearDepth;

    const cleanSeabed = Number(Math.max(0.01, seabedDepth).toFixed(2));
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
      estimated: !isEndpoint,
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
        minPassageDepthM: null,
        vesselDraftM: vesselDraft,
        speedKnots: safeSpeed,
        blockCoefficient: vesselCb,
      }),
      originTurningBasin,
      destinationTurningBasin,
      routingEngine: 'marnet-coastal-hybrid',
      crossesLand: false,
      waypointsUsed: [],
      straitNotesTr: [
        pickLocaleText({
          tr: 'Aynı liman seçildi; mendirek yaklaşma hattı aktif.',
          en: 'Same port selected; breakwater approach track active.',
        }),
      ],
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
  let networkGapNm = 0;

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
    if (marnetCoords.length > 0) {
      networkGapNm = Math.max(
        haversineNm(origin.breakwaterExit, marnetCoords[0]),
        haversineNm(destination.breakwaterExit, marnetCoords[marnetCoords.length - 1])
      );
    }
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

  const chokepointsTransited = labelTransitedStraits(passagesHit, detectStraitGateCrossings(denseCoords));
  const recordedStraitDepths: number[] = [];
  for (const w of coastalWaypointsUsed) {
    if (w.kind === 'strait' && typeof w.minDepthMeters === 'number' && Number.isFinite(w.minDepthMeters)) {
      recordedStraitDepths.push(w.minDepthMeters);
    }
  }
  for (const p of passagesHit) {
    const minDepthM = PASSAGE_LABELS[p]?.minDepthM;
    if (typeof minDepthM === 'number' && Number.isFinite(minDepthM)) {
      recordedStraitDepths.push(minDepthM);
    }
  }
  const minPassageDepth: number | null =
    recordedStraitDepths.length > 0 ? Math.min(...recordedStraitDepths) : null;
  const tightestDepth =
    minPassageDepth !== null
      ? tightestLimit(origin.maxDepthMeters, destination.maxDepthMeters, minPassageDepth)
      : tightestLimit(origin.maxDepthMeters, destination.maxDepthMeters);
  const minChannelDepthMeters = tightestDepth === null ? null : Number(tightestDepth.toFixed(1));

  const waypointsUsed: SeaWaypoint[] = [
    {
      id: `bw-${origin.unlocode}`,
      labelTr: pickLocaleText({
        tr: `${origin.name} Mendirek Çıkışı`,
        en: `${origin.name} Breakwater Exit`,
      }),
      coord: origin.breakwaterExit,
      minDepthMeters: origin.maxDepthMeters,
      kind: 'breakwater',
    },
    ...coastalWaypointsUsed,
    ...viaPoints.map((vp, idx) => ({
      id: `via-${idx}`,
      labelTr: pickLocaleText({
        tr: `Özel Rota Bükme Noktası #${idx + 1}`,
        en: `Custom Route Waypoint #${idx + 1}`,
      }),
      coord: vp,
      minDepthMeters: 40,
      kind: 'channel' as const,
    })),
    {
      id: `bw-${destination.unlocode}`,
      labelTr: pickLocaleText({
        tr: `${destination.name} Mendirek Yaklaşması`,
        en: `${destination.name} Breakwater Approach`,
      }),
      coord: destination.breakwaterExit,
      minDepthMeters: destination.maxDepthMeters,
      kind: 'breakwater',
    },
  ];

  const straitNotesTr =
    chokepointsTransited.length > 0
      ? chokepointsTransited.map((ch) =>
          pickLocaleText({
            tr: `Geçilen Stratejik Su Yolu: ${ch}`,
            en: `Strategic Waterway Transited: ${ch}`,
          })
        )
      : coastalWaypointsUsed.length > 0
        ? [
            pickLocaleText({
              tr: `Yüksek çözünürlüklü kıyı/ada deniz koridoru (${coastalWaypointsUsed.map((w) => w.labelTr).join(' → ')}).`,
              en: `High-resolution coastal/island maritime corridor (${coastalWaypointsUsed.map((w) => w.labelTr).join(' → ')}).`,
            }),
          ]
        : [
            pickLocaleText({
              tr: 'Açık deniz koridoru üzerinden kesintisiz su yolu.',
              en: 'Unobstructed open-sea maritime corridor.',
            }),
          ];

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
    networkGapNm: Number(networkGapNm.toFixed(1)),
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
    searoutePassages: engineUsed === 'eurostat-marnet' ? [...passagesHit] : [],
  };
}
