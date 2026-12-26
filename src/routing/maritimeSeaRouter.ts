import { DEFAULT_MARNET, PASSAGE_BBOXES, seaRoute, type Passage } from 'searoute-ts';
import 'searoute-ts/eca';
import type { BathymetrySample, GlobalPort, SeaRouteResult } from '../contracts';
import { coastline } from '../domain/coast/coastline';
import { shortLon, type LonLat } from '../domain/coast/landIndex';
import { LandFreeRouter, type LandFreeRoute, type SeaLanes, type Waterway } from '../domain/voyage/landFreeRoute';
import { computeBarrassSquatMeters } from './routeSafetySnapshot';
import { computePortTurningBasinAndDrift } from './sweptPathTurningBasin';
import { pickLocaleText } from '../i18n/activeLocale';
import { tightestLimit } from '../domain/ports/portLimits';
import { haversineNm } from './geoMath';
import { NoSeaRouteError } from './noSeaRoute';

export { haversineNm };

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

let landFreeRouter: LandFreeRouter | null = null;

/** Built on first use, a few tenths of a second. The coastline must have been read: `await readCoastline()`. */
function landFree(): LandFreeRouter {
  landFreeRouter ??= new LandFreeRouter(coastline(), CANALS);
  return landFreeRouter;
}

/**
 * The three canals as the finer Eurostat network draws them (marnet_plus_20km in searoute-ts, EUPL),
 * with the points of the 100 km network they are joined to. The 100 km network's own lines miss the
 * canals by up to 30 miles: its Kiel canal comes out at Flensburg.
 */
const CANAL_LINES: ReadonlyArray<{ name: Passage; water: LonLat[]; from: LonLat[]; to: LonLat[] }> = [
  {
    name: 'suez',
    from: [[34.2525, 27.595], [33.555, 28.145], [32.9275, 29.05875]],
    water: [[32.576, 29.682], [32.5515, 29.944], [32.56, 30.209], [32.303, 30.566], [32.315, 31.125], [32.38375, 31.33875]],
    to: [[32.302422, 31.474844]],
  },
  {
    name: 'panama',
    from: [[-79.934219, 9.565]],
    water: [[-79.922, 9.364375], [-79.863, 9.185], [-79.63, 9.028], [-79.513, 8.8695]],
    to: [[-79.535625, 8.775]],
  },
  {
    name: 'kiel',
    from: [[9.068397, 53.784597]],
    water: [[9.1045, 53.881125], [9.715, 54.324], [10.1745, 54.369625], [10.218484, 54.489812]],
    to: [[10.791522, 54.781478]],
  },
];

/** Dug through land, so the coastline shows no water there; the network's line is followed. */
const CANALS: readonly Waterway[] = CANAL_LINES.map((c) => ({ name: c.name, coordinates: c.water }));

/** The Eurostat 100 km network with the canals above in place of its own. */
const LANES: typeof DEFAULT_MARNET = {
  ...DEFAULT_MARNET,
  features: [
    ...DEFAULT_MARNET.features.filter((f) => !CANAL_LINES.some((c) => c.name === f.properties?.pass)),
    ...CANAL_LINES.flatMap((c) => [
      lane([...c.from, c.water[0]]),
      lane(c.water, c.name),
      lane([c.water[c.water.length - 1], ...c.to]),
    ]),
  ],
};

function lane(coordinates: LonLat[], pass?: Passage): (typeof DEFAULT_MARNET.features)[number] {
  return { type: 'Feature', properties: pass ? { pass } : {}, geometry: { type: 'LineString', coordinates } };
}

/** 21 m wide and closed to most ships; the arrival estimate leaves it out as well. */
const NEVER_USED: readonly Passage[] = ['corinth'];

/** Every point of the Eurostat network, except the two Arctic ways that need ice class. */
const LANE_POINTS: readonly LonLat[] = Array.from(
  new Map(
    LANES.features
      .filter((f) => f.properties?.pass !== 'northwest' && f.properties?.pass !== 'northeast')
      .flatMap((f) => f.geometry.coordinates as LonLat[])
      .map((c) => [c.join(), c] as const)
  ).values()
);

