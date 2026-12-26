/**
 * CAELUS OS · Dalga 2 · Modül 2 (Neon)
 * Küresel "Boş Hat Keşifçisi" (White-Space Corridor Finder)
 *
 * Seçilen gemi için dünyanın her yerinden incelenmeye değer liman çiftlerini listeler:
 * geminin menzili, limanların bilinen derinlik ve boy sınırı, deniz yolu mesafesi ve seyir süresi.
 *
 * Talep, rakip sayısı ve kazanç için anahtarsız canlı bir kaynak yoktur; bu yüzden burada tahmin
 * edilmez. Rakip yalnızca kasadaki kayıttan sayılır; sefer katkısı yalnızca verilen fiyat, doluluk
 * ve yakıt rakamlarından hesaplanır, biri eksikse `null` kalır.
 */

import { getPortByUnlocode, hasVerifiedPortSize, listPortsWithin, type MaritimePort } from '../data/portsRegistry';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { computeMaritimeSeaRoute, haversineNm, type ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { isNoSeaRoute } from '../routing/noSeaRoute';
import { AEGEAN_COMPETITORS_2026 } from '../commercial/portAgentsAndCompetitors';
import { pickLocaleText } from '../i18n/activeLocale';

export type WhiteSpaceRegionFilter =
  | 'all'
  | 'mediterranean_aegean'
  | 'europe_north_sea'
  | 'asia_pacific'
  | 'americas_africa';

type RegionTag = Exclude<WhiteSpaceRegionFilter, 'all'>;

/** Gemi iki limana da sığıyor mu? Limanın ölçüsü doğrulanmış kayıtta yoksa cevap "unknown" olur. */
export type PortFit = 'verified' | 'unknown';

export interface WhiteSpaceScanInput {
  vessel: VerifiedImoVessel | null;
  /** Açık hattın kalkış limanı; verilirse bu limandan gidilebilecek limanlar da taranır. */
  originUnlocode?: string;
  maxRangeNm?: number;
  minRangeNm?: number;
  regionFilter?: WhiteSpaceRegionFilter;
  fareEur?: number;
  loadFactorPct?: number;
  fuelPriceEurPerTon?: number;
  maxResults?: number;
}

export interface WhiteSpaceCorridorOpportunity {
  id: string;
  corridorCode: string;
  origin: MaritimePort;
  destination: MaritimePort;
  seaRoute: ComputedSeaRoute;
  regionTag: RegionTag;
  distanceNm: number;
  oneWayMinutes: number;
  portFit: PortFit;
  /** Kasada bu hat için kayıtlı rakip sayısı. 0, "rakip yok" değil "kayıt yok" demektir. */
  recordedCompetitors: number;
  competitorStatusTr: string;
  /** Tek yön: yolcu geliri eksi yakıt. Verilen rakamlardan biri eksikse null. */
  tripContributionEur: number | null;
  midpoint: { lat: number; lon: number };
  rationaleTr: string;
}

export interface WhiteSpaceScanReport {
  vesselLabelTr: string;
  /** Null when the ship's particulars do not give it. */
  vesselDraftMeters: number | null;
  vesselLoaMeters: number | null;
  vesselSpeedKnots: number;
  /** Without a service speed no sailing time can be worked out, so nothing is listed. */
  speedKnown: boolean;
  rangeWindowNm: [number, number];
  regionFilter: WhiteSpaceRegionFilter;
  scannedPairsCount: number;
  feasiblePairsCount: number;
  opportunities: WhiteSpaceCorridorOpportunity[];
}

/**
 * Dünyanın her bölgesinden incelenecek liman çiftleri. Yalnızca hangi çiftlere bakılacağını söyler;
 * talep, rakip ya da kazanç iddiası taşımaz.
 */
const WORLD_PAIRS: ReadonlyArray<readonly [string, string]> = [
  // Akdeniz, Ege ve Marmara
  ['ITBRI', 'ALDRZ'], ['MAPTM', 'ESALG'], ['TRSEF', 'GRPTH'], ['TRIZM', 'GRSMI'], ['TRFET', 'GRKGS'],
  ['TRCES', 'GRMYT'], ['TRKUS', 'GRKGS'], ['TRSEF', 'GRSMI'], ['TRBXN', 'GRRHO'], ['GRPIR', 'TRIZM'],
  ['TRIST', 'GRPIR'], ['EGPSD', 'GRPIR'], ['MAPTM', 'GRPIR'],
  // Kuzey Avrupa
  ['GBDVR', 'FRCQF'], ['EETLL', 'FIHEL'], ['NLRTM', 'GBHRW'], ['NLRTM', 'DEHAM'], ['SEHEL', 'DKHLS'],
  // Asya-Pasifik ve Körfez
  ['JPHKT', 'KRPUS'], ['HKHKG', 'MOMFM'], ['SGSIN', 'IDBTM'], ['MYPEN', 'IDBLW'], ['NZWLG', 'NZNSN'], ['AEDXB', 'BHBAH'],
  ['KRPUS', 'JPYOK'], ['CNSHA', 'KRPUS'], ['SGSIN', 'CNSHA'], ['AUMEL', 'AUDPO'],
  // Amerika ve Afrika
  ['USSEA', 'CAVAN'], ['UYMVD', 'ARBUE'], ['USMIA', 'BSNAS'], ['TZDAR', 'KEMBA'], ['PRSJU', 'DOSDQ'],
  ['USNYC', 'PAONX'], ['ZACPT', 'ZAPLZ'], ['USHOU', 'MXVER'],
];

/** Kalkış limanı başına denenecek en çok varış; deniz yolu hesabı arayüzü bekletmesin diye. */
const MAX_FROM_ORIGIN = 6;

/** Kalkış limanından denenecek en çok aday (her biri bir deniz yolu hesabıdır). */
const MAX_TRIED_FROM_ORIGIN = 16;

/** Liman kıyıdan bundan içerideyse (nehir ve iç limanlar) rotanın bir bölümü hesaplanmamış olur. */
const MAX_ASHORE_NM = 10;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Çiftin orta noktasına göre deniz bölgesi. */
function regionOf(lat: number, lon: number): RegionTag {
  if (lon < -25) return lon < -170 ? 'asia_pacific' : 'americas_africa';
  if (lat >= 30 && lat < 47.5 && lon >= -6 && lon < 42) return 'mediterranean_aegean';
  if (lat >= 36 && lon < 42) return 'europe_north_sea';
  if (lat < 30 && lon < 45) return 'americas_africa';
  if (lat < 10 && lon < 60) return 'americas_africa';
  return 'asia_pacific';
}

function defaultRangeForVessel(vessel: VerifiedImoVessel | null): [number, number] {
  if (!vessel) return [12, 320];
  if (vessel.hullType === 'catamaran_hsc') return [10, 220];
  if (vessel.hullType === 'monohull_ropax') return [18, 650];
  return [40, 2600];
}

function countRecordedCompetitors(a: string, b: string): number {
  return AEGEAN_COMPETITORS_2026.filter(
    (c) =>
      (c.originUnlocode === a && c.destUnlocode === b) || (c.originUnlocode === b && c.destUnlocode === a)
  ).length;
}

/** Bölgeleri sırayla gezer; liste tek bir denizde toplanmaz. */
function interleaveByRegion(list: WhiteSpaceCorridorOpportunity[]): WhiteSpaceCorridorOpportunity[] {
  const groups = new Map<RegionTag, WhiteSpaceCorridorOpportunity[]>();
  for (const o of list) groups.set(o.regionTag, [...(groups.get(o.regionTag) ?? []), o]);
  const queues = [...groups.values()];
  const out: WhiteSpaceCorridorOpportunity[] = [];
  for (let i = 0; out.length < list.length; i++) {
    for (const q of queues) if (q[i]) out.push(q[i]);
  }
  return out;
}

/** Seçilen gemi için dünya genelindeki liman çiftlerini tarar; sıralama aynı girdide hep aynıdır. */
export function scanWhiteSpaceCorridors(input: WhiteSpaceScanInput): WhiteSpaceScanReport {
  const vessel = input.vessel;
  const [defaultMin, defaultMax] = defaultRangeForVessel(vessel);
  const minRangeNm = Math.max(5, input.minRangeNm ?? defaultMin);
  const maxRangeNm = Math.max(minRangeNm + 10, input.maxRangeNm ?? defaultMax);
  const regionFilter = input.regionFilter ?? 'all';
  const maxResults = clamp(input.maxResults ?? 8, 1, 20);

  const report: WhiteSpaceScanReport = {
    vesselLabelTr: vessel ? `${vessel.name} (IMO ${vessel.imo})` : 'UNCONFIGURED_NO_VESSEL',
    vesselDraftMeters: vessel && vessel.draftMeters > 0 ? vessel.draftMeters : null,
    vesselLoaMeters: vessel && vessel.loaMeters > 0 ? vessel.loaMeters : null,
    vesselSpeedKnots: vessel?.serviceSpeedKnots ?? 0,
    speedKnown: (vessel?.serviceSpeedKnots ?? 0) > 0,
    rangeWindowNm: [minRangeNm, maxRangeNm],
    regionFilter,
    scannedPairsCount: 0,
    feasiblePairsCount: 0,
    opportunities: [],
  };
  if (!vessel || !(vessel.serviceSpeedKnots > 0)) return report;

  const examine = (origin: MaritimePort, dest: MaritimePort, listed: boolean): WhiteSpaceCorridorOpportunity | null => {
    if (origin.unlocode === dest.unlocode) return null;
    const roughNm = haversineNm([origin.lon, origin.lat], [dest.lon, dest.lat]);
    if (roughNm > maxRangeNm) return null;

    const sized = [origin, dest].filter(
      (p) => hasVerifiedPortSize(p.unlocode) && p.maxDepthMeters !== null && p.maxLoaMeters !== null
    );
    if (
      sized.some(
        (p) => (p.maxDepthMeters ?? 0) < vessel.draftMeters + 0.9 || (p.maxLoaMeters ?? 0) < vessel.loaMeters
      )
    ) {
      return null;
    }
    const shipMeasured = vessel.draftMeters > 0 && vessel.loaMeters > 0;
    const portFit: PortFit = sized.length === 2 && shipMeasured ? 'verified' : 'unknown';

    let seaRoute: ComputedSeaRoute;
    try {
      seaRoute = computeMaritimeSeaRoute(origin, dest, vessel.serviceSpeedKnots, {
        vesselLoaMeters: vessel.loaMeters,
        vesselDraftMeters: vessel.draftMeters,
      });
    } catch (error) {
      // Denizden gidilemeyen çift bir hat fikri değildir.
      if (isNoSeaRoute(error)) return null;
      throw error;
    }
    if (!listed && (seaRoute.networkGapNm ?? 0) > MAX_ASHORE_NM) return null;
    const nm = seaRoute.totalDistanceNm;
    if (nm < minRangeNm || nm > maxRangeNm) return null;
    if (portFit === 'verified' && (seaRoute.minChannelDepthMeters ?? 0) < vessel.draftMeters + 1.0) return null;

    const mid = seaRoute.pathCoords[Math.floor(seaRoute.pathCoords.length / 2)];
    const hours = nm / vessel.serviceSpeedKnots;
    const recordedCompetitors = countRecordedCompetitors(origin.unlocode, dest.unlocode);
    const { fareEur, loadFactorPct, fuelPriceEurPerTon } = input;
    const burn = vessel.fuelBurnKgPerHourAtService;
    const hasFigures = [fareEur, loadFactorPct, fuelPriceEurPerTon, burn, vessel.paxCapacity].every(
      (n) => typeof n === 'number' && n > 0
    );

    return {
      id: `ws-${origin.unlocode}-${dest.unlocode}`,
      corridorCode: `${origin.unlocode}-${dest.unlocode}`,
      origin,
      destination: dest,
      seaRoute,
      regionTag: regionOf((origin.lat + dest.lat) / 2, (origin.lon + dest.lon) / 2),
      distanceNm: Number(nm.toFixed(1)),
      oneWayMinutes: Math.round(hours * 60),
      portFit,
      recordedCompetitors,
      competitorStatusTr:
        recordedCompetitors === 0
          ? pickLocaleText({ tr: 'Rakip durumu bilinmiyor', en: 'Competitors unknown' })
          : pickLocaleText({
              tr: `Kayıtlı ${recordedCompetitors} rakip`,
              en: `${recordedCompetitors} recorded competitor(s)`,
            }),
      tripContributionEur: hasFigures
        ? Math.round(
            vessel.paxCapacity * (loadFactorPct! / 100) * fareEur! - ((hours * burn) / 1000) * fuelPriceEurPerTon!
          )
        : null,
      midpoint: { lat: mid[1], lon: mid[0] },
      rationaleTr:
        portFit === 'verified'
          ? pickLocaleText({
              tr: `Gemi iki limanın kayıtlı derinlik ve boy sınırına uyuyor: ${origin.maxDepthMeters} m ve ${dest.maxDepthMeters} m derinlik.`,
              en: `The ship fits the recorded depth and length limits of both ports: ${origin.maxDepthMeters} m and ${dest.maxDepthMeters} m deep.`,
            })
          : !shipMeasured
          ? pickLocaleText({
              tr: 'Geminin su çekimi ya da boyu bilinmiyor; limanlara uyup uymadığı söylenemez.',
              en: 'The draft or length of the ship is unknown, so fit with the ports cannot be judged.',
            })
          : pickLocaleText({
              tr: 'En az bir limanın derinliği ve boy sınırı bilinmiyor; liman otoritesine sorulmalı.',
              en: 'Depth and length limit of at least one port are unknown; ask the port authority.',
            }),
    };
  };

  const seen = new Set<string>();
  const collect = (pairs: Iterable<readonly [MaritimePort, MaritimePort]>, limit: number, listed: boolean) => {
    const found: WhiteSpaceCorridorOpportunity[] = [];
    for (const [a, b] of pairs) {
      if (found.length >= limit) break;
      const key = [a.unlocode, b.unlocode].sort().join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      const region = regionOf((a.lat + b.lat) / 2, (a.lon + b.lon) / 2);
      if (regionFilter !== 'all' && region !== regionFilter) continue;
      report.scannedPairsCount++;
      const op = examine(a, b, listed);
      if (op) found.push(op);
    }
    // Ölçüsü bilinen limanlar önce, sonra kısa seyir.
    return found.sort(
      (x, y) =>
        Number(y.portFit === 'verified') - Number(x.portFit === 'verified') ||
        x.oneWayMinutes - y.oneWayMinutes ||
        x.corridorCode.localeCompare(y.corridorCode)
    );
  };

  const home = input.originUnlocode ? getPortByUnlocode(input.originUnlocode) : undefined;
  const fromHome = home
    ? collect(
        // Yalnızca yurt dışı limanlar: aynı kıyıdaki komşu limanlar yeni bir hat fikri vermez.
        listPortsWithin(home, minRangeNm, maxRangeNm)
          .filter((p) => p.country !== home.country)
          .slice(0, MAX_TRIED_FROM_ORIGIN)
          .map((p) => [home, p] as const),
        MAX_FROM_ORIGIN,
        false
      )
    : [];
  const world = interleaveByRegion(
    collect(
      WORLD_PAIRS.flatMap(([a, b]) => {
        const o = getPortByUnlocode(a);
        const d = getPortByUnlocode(b);
        return o && d ? [[o, d] as const] : [];
      }),
      WORLD_PAIRS.length,
      true
    )
  );

  // Açık hattın limanı ile dünya listesi sırayla dizilir; biri diğerini ekrandan itmez.
  const merged: WhiteSpaceCorridorOpportunity[] = [];
  for (let i = 0; i < Math.max(fromHome.length, world.length); i++) {
    if (fromHome[i]) merged.push(fromHome[i]);
    if (world[i]) merged.push(world[i]);
  }
  report.feasiblePairsCount = merged.length;
  report.opportunities = merged.slice(0, maxResults);
  return report;
}

/**
 * Önerilen boş deniz koridorlarını haritada katman olarak çizmek için GeoJSON üretir.
 */
export function buildWhiteSpaceCorridorsGeoJson(opportunities: WhiteSpaceCorridorOpportunity[]): {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: {
      corridorCode: string;
      portFit: PortFit;
      recordedCompetitors: number;
      tripContributionEur: number | null;
      distanceNm: number;
    };
    geometry: {
      type: 'LineString';
      coordinates: [number, number][];
    };
  }>;
} {
  return {
    type: 'FeatureCollection',
    features: opportunities.map((op) => ({
      type: 'Feature',
      properties: {
        corridorCode: op.corridorCode,
        portFit: op.portFit,
        recordedCompetitors: op.recordedCompetitors,
        tripContributionEur: op.tripContributionEur,
        distanceNm: op.distanceNm,
      },
      geometry: {
        type: 'LineString',
        coordinates: op.seaRoute.pathCoords,
      },
    })),
  };
}
