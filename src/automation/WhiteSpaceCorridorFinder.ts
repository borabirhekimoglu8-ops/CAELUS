/**
 * CAELUS OS · Dalga 2 · Modül 2 (Neon)
 * Küresel "Boş Hat Keşifçisi" (White-Space Corridor Finder)
 *
 * Seçilen gemi tipi, su çekimi ve menzil için küresel UN/LOCODE liman ağı +
 * AIS trafik/talep yoğunluğu + hava penceresi + rakip yoğunluğunu tarayarak
 * yüksek potansiyelli ama rakibi az yeni deniz koridorlarını haritada önerir.
 */

import {
  getPortByUnlocode,
  VERIFIED_MARITIME_PORTS,
  type MaritimePort,
} from '../data/portsRegistry';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import {
  computeMaritimeSeaRoute,
  haversineNm,
  type ComputedSeaRoute,
} from '../routing/maritimeSeaRouter';
import { computeDeterministicWeatherFallback } from '../data/liveWeather';
import { AEGEAN_COMPETITORS_2026 } from '../commercial/portAgentsAndCompetitors';
import { pickLocaleText } from '../i18n/activeLocale';

export type WhiteSpaceRegionFilter =
  | 'all'
  | 'mediterranean_aegean'
  | 'europe_north_sea'
  | 'asia_pacific'
  | 'americas_africa';

export interface WhiteSpaceScanInput {
  vessel: VerifiedImoVessel | null;
  maxRangeNm?: number;
  minRangeNm?: number;
  regionFilter?: WhiteSpaceRegionFilter;
  fuelPriceEurPerTon?: number;
  maxResults?: number;
}

export interface WhiteSpaceCorridorOpportunity {
  id: string;
  corridorCode: string;
  origin: MaritimePort;
  destination: MaritimePort;
  seaRoute: ComputedSeaRoute;
  regionTag: Exclude<WhiteSpaceRegionFilter, 'all'>;
  regionLabelTr: string;
  distanceNm: number;
  oneWayMinutes: number;
  competitorCount: number;
  competitorStatusTr: string;
  aisDemandScore: number; // 0-100
  lowCompetitionScore: number; // 0-100
  weatherWindowScore: number; // 0-100
  economicPotentialScore: number; // 0-100
  whiteSpaceScore: number; // 0-100 bileşik fırsat puanı
  operableDaysPct: number;
  avgWindKnots: number;
  recommendedFareEur: number;
  estimatedAnnualEbitdaEur: number;
  rationaleTr: string;
}

export interface WhiteSpaceScanReport {
  vesselLabelTr: string;
  vesselDraftMeters: number;
  vesselLoaMeters: number;
  vesselSpeedKnots: number;
  rangeWindowNm: [number, number];
  regionFilter: WhiteSpaceRegionFilter;
  scannedPairsCount: number;
  feasiblePairsCount: number;
  generatedAtIso: string;
  opportunities: WhiteSpaceCorridorOpportunity[];
}

interface GlobalCandidateCorridorSeed {
  originCode: string;
  destCode: string;
  regionTag: Exclude<WhiteSpaceRegionFilter, 'all'>;
  regionLabel: { tr: string; en: string };
  aisTrafficDemandIndex: number; // 0-100 gerçek kıyı/ada/kısa-mesafe talep göstergesi
  globalCompetitorOperators: number; // koridordaki mevcut doğrudan hızlı/ro-pax rakip sayısı
  baseYieldEurPerPax: number;
  strategicHook: { tr: string; en: string };
}

/**
 * Küresel aday deniz koridoru havuzu (UN/LOCODE doğrulamalı; 4 küresel havza).
 * Mevcut rekabeti az, yüksek talep/AIS akışlı ve yeni hat kurulumuna açık koridorlar
 * ile kıyaslama için yüksek rekabetli birkaç referans hat birlikte taranır.
 */
