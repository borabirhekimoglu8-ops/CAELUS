/**
 * Hub-and-Spoke aktarma ağı vs Direkt (Point-to-Point) filo ağı tasarımcısı.
 * Saf TypeScript, deterministik, gerçek liman koordinatlarıyla Haversine mesafe hesabı.
 */
import type { MaritimePort } from '../../data/portsRegistry';
import { pickLocaleText } from '../../i18n/activeLocale';

export const HUB_ASSUMPTION_NOTE_TR =
  'Transfer waiting penalty, fuel burn rate, and feeder load factor assumptions belong to the CAELUS network design model; verify against route survey data.';

export interface HubSpokeInput {
  /** Ağa dahil olan tüm limanlar (en az 3 liman; hub bu listeden seçilir). */
  ports: readonly MaritimePort[];
  /** Aktarma merkezi seçilen limanın UN/LOCODE kodu. */
  hubUnlocode: string;
  /** Günlük gemi hizmet penceresi (saat). */
  dailyOperatingHours?: number;
  /** Ortalama servis hızı (deniz mili/saat). */
  speedKnots?: number;
  /** Liman dönüş süresi (dk). */
  turnaroundMinutes?: number;
  /** Aktarma bekleme süresi cezası (dk / aktarma yolcusu). */
  transferPenaltyMinutes?: number;
  /** Saatlik yakıt tüketimi (kg/saat, servis hızında). */
  fuelBurnKgPerHour?: number;
  /** Yakıt fiyatı (€/ton). */
  fuelPriceEurPerTon?: number;
  /** Günlük sefer frekansı (her hat için gidiş-dönüş). */
  dailyFrequencyPerLink?: number;
  /** Liman çifti başına günlük taban talep (yolcu). */
  demandPerPairPax?: number;
  /** Gemi yolcu kapasitesi. */
  vesselPaxCapacity?: number;
}

export interface NetworkLeg {
  id: string;
  from: MaritimePort;
  to: MaritimePort;
  distanceNm: number;
  oneWayHours: number;
  dailyRoundTripNm: number;
  dailyFuelCostEur: number;
  dailyPaxFlow: number;
  loadFactorPct: number;
}

export interface NetworkMetrics {
  linkCount: number;
  dailyTotalNm: number;
  vesselDaysRequired: number;
  dailyFuelCostEur: number;
  avgLoadFactorPct: number;
  avgTravelMinutes: number;
  transferMinutesAvg: number;
}

export interface HubSpokeResult {
  hub: MaritimePort;
  spokes: MaritimePort[];
  portCount: number;
  direct: NetworkMetrics;
  hubSpoke: NetworkMetrics;
  /** Farklar (Hub-Spoke − Direkt) */
  delta: {
    linkCount: number;
    dailyTotalNm: number;
    vesselDaysRequired: number;
    dailyFuelCostEur: number;
    avgLoadFactorPct: number;
    avgTravelMinutes: number;
  };
  legs: NetworkLeg[];
  /** Aktarma merkezi verimlilik özeti */
  fuelSavingPct: number;
  linkReductionPct: number;
}

const EARTH_RADIUS_NM = 3440.065;

export function haversineDistanceNm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  // Kıyı dolaşım faktörü (1.15) ile deniz rotasına yaklaşım
  return Number((2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(h))) * 1.15).toFixed(1));
}