/**
 * True when the line touches land on the real coastline (OpenStreetMap, 100 m to 200 m near the
 * lanes and the ports). The Suez, Panama and Kiel canals count as water.
 */
export function segmentCrossesAnyLand(a: [number, number], b: [number, number]): boolean {
  return landFree().legOnLand(a, b);
}

/**
 * Yüksek Çözünürlüklü Ege / Doğu Akdeniz / Boğazlar Kıyı ve Ada Geçiş Düğümleri.
 * Rota bunların yanından geçiyorsa adları ve boğaz eşikleri sonuca eklenir; rotayı çizen bunlar değildir.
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

/** searoute passages whose area a line goes through, in the order it meets them. */
function passagesAlong(coords: ReadonlyArray<LonLat>): Passage[] {
  const hits: Passage[] = [];
  for (let i = 1; i < coords.length; i++) {
    for (const [name, boxes] of Object.entries(PASSAGE_BBOXES) as Array<[Passage, number[][]]>) {
      if (name === 'babalmandab' || hits.includes(name)) continue;
      if (boxes.some((box) => segmentMeetsBox(coords[i - 1], coords[i], box))) hits.push(name);
    }
  }
  return hits;
}

/** Liang-Barsky: true when any part of the segment lies in the box [west, south, east, north]. */
function segmentMeetsBox(a: LonLat, b: LonLat, box: number[]): boolean {
  // A route written past 180 is compared on the usual -180..180 scale.
  const turn = Math.round((a[0] + b[0]) / 2 / 360) * 360;
  const x = a[0] - turn;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let from = 0;
  let to = 1;
  for (const [p, q] of [[-dx, x - box[0]], [dx, box[2] - x], [-dy, a[1] - box[1]], [dy, box[3] - a[1]]]) {
    if (p === 0 && q < 0) return false;
    if (p < 0) from = Math.max(from, q / p);
    if (p > 0) to = Math.min(to, q / p);
  }
  return from <= to;
}

/** Recorded coastal points the line passes within two miles of. */
function waypointsAlong(coords: ReadonlyArray<LonLat>): SeaWaypoint[] {
  const hits: Array<{ w: SeaWaypoint; at: number }> = [];
  for (const w of HIGH_RES_COASTAL_WAYPOINTS) {
    let near = 2;
    let at = -1;
    coords.forEach((c, i) => {
      const d = haversineNm(c, w.coord);
      if (d < near) [near, at] = [d, i];
    });
    if (at >= 0) hits.push({ w, at });
  }
  return hits.sort((x, y) => x.at - y.at).map((h) => h.w);
}

interface SeaPath {
  coordinates: LonLat[];
  followedLanes: boolean;
  startAshoreNm: number;
  endAshoreNm: number;
}

const SEA_PATH_CACHE = new Map<string, SeaPath | null>();

/** The way over water through all the given points, or null when there is none. */
function findSeaPath(points: ReadonlyArray<LonLat>, vesselDraftMeters: number | undefined, blocked: readonly Passage[]): SeaPath | null {
  const key = `${points.map((p) => p.join()).join(';')}|${Math.round(vesselDraftMeters ?? 0)}|${blocked.join()}`;
  const known = SEA_PATH_CACHE.get(key);
  if (known !== undefined) return known;
  const lanes: SeaLanes = {
    points: LANE_POINTS,
    between(from, to) {
      if (from === to) return [from];
      try {
        const way = seaRoute(from, to, { network: LANES, vesselDraftMeters, restrictions: [...NEVER_USED, ...blocked], appendOriginDestination: false, antimeridian: 'unwrap' });
        return (way.geometry.coordinates as number[][]).map((c) => [c[0], c[1]] as LonLat);
      } catch {
        return null;
      }
    },
  };
  const legs: LandFreeRoute[] = [];
  let start = points[0];
  for (const next of points.slice(1)) {
    const leg = landFree().route(start, next, lanes, blocked.length > 0);
    if (!leg) break;
    legs.push(leg);
    start = leg.coordinates[leg.coordinates.length - 1];
  }
  const path: SeaPath | null =
    legs.length === points.length - 1
      ? {
          coordinates: legs.flatMap((leg, i) => (i === 0 ? leg.coordinates : leg.coordinates.slice(1))),
          followedLanes: legs.some((leg) => leg.followedLanes),
          startAshoreNm: legs[0].startAshoreNm,
          endAshoreNm: legs[legs.length - 1].endAshoreNm,
        }
      : null;
  if (SEA_PATH_CACHE.size > 256) SEA_PATH_CACHE.clear();
  SEA_PATH_CACHE.set(key, path);
  return path;
}