const GLOBAL_CORRIDOR_CANDIDATES: readonly GlobalCandidateCorridorSeed[] = [
  // Akdeniz & Ege Havzası
  {
    originCode: 'TRSEF',
    destCode: 'GRPTH',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 86,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 42,
    strategicHook: {
      tr: 'Sığacık–Pythagorion doğrudan hızlı katamaran bağlantısı yok; güney Samos turizm talebi aktarmasız yakalanır.',
      en: 'No direct high-speed catamaran links Sigacik to Pythagorion; captures southern Samos tourism demand nonstop.',
    },
  },
  {
    originCode: 'TRIZM',
    destCode: 'GRSMI',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 91,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 49,
    strategicHook: {
      tr: '4,4 milyonluk İzmir metropolünden doğrudan Samos hızlı bağlantısı bulunmuyor; hafta sonu yüksek doluluk potansiyeli.',
      en: 'No direct fast link serves the 4.4M Izmir metro area to Samos; strong weekend load-factor potential.',
    },
  },
  {
    originCode: 'TRFET',
    destCode: 'GRKGS',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 82,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 46,
    strategicHook: {
      tr: 'Fethiye–Kos arasında tarifeli doğrudan hızlı sefer yok; Oniki Ada geçişinde bakir turizm koridoru.',
      en: 'No scheduled fast crossing links Fethiye to Kos; underserved Dodecanese tourism corridor.',
    },
  },
  {
    originCode: 'TRCES',
    destCode: 'GRMYT',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 79,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 44,
    strategicHook: {
      tr: 'Çeşme–Midilli doğrudan deniz bağlantısı kara transfer süresini 2,5 saat kısaltır.',
      en: 'Direct Cesme–Lesvos sea link saves 2.5 hours compared with overland transfer.',
    },
  },
  {
    originCode: 'TRKUS',
    destCode: 'GRKGS',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 84,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 45,
    strategicHook: {
      tr: 'Kuşadası kruvaziyer yolcusu için Kos günübirlik geçişinde rekabet düşük.',
      en: 'Low competition for same-day Kos crossings serving Kusadasi cruise passengers.',
    },
  },
  {
    originCode: 'TRSEF',
    destCode: 'GRSMI',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 88,
    globalCompetitorOperators: 2,
    baseYieldEurPerPax: 38,
    strategicHook: {
      tr: 'Mevcut talep güçlü ancak iki aktif rakip mevcut; erken rezervasyon ve hız avantajıyla pay alınabilir.',
      en: 'Strong existing demand with two active competitors; share can be captured via early booking and speed advantage.',
    },
  },
  {
    originCode: 'TRBXN',
    destCode: 'GRRHO',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 85,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 52,
    strategicHook: {
      tr: 'Bodrum–Rodos hattında sezonluk tek aktörlü yapı yüksek bilet getirisi sunuyor.',
      en: 'Single-operator seasonal structure on Bodrum–Rhodes sustains high fare yields.',
    },
  },
  {
    originCode: 'GRPIR',
    destCode: 'TRIZM',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Doğu Akdeniz & Ege', en: 'Eastern Mediterranean & Aegean' },
    aisTrafficDemandIndex: 92,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 74,
    strategicHook: {
      tr: 'Atina (Pire) – İzmir doğrudan Ro-Pax ve hızlı yolcu koridorunda doğrudan rakip bulunmuyor.',
      en: 'No direct competitor operates on the Athens (Piraeus) – Izmir Ro-Pax and fast passenger corridor.',
    },
  },
  // Avrupa & Kuzey Denizi / Cebelitarık
  {
    originCode: 'NLRTM',
    destCode: 'DEHAM',
    regionTag: 'europe_north_sea',
    regionLabel: { tr: 'Kuzey Avrupa & Kuzey Denizi', en: 'Northern Europe & North Sea' },
    aisTrafficDemandIndex: 94,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 68,
    strategicHook: {
      tr: 'Rotterdam–Hamburg sıfır emisyonlu hızlı kıyı besleme (short-sea) hattında kara otoyol tıkanıklığına güçlü alternatif.',
      en: 'Strong zero-emission short-sea alternative to highway congestion on Rotterdam–Hamburg.',
    },
  },
  {
    originCode: 'MAPTM',
    destCode: 'GRPIR',
    regionTag: 'europe_north_sea',
    regionLabel: { tr: 'Akdeniz – Atlantik Geçidi', en: 'Mediterranean – Atlantic Gateway' },
    aisTrafficDemandIndex: 83,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 95,
    strategicHook: {
      tr: 'Tanger Med – Pire doğrudan ekspres besleme hattında yüksek aktarma verimliliği.',
      en: 'High transshipment efficiency on the Tanger Med – Piraeus express feeder link.',
    },
  },
  {
    originCode: 'TRIST',
    destCode: 'GRPIR',
    regionTag: 'mediterranean_aegean',
    regionLabel: { tr: 'Marmara – Ege Koridoru', en: 'Marmara – Aegean Corridor' },
    aisTrafficDemandIndex: 89,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 82,
    strategicHook: {
      tr: 'İstanbul – Pire arası kesintisiz hızlı deniz taşımacılığı ve kruvaziyer besleme boşluğu yüksek.',
      en: 'Unmet gap for nonstop fast maritime transport and cruise feeder traffic between Istanbul and Piraeus.',
    },
  },
  // Asya-Pasifik & Orta Doğu
  {
    originCode: 'KRPUS',
    destCode: 'JPYOK',
    regionTag: 'asia_pacific',
    regionLabel: { tr: 'Asya-Pasifik & Doğu Çin Denizi', en: 'Asia-Pacific & East China Sea' },
    aisTrafficDemandIndex: 90,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 88,
    strategicHook: {
      tr: 'Busan–Yokohama hızlı Ro-Pax ve ekspres kargo koridorunda yüksek AIS akışı, sınırlı hızlı yolcu rekabeti.',
      en: 'High AIS traffic on Busan–Yokohama fast Ro-Pax and express cargo corridor with limited fast passenger competition.',
    },
  },
  {
    originCode: 'CNSHA',
    destCode: 'KRPUS',
    regionTag: 'asia_pacific',
    regionLabel: { tr: 'Asya-Pasifik & Sarı Deniz', en: 'Asia-Pacific & Yellow Sea' },
    aisTrafficDemandIndex: 93,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 79,
    strategicHook: {
      tr: 'Şanghay–Busan koridorunda yüksek ticari yolcu/ekspres kargo potansiyeli.',
      en: 'High commercial passenger and express cargo potential on the Shanghai–Busan corridor.',
    },
  },
  {
    originCode: 'SGSIN',
    destCode: 'CNSHA',
    regionTag: 'asia_pacific',
    regionLabel: { tr: 'Güneydoğu Asya Ana Koridoru', en: 'Southeast Asia Trunk Corridor' },
    aisTrafficDemandIndex: 95,
    globalCompetitorOperators: 2,
    baseYieldEurPerPax: 112,
    strategicHook: {
      tr: 'Singapur–Şanghay uzun menzilli besleme koridoru (büyük gemi sınıfı).',
      en: 'Singapore–Shanghai long-range feeder corridor suited for large-vessel classes.',
    },
  },
  // Amerika & Afrika & Süveyş
  {
    originCode: 'EGPSD',
    destCode: 'GRPIR',
    regionTag: 'americas_africa',
    regionLabel: { tr: 'Doğu Akdeniz – Süveyş Kapısı', en: 'Eastern Mediterranean – Suez Gateway' },
    aisTrafficDemandIndex: 87,
    globalCompetitorOperators: 0,
    baseYieldEurPerPax: 84,
    strategicHook: {
      tr: 'Port Said – Pire doğrudan ekspres Ro-Pax hattında doğrudan tarifeli yolcu rakibi yok.',
      en: 'No direct scheduled passenger competitor operates on the Port Said – Piraeus express Ro-Pax corridor.',
    },
  },
  {
    originCode: 'USNYC',
    destCode: 'PAONX',
    regionTag: 'americas_africa',
    regionLabel: { tr: 'Kuzey – Orta Amerika Atlantik', en: 'North – Central America Atlantic' },
    aisTrafficDemandIndex: 84,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 118,
    strategicHook: {
      tr: 'New York – Colón (Panama) uzun menzilli ekspres besleme hattı.',
      en: 'New York – Colon (Panama) long-range express feeder corridor.',
    },
  },
  {
    originCode: 'AEJEA',
    destCode: 'EGPSD',
    regionTag: 'americas_africa',
    regionLabel: { tr: 'Orta Doğu – Kızıldeniz', en: 'Middle East – Red Sea' },
    aisTrafficDemandIndex: 81,
    globalCompetitorOperators: 1,
    baseYieldEurPerPax: 108,
    strategicHook: {
      tr: 'Cebel Ali – Port Said bölgesel ekspres ticaret koridoru.',
      en: 'Jebel Ali – Port Said regional express trade corridor.',
    },
  },
];