export function evaluateHubSpokeNetwork(input: HubSpokeInput): HubSpokeResult {
  const ports = input.ports.length >= 2 ? input.ports : [];
  if (ports.length < 2) {
    throw new Error(
      pickLocaleText({
        tr: 'Aktarma ağı hesabı için en az 2 liman gerekir.',
        en: 'At least 2 ports are required to evaluate a hub-and-spoke network.',
      })
    );
  }
  const hub = ports.find((p) => p.unlocode === input.hubUnlocode) ?? ports[0];
  const spokes = ports.filter((p) => p.unlocode !== hub.unlocode);
  const n = ports.length;

  const speed = Math.max(8, input.speedKnots ?? 28);
  const turnaroundMin = Math.max(15, input.turnaroundMinutes ?? 35);
  const transferPenaltyMin = Math.max(0, input.transferPenaltyMinutes ?? 35);
  const dailyOpHours = Math.max(6, input.dailyOperatingHours ?? 14);
  const fuelKgHr =
    input.fuelBurnKgPerHour === 0 ? 0 : Math.max(50, input.fuelBurnKgPerHour ?? 760);
  const fuelPrice = Math.max(100, input.fuelPriceEurPerTon ?? 820);
  const freq = Math.max(1, input.dailyFrequencyPerLink ?? 2);
  const demandPerPair = Math.max(10, input.demandPerPairPax ?? 160);
  const capacity =
    input.vesselPaxCapacity === 0 ? 0 : Math.max(50, input.vesselPaxCapacity ?? 449);

  // 1) Direkt (Point-to-Point): tüm n(n-1)/2 çift
  const directPairs: { a: MaritimePort; b: MaritimePort; distNm: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      directPairs.push({
        a: ports[i],
        b: ports[j],
        distNm: haversineDistanceNm(ports[i], ports[j]),
      });
    }
  }
  const directLinks = directPairs.length; // n(n-1)/2
  let directDailyNm = 0;
  let directSeaHours = 0;
  let directTotalCycleHours = 0;
  let directTravelWeighted = 0;
  for (const p of directPairs) {
    const oneWayHr = p.distNm / speed;
    const roundTripNm = p.distNm * 2 * freq;
    directDailyNm += roundTripNm;
    directSeaHours += oneWayHr * 2 * freq;
    directTotalCycleHours += (oneWayHr + turnaroundMin / 60) * 2 * freq;
    directTravelWeighted += oneWayHr * 60;
  }
  const directFuelCost = Math.round((directSeaHours * fuelKgHr / 1000) * fuelPrice);
  const directVesselDays = Number((directTotalCycleHours / dailyOpHours).toFixed(2));
  const directCapPerLink = capacity * 2 * freq;
  const directAvgLoad =
    directCapPerLink > 0
      ? Math.min(100, Number(((demandPerPair / directCapPerLink) * 100).toFixed(1)))
      : 0;
  const directAvgTravelMin = directLinks > 0 ? Math.round(directTravelWeighted / directLinks) : 0;

  // 2) Hub-and-Spoke: n - 1 besleyici hat (hub ↔ her spoke)
  const distToHub = new Map<string, number>();
  for (const s of spokes) {
    distToHub.set(s.unlocode, haversineDistanceNm(hub, s));
  }

  // Her spoke bacağındaki günlük yolcu = (hub↔spoke direkt talebi) + (bu spoke'tan diğer tüm spoke'lara aktarma talebi)
  // Toplam yön-çift sayısı: bir spoke için (n-1) diğer liman → her çift demandPerPair yolcu taşır.
  const paxPerSpokeLeg = demandPerPair * (n - 1);

  const legs: NetworkLeg[] = spokes.map((s) => {
    const distNm = distToHub.get(s.unlocode) ?? 15;
    const oneWayHours = distNm / speed;
    const dailyRoundTripNm = Number((distNm * 2 * freq).toFixed(1));
    const seaHours = oneWayHours * 2 * freq;
    const dailyFuelCostEur = Math.round((seaHours * fuelKgHr / 1000) * fuelPrice);
    const loadFactorPct =
      directCapPerLink > 0
        ? Math.min(100, Number(((paxPerSpokeLeg / directCapPerLink) * 100).toFixed(1)))
        : 0;
    return {
      id: `${hub.unlocode}-${s.unlocode}`,
      from: hub,
      to: s,
      distanceNm: distNm,
      oneWayHours: Number(oneWayHours.toFixed(2)),
      dailyRoundTripNm,
      dailyFuelCostEur,
      dailyPaxFlow: paxPerSpokeLeg,
      loadFactorPct,
    };
  });

  const hsLinks = legs.length; // n - 1
  const hsDailyNm = Number(legs.reduce((s, l) => s + l.dailyRoundTripNm, 0).toFixed(1));
  const hsFuelCost = legs.reduce((s, l) => s + l.dailyFuelCostEur, 0);
  const hsCycleHours = legs.reduce(
    (s, l) => s + (l.distanceNm / speed + turnaroundMin / 60) * 2 * freq,
    0
  );
  const hsVesselDays = Number((hsCycleHours / dailyOpHours).toFixed(2));
  const hsAvgLoad =
    legs.length > 0
      ? Number((legs.reduce((s, l) => s + l.loadFactorPct, 0) / legs.length).toFixed(1))
      : 0;

  // Tüm n(n-1)/2 liman çifti için Hub-and-Spoke ortalama seyahat süresi
  let hsTravelSum = 0;
  let hsTransferSum = 0;
  for (const p of directPairs) {
    if (p.a.unlocode === hub.unlocode || p.b.unlocode === hub.unlocode) {
      const other = p.a.unlocode === hub.unlocode ? p.b : p.a;
      const d = distToHub.get(other.unlocode) ?? p.distNm;
      hsTravelSum += (d / speed) * 60;
    } else {
      const d1 = distToHub.get(p.a.unlocode) ?? 15;
      const d2 = distToHub.get(p.b.unlocode) ?? 15;
      hsTravelSum += ((d1 + d2) / speed) * 60 + transferPenaltyMin;
      hsTransferSum += transferPenaltyMin;
    }
  }
  const hsAvgTravelMin = directLinks > 0 ? Math.round(hsTravelSum / directLinks) : 0;
  const hsAvgTransferMin = directLinks > 0 ? Math.round(hsTransferSum / directLinks) : 0;

  const direct: NetworkMetrics = {
    linkCount: directLinks,
    dailyTotalNm: Number(directDailyNm.toFixed(1)),
    vesselDaysRequired: directVesselDays,
    dailyFuelCostEur: directFuelCost,
    avgLoadFactorPct: directAvgLoad,
    avgTravelMinutes: directAvgTravelMin,
    transferMinutesAvg: 0,
  };
  const hubSpoke: NetworkMetrics = {
    linkCount: hsLinks,
    dailyTotalNm: hsDailyNm,
    vesselDaysRequired: hsVesselDays,
    dailyFuelCostEur: hsFuelCost,
    avgLoadFactorPct: hsAvgLoad,
    avgTravelMinutes: hsAvgTravelMin,
    transferMinutesAvg: hsAvgTransferMin,
  };

  return {
    hub,
    spokes,
    portCount: n,
    direct,
    hubSpoke,
    delta: {
      linkCount: hubSpoke.linkCount - direct.linkCount,
      dailyTotalNm: Number((hubSpoke.dailyTotalNm - direct.dailyTotalNm).toFixed(1)),
      vesselDaysRequired: Number((hubSpoke.vesselDaysRequired - direct.vesselDaysRequired).toFixed(2)),
      dailyFuelCostEur: hubSpoke.dailyFuelCostEur - direct.dailyFuelCostEur,
      avgLoadFactorPct: Number((hubSpoke.avgLoadFactorPct - direct.avgLoadFactorPct).toFixed(1)),
      avgTravelMinutes: hubSpoke.avgTravelMinutes - direct.avgTravelMinutes,
    },
    legs,
    fuelSavingPct:
      direct.dailyFuelCostEur > 0
        ? Number((((direct.dailyFuelCostEur - hubSpoke.dailyFuelCostEur) / direct.dailyFuelCostEur) * 100).toFixed(1))
        : 0,
    linkReductionPct:
      direct.linkCount > 0
        ? Number((((direct.linkCount - hubSpoke.linkCount) / direct.linkCount) * 100).toFixed(1))
        : 0,
  };
}