/** The berth is joined to its breakwater exit where water lies between them; otherwise the line stays at sea. */
function withQuays(origin: GlobalPort, path: LonLat[], destination: GlobalPort): LonLat[] {
  const last = path[path.length - 1];
  const start: LonLat = [origin.lon, origin.lat];
  const end: LonLat = [last[0] + shortLon(destination.lon - last[0]), destination.lat];
  const joins = (quay: LonLat, water: LonLat): boolean =>
    haversineNm(quay, water) > 0.01 && haversineNm(quay, water) < 15 && !segmentCrossesAnyLand(quay, water);
  return [...(joins(start, path[0]) ? [start] : []), ...path, ...(joins(end, last) ? [end] : [])];
}

/** Miles by sea between two positions, on the same line the route screens draw; null when there is no way. */
export function seaDistanceNm(from: LonLat, to: LonLat): { distanceNm: number; coordinates: LonLat[] } | null {
  const path = findSeaPath([from, to], undefined, []);
  if (!path) return null;
  const coordinates = densifyPathForFluidAnimation(path.coordinates, 180);
  let nm = 0;
  for (let i = 1; i < coordinates.length; i++) nm += haversineNm(coordinates[i - 1], coordinates[i]);
  return { distanceNm: Number(nm.toFixed(1)), coordinates };
}

/**
 * Sea route between two ports that never touches land on the real coastline. Ocean ways come from the
 * Eurostat Marnet network; near the coast and on short routes the water itself is searched
 * (src/domain/voyage/landFreeRoute.ts).
 *
 * @throws {NoSeaRouteError} when no way over water is found. There is then no distance to show.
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
  const directCrossesLand = segmentCrossesAnyLand(origin.breakwaterExit, destination.breakwaterExit);
  const blockedPassages = options?.blockedPassages ?? [];
  const seaPath = findSeaPath([origin.breakwaterExit, ...viaPoints, destination.breakwaterExit], vesselDraft, blockedPassages);
  if (!seaPath) throw new NoSeaRouteError(origin.unlocode, destination.unlocode);

  const engineUsed: SeaRouteResult['routingEngine'] = seaPath.followedLanes ? 'eurostat-marnet' : 'marnet-coastal-hybrid';
  const denseCoords = densifyPathForFluidAnimation(withQuays(origin, seaPath.coordinates, destination), 180);

  const passagesHit = passagesAlong(denseCoords);
  const coastalWaypointsUsed = waypointsAlong(denseCoords);

  let cumulativeNm = 0;
  const timestamps: number[] = [0];
  for (let i = 1; i < denseCoords.length; i++) {
    const legNm = haversineNm(denseCoords[i - 1], denseCoords[i]);
    cumulativeNm += legNm;
    timestamps.push(Number((timestamps[i - 1] + (legNm / safeSpeed) * 3600).toFixed(1)));
  }

  const detourRatio = Number((cumulativeNm / Math.max(0.5, directHaversineNm)).toFixed(3));
  let routeStatus: RouteSanityStatus = 'OPTIMAL';
  if (viaPoints.length === 0 && blockedPassages.length === 0) {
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
    networkGapNm: Number(Math.max(seaPath.startAshoreNm, seaPath.endAshoreNm).toFixed(1)),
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
    searoutePassages: engineUsed === 'eurostat-marnet' ? passagesHit : [],
  };
}