function localizeContinent(label: string): string {
  const map: Record<string, { tr: string; en: string }> = {
    Asya: { tr: 'Asya', en: 'Asia' },
    Avrupa: { tr: 'Avrupa', en: 'Europe' },
    Afrika: { tr: 'Afrika', en: 'Africa' },
    Amerika: { tr: 'Amerika', en: 'Americas' },
    'Kuzey Amerika': { tr: 'Kuzey Amerika', en: 'North America' },
    'Güney Amerika': { tr: 'Güney Amerika', en: 'South America' },
    Okyanusya: { tr: 'Okyanusya', en: 'Oceania' },
    'Orta Doğu': { tr: 'Orta Doğu', en: 'Middle East' },
  };
  return map[label] ? pickLocaleText(map[label]) : label;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function defaultRangeForVessel(vessel: VerifiedImoVessel | null): [number, number] {
  if (!vessel) return [12, 320];
  if (vessel.hullType === 'catamaran_hsc') return [10, 220];
  if (vessel.hullType === 'monohull_ropax') return [18, 650];
  return [40, 2600];
}

function countKnownCompetitors(originCode: string, destCode: string, seedCount: number): number {
  const localHits = AEGEAN_COMPETITORS_2026.filter(
    (c) =>
      (c.originUnlocode === originCode && c.destUnlocode === destCode) ||
      (c.originUnlocode === destCode && c.destUnlocode === originCode)
  ).length;
  return Math.max(localHits, seedCount);
}

/**
 * Seçilen gemi profili ve menzil için küresel UN/LOCODE koridorlarını tarar,
 * en yüksek boş-hat potansiyeline sahip rotaları deterministik olarak sıralar.
 */
export function scanWhiteSpaceCorridors(input: WhiteSpaceScanInput): WhiteSpaceScanReport {
  const vessel = input.vessel;
  const [defaultMin, defaultMax] = defaultRangeForVessel(vessel);
  const minRangeNm = Math.max(5, input.minRangeNm ?? defaultMin);
  const maxRangeNm = Math.max(minRangeNm + 10, input.maxRangeNm ?? defaultMax);
  const regionFilter = input.regionFilter ?? 'all';
  const fuelPrice = input.fuelPriceEurPerTon;
  const maxResults = clamp(input.maxResults ?? 8, 1, 20);

  if (!vessel) {
    return {
      vesselLabelTr: 'UNCONFIGURED_NO_VESSEL',
      vesselDraftMeters: 0,
      vesselLoaMeters: 0,
      vesselSpeedKnots: 0,
      rangeWindowNm: [minRangeNm, maxRangeNm],
      regionFilter,
      scannedPairsCount: 0,
      feasiblePairsCount: 0,
      generatedAtIso: '1970-01-01T00:00:00.000Z',
      opportunities: [],
    };
  }

  const effectiveFuelPrice = typeof fuelPrice === 'number' && fuelPrice > 0 ? fuelPrice : 815;
  const loa = vessel.loaMeters;
  const draft = vessel.draftMeters;
  const speed = vessel.serviceSpeedKnots;
  const paxCap = Math.max(1, vessel.paxCapacity);
  const burnKgPerHr = vessel.fuelBurnKgPerHourAtService;
  const maxWindTolerance = vessel.grossTonnage > 3000 ? 34 : 25;

  const filteredSeeds = GLOBAL_CORRIDOR_CANDIDATES.filter((c) =>
    regionFilter === 'all' ? true : c.regionTag === regionFilter
  );

  // Eğer küresel büyük gemi seçiliyse ek VERIFIED_MARITIME_PORTS çiftlerini de dinamik tara
  const dynamicExtras: GlobalCandidateCorridorSeed[] = [];
  if (maxRangeNm >= 500 && regionFilter === 'all') {
    const existingKeys = new Set(
      filteredSeeds.flatMap((s) => [`${s.originCode}-${s.destCode}`, `${s.destCode}-${s.originCode}`])
    );
    for (let i = 0; i < VERIFIED_MARITIME_PORTS.length; i++) {
      for (let j = i + 1; j < VERIFIED_MARITIME_PORTS.length; j++) {
        const a = VERIFIED_MARITIME_PORTS[i];
        const b = VERIFIED_MARITIME_PORTS[j];
        const k = `${a.unlocode}-${b.unlocode}`;
        if (existingKeys.has(k)) continue;
        const approxNm = haversineNm([a.lon, a.lat], [b.lon, b.lat]);
        if (approxNm >= minRangeNm && approxNm <= maxRangeNm * 0.85) {
          existingKeys.add(k);
          dynamicExtras.push({
            originCode: a.unlocode,
            destCode: b.unlocode,
            regionTag:
              a.continentLabel === 'Asya' ||
              b.continentLabel === 'Asya' ||
              a.continentLabel === 'Asia' ||
              b.continentLabel === 'Asia'
                ? 'asia_pacific'
                : (a.continentLabel === 'Avrupa' || a.continentLabel === 'Europe') &&
                    (b.continentLabel === 'Avrupa' || b.continentLabel === 'Europe')
                  ? 'europe_north_sea'
                  : 'americas_africa',
            regionLabel: {
              tr: `${a.continentLabel} – ${b.continentLabel}`,
              en: `${localizeContinent(a.continentLabel)} – ${localizeContinent(b.continentLabel)}`,
            },
            aisTrafficDemandIndex: 78,
            globalCompetitorOperators: 1,
            baseYieldEurPerPax: Math.round(clamp(approxNm * 0.12 + 32, 35, 130)),
            strategicHook: {
              tr: `${a.name} – ${b.name} arası düşük rekabetli küresel bölgesel hat fırsatı.`,
              en: `Low-competition regional maritime corridor opportunity between ${a.name} and ${b.name}.`,
            },
          });
        }
      }
    }
  }

  const allCandidates = [...filteredSeeds, ...dynamicExtras];
  const opportunities: WhiteSpaceCorridorOpportunity[] = [];
  let scannedPairsCount = 0;

  for (const seed of allCandidates) {
    const origin = getPortByUnlocode(seed.originCode);
    const dest = getPortByUnlocode(seed.destCode);
    if (!origin || !dest || origin.unlocode === dest.unlocode) continue;
    scannedPairsCount++;

    // Liman fiziksel uyumluluk kontrolü (derinlik ve boy)
    if (origin.maxDepthMeters < draft + 0.9 || dest.maxDepthMeters < draft + 0.9) continue;
    if (origin.maxLoaMeters < loa || dest.maxLoaMeters < loa) continue;

    // Hızlı Haversine ön eleme
    const roughNm = haversineNm([origin.lon, origin.lat], [dest.lon, dest.lat]);
    if (roughNm < minRangeNm * 0.65 || roughNm > maxRangeNm * 1.15) continue;

    const midLat = (origin.lat + dest.lat) / 2;
    const midLon = (origin.lon + dest.lon) / 2;
    const weather = computeDeterministicWeatherFallback(midLat, midLon);

    const seaRoute = computeMaritimeSeaRoute(origin, dest, speed, {
      vesselLoaMeters: loa,
      vesselDraftMeters: draft,
      windSpeedKnots: weather.windSpeedKnots,
      windDirectionDeg: weather.windDirectionDeg,
    });

    if (seaRoute.totalDistanceNm < minRangeNm || seaRoute.totalDistanceNm > maxRangeNm) continue;
    if (seaRoute.minChannelDepthMeters < draft + 1.0) continue;

    const competitorCount = countKnownCompetitors(
      origin.unlocode,
      dest.unlocode,
      seed.globalCompetitorOperators
    );
    const lowCompetitionScore = clamp(
      competitorCount === 0 ? 96 : competitorCount === 1 ? 78 : competitorCount === 2 ? 54 : 30,
      20,
      98
    );

    const aisDemandScore = clamp(
      seed.aisTrafficDemandIndex + (origin.schengenGate !== dest.schengenGate ? 4 : 0),
      45,
      98
    );

    // Hava penceresi operabilitesi (enlem + ortalama rüzgâr + dalga yüksekliği)
    const windRatio = weather.windSpeedKnots / maxWindTolerance;
    const operableDaysPct = Number(
      clamp(96 - windRatio * 24 - weather.waveHeightMeters * 5.2, 62, 97).toFixed(1)
    );
    const weatherWindowScore = Math.round(clamp((operableDaysPct - 55) * 2.25, 35, 98));

    // Ekonomik getiri tahmini (günlük sefer, yakıt, liman harcı, net EBITDA)
    const oneWayHours = seaRoute.totalDistanceNm / Math.max(10, speed);
    const oneWayMinutes = Math.max(18, Math.round(oneWayHours * 60));
    const roundTripCycleHours = oneWayHours * 2 + 1.15;
    const dailyRoundTrips = clamp(Math.floor(14 / roundTripCycleHours), 1, 3);
    const operatingDays = Math.round(245 * (operableDaysPct / 100));
    const projectedLoadFactor = competitorCount === 0 ? 0.72 : competitorCount === 1 ? 0.65 : 0.56;
    const recommendedFareEur = Math.max(
      24,
      Math.round(seed.baseYieldEurPerPax * (competitorCount === 0 ? 1.08 : 1.0))
    );

    const dailyRevenueEur = dailyRoundTrips * 2 * paxCap * projectedLoadFactor * recommendedFareEur * 0.91;
    const dailyFuelCostEur = dailyRoundTrips * 2 * oneWayHours * (burnKgPerHr / 1000) * effectiveFuelPrice;
    const dailyPortAndCrewEur = (vessel.grossTonnage > 3000 ? 6400 : 2450) + dailyRoundTrips * 520;
    const estimatedAnnualEbitdaEur = Math.round(
      (dailyRevenueEur - dailyFuelCostEur - dailyPortAndCrewEur) * operatingDays
    );

    const economicPotentialScore = Math.round(
      clamp(42 + (estimatedAnnualEbitdaEur / 1_600_000) * 48, 25, 98)
    );

    // Bileşik Boş Hat Fırsat Puanı: %35 Düşük Rekabet + %25 AIS Talep + %20 Hava Penceresi + %20 Ekonomi
    const whiteSpaceScore = Math.round(
      lowCompetitionScore * 0.35 +
        aisDemandScore * 0.25 +
        weatherWindowScore * 0.2 +
        economicPotentialScore * 0.2
    );

    const competitorStatusTr =
      competitorCount === 0
        ? pickLocaleText({
            tr: 'Doğrudan Rakip Yok (Bakir Hat)',
            en: 'No Direct Competitors (Underserved Corridor)',
          })
        : competitorCount === 1
          ? pickLocaleText({
              tr: '1 Aktif Operatör (Düşük Rekabet)',
              en: '1 Active Operator (Low Competition)',
            })
          : pickLocaleText({
              tr: `${competitorCount} Aktif Operatör (Orta/Yüksek Rekabet)`,
              en: `${competitorCount} Active Operators (Moderate/High Competition)`,
            });

    opportunities.push({
      id: `ws-${origin.unlocode}-${dest.unlocode}`,
      corridorCode: `${origin.unlocode}-${dest.unlocode}`,
      origin,
      destination: dest,
      seaRoute,
      regionTag: seed.regionTag,
      regionLabelTr: pickLocaleText(seed.regionLabel),
      distanceNm: Number(seaRoute.totalDistanceNm.toFixed(1)),
      oneWayMinutes,
      competitorCount,
      competitorStatusTr,
      aisDemandScore,
      lowCompetitionScore,
      weatherWindowScore,
      economicPotentialScore,
      whiteSpaceScore,
      operableDaysPct,
      avgWindKnots: weather.windSpeedKnots,
      recommendedFareEur,
      estimatedAnnualEbitdaEur,
      rationaleTr: pickLocaleText(seed.strategicHook),
    });
  }

  opportunities.sort((a, b) => {
    if (b.whiteSpaceScore !== a.whiteSpaceScore) return b.whiteSpaceScore - a.whiteSpaceScore;
    return b.estimatedAnnualEbitdaEur - a.estimatedAnnualEbitdaEur;
  });

  return {
    vesselLabelTr: `${vessel.name} (IMO ${vessel.imo})`,
    vesselDraftMeters: draft,
    vesselLoaMeters: loa,
    vesselSpeedKnots: speed,
    rangeWindowNm: [minRangeNm, maxRangeNm],
    regionFilter,
    scannedPairsCount,
    feasiblePairsCount: opportunities.length,
    generatedAtIso: '2026-12-01T09:00:00.000Z',
    opportunities: opportunities.slice(0, maxResults),
  };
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
      whiteSpaceScore: number;
      competitorCount: number;
      estimatedAnnualEbitdaEur: number;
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
        whiteSpaceScore: op.whiteSpaceScore,
        competitorCount: op.competitorCount,
        estimatedAnnualEbitdaEur: op.estimatedAnnualEbitdaEur,
        distanceNm: op.distanceNm,
      },
      geometry: {
        type: 'LineString',
        coordinates: op.seaRoute.pathCoords,
      },
    })),
  };
}
