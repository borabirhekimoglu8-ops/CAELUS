import type { GlobalPort } from '../../contracts';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';

/**
 * Kriz / alternatif liman skorlama — saf, deterministik.
 *
 * Konum (P): planlanan rotanın üzerinde, kalkış → varış arasında doğrusal enterpolasyonla bulunan nokta.
 * Ek mesafe = (P → alternatif) − (P → planlanan varış)   [kuş uçuşu / büyük daire; kara geçişi denetlenmez]
 * Ek süre   = Ek mesafe / etkin hız  (fırtınada etkin hız = hız × fırtına hız çarpanı)
 * Ek yakıt  = Ek mesafe / hız × saatlik yakıt tüketimi;  maliyet = kg/1000 × €/ton
 */

export type CrisisType = 'storm' | 'strike' | 'closure' | 'bunkering';

export const CRISIS_LABELS_TR: Record<CrisisType, string> = {
  get storm() {
    return pickLocaleText({ tr: 'Fırtına', en: 'Storm', el: 'Καταιγίδα', fr: 'Tempête' });
  },
  get strike() {
    return pickLocaleText({ tr: 'Grev', en: 'Strike', el: 'Απεργία', fr: 'Grève' });
  },
  get closure() {
    return pickLocaleText({ tr: 'Liman kapanışı', en: 'Port closure', el: 'Κλείσιμο λιμένα', fr: 'Fermeture portuaire' });
  },
  get bunkering() {
    return pickLocaleText({ tr: 'Yakıt ikmali', en: 'Bunkering', el: 'Ανεφοδιασμός καυσίμων', fr: 'Soutage' });
  },
};

const EARTH_RADIUS_NM = 6371008.8 / 1852;

export function haversineNmLL(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))));
}

export function positionAlong(
  origin: { lat: number; lon: number },
  destination: { lat: number; lon: number },
  fractionPct: number
): { lat: number; lon: number } {
  const f = Math.max(0, Math.min(100, fractionPct)) / 100;
  return {
    lat: origin.lat + (destination.lat - origin.lat) * f,
    lon: origin.lon + (destination.lon - origin.lon) * f,
  };
}

export interface DiversionInput {
  crisis: CrisisType;
  /** Krizden etkilenen liman (UN/LOCODE); aday listeden çıkarılır. */
  affectedUnlocode: string | null;
  position: { lat: number; lon: number };
  plannedDestination: { lat: number; lon: number };
  vessel: { loaMeters: number; draftMeters: number; fuelBurnKgPerHourAtService: number };
  ukcMeters: number;
  speedKnots: number;
  /** Fırtınada hız çarpanı (0–1). */
  stormSpeedFactor: number;
  fuelPriceEurPerTon: number;
  requireCustoms24h: boolean;
  requireSchengenGate: boolean;
  /** Azami sapma menzili (NM): konumdan alternatif limana. */
  maxRangeNm: number;
  /** Yalnızca 'bunkering': kalan yakıt (ton). */
  remainingFuelTon: number;
  /** Yalnızca 'bunkering': varışta tutulacak yakıt payı (%). */
  fuelReservePct: number;
  ports: readonly GlobalPort[];
}

export interface ScoreParts {
  distance: number;
  depth: number;
  size: number;
  customs: number;
  total: number;
}

export interface CandidatePort {
  port: GlobalPort;
  distanceFromPositionNm: number;
  extraNm: number;
  extraMin: number;
  extraFuelKg: number;
  extraFuelEur: number;
  requiredDepthM: number;
  depthMarginM: number;
  loaMarginM: number;
  score: ScoreParts;
}

export interface EliminatedPort {
  port: GlobalPort;
  distanceFromPositionNm: number;
  reasonsTr: string[];
}

export interface DiversionResult {
  input: DiversionInput;
  requiredDepthM: number;
  plannedRemainingNm: number;
  ranked: CandidatePort[];
  eliminated: EliminatedPort[];
}

export const SCORE_WEIGHTS = { distance: 60, depth: 15, size: 15, customs: 10 } as const;

const f1 = (x: number) =>
  x.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f2 = (x: number) =>
  x.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function scoreCandidate(args: {
  distanceNm: number;
  maxRangeNm: number;
  depthMarginM: number;
  requiredDepthM: number;
  loaMarginM: number;
  loaMeters: number;
  customs24h: boolean | null;
}): ScoreParts {
  const distance = SCORE_WEIGHTS.distance * Math.max(0, 1 - args.distanceNm / Math.max(1, args.maxRangeNm));
  const depth = SCORE_WEIGHTS.depth * Math.min(1, Math.max(0, args.depthMarginM / Math.max(0.1, args.requiredDepthM)));
  const size = SCORE_WEIGHTS.size * Math.min(1, Math.max(0, args.loaMarginM / Math.max(1, args.loaMeters)));
  const customs = args.customs24h ? SCORE_WEIGHTS.customs : 0;
  return { distance, depth, size, customs, total: distance + depth + size + customs };
}

export function evaluateDiversion(input: DiversionInput): DiversionResult {
  const requiredDepth = input.vessel.draftMeters + input.ukcMeters;
  const plannedRemainingNm = haversineNmLL(input.position, input.plannedDestination);
  const effSpeed = Math.max(
    1,
    input.crisis === 'storm' ? input.speedKnots * Math.max(0.1, input.stormSpeedFactor) : input.speedKnots
  );
  const speed = Math.max(1, input.speedKnots);

  const ranked: CandidatePort[] = [];
  const eliminated: EliminatedPort[] = [];

  const sorted = input.ports.slice().sort((a, b) => a.unlocode.localeCompare(b.unlocode));
  for (const port of sorted) {
    const dist = haversineNmLL(input.position, port);
    const reasons: string[] = [];
    if (input.affectedUnlocode && port.unlocode === input.affectedUnlocode) {
      reasons.push(
        pickLocaleText({
          tr: `Kriz yaşanan liman (${CRISIS_LABELS_TR[input.crisis]})`,
          en: `Crisis-affected port (${CRISIS_LABELS_TR[input.crisis]})`,
        })
      );
    }
    if (port.maxDepthMeters === null) {
      reasons.push(pickLocaleText({ tr: 'Liman derinliği bilinmiyor', en: 'Port depth unknown' }));
    } else if (port.maxDepthMeters < requiredDepth) {
      reasons.push(
        pickLocaleText({
          tr: `Derinlik yetersiz: ${f1(port.maxDepthMeters)} m < gerekli ${f2(requiredDepth)} m (draft ${f2(input.vessel.draftMeters)} + emniyet payı ${f2(input.ukcMeters)})`,
          en: `Insufficient depth: ${f1(port.maxDepthMeters)} m < required ${f2(requiredDepth)} m (draft ${f2(input.vessel.draftMeters)} + UKC ${f2(input.ukcMeters)})`,
        })
      );
    }
    if (port.maxLoaMeters === null) {
      reasons.push(pickLocaleText({ tr: 'Liman boy sınırı bilinmiyor', en: 'Port length limit unknown' }));
    } else if (port.maxLoaMeters < input.vessel.loaMeters) {
      reasons.push(
        pickLocaleText({
          tr: `Azami gemi boyu yetersiz: ${f1(port.maxLoaMeters)} m < ${f1(input.vessel.loaMeters)} m`,
          en: `Insufficient max LOA: ${f1(port.maxLoaMeters)} m < ${f1(input.vessel.loaMeters)} m`,
        })
      );
    }
    if (input.requireCustoms24h && !port.customs24h) {
      reasons.push(
        port.customs24h === null
          ? pickLocaleText({ tr: 'Gümrük saatleri bilinmiyor', en: 'Customs hours unknown' })
          : pickLocaleText({
          tr: 'Gümrük 24 saat hizmet vermiyor',
          en: 'No 24-hour customs service',
        })
      );
    }
    if (input.requireSchengenGate && !port.schengenGate) {
      reasons.push(
        pickLocaleText({
          tr: 'Schengen kapısı değil',
          en: 'Not a Schengen border gate',
        })
      );
    }
    if (dist > input.maxRangeNm) {
      reasons.push(
        pickLocaleText({
          tr: `Menzil dışı: ${f1(dist)} NM > ${f1(input.maxRangeNm)} NM`,
          en: `Out of range: ${f1(dist)} NM > ${f1(input.maxRangeNm)} NM`,
        })
      );
    }
    if (input.crisis === 'bunkering') {
      const needTon = ((dist / speed) * input.vessel.fuelBurnKgPerHourAtService) / 1000;
      const usable = (input.remainingFuelTon * (100 - Math.max(0, Math.min(100, input.fuelReservePct)))) / 100;
      if (needTon > usable) {
        reasons.push(
          pickLocaleText({
            tr: `Yakıt yetmez: ${f2(needTon)} ton gerekli > kullanılabilir ${f2(usable)} ton (kalan ${f2(input.remainingFuelTon)} ton, %${f1(input.fuelReservePct)} yedek)`,
            en: `Insufficient bunkers: ${f2(needTon)} t needed > usable ${f2(usable)} t (remaining ${f2(input.remainingFuelTon)} t, ${f1(input.fuelReservePct)}% reserve)`,
          })
        );
      }
    }
    if (reasons.length > 0 || port.maxDepthMeters === null || port.maxLoaMeters === null) {
      eliminated.push({ port, distanceFromPositionNm: dist, reasonsTr: reasons });
      continue;
    }
    const extraNm = dist - plannedRemainingNm;
    const depthMargin = port.maxDepthMeters - requiredDepth;
    const loaMargin = port.maxLoaMeters - input.vessel.loaMeters;
    const extraFuelKg = (extraNm / speed) * input.vessel.fuelBurnKgPerHourAtService;
    ranked.push({
      port,
      distanceFromPositionNm: dist,
      extraNm,
      extraMin: (extraNm / effSpeed) * 60,
      extraFuelKg,
      extraFuelEur: (extraFuelKg / 1000) * input.fuelPriceEurPerTon,
      requiredDepthM: requiredDepth,
      depthMarginM: depthMargin,
      loaMarginM: loaMargin,
      score: scoreCandidate({
        distanceNm: dist,
        maxRangeNm: input.maxRangeNm,
        depthMarginM: depthMargin,
        requiredDepthM: requiredDepth,
        loaMarginM: loaMargin,
        loaMeters: input.vessel.loaMeters,
        customs24h: port.customs24h,
      }),
    });
  }
  ranked.sort((a, b) => b.score.total - a.score.total || a.port.unlocode.localeCompare(b.port.unlocode));
  eliminated.sort((a, b) => a.distanceFromPositionNm - b.distanceFromPositionNm || a.port.unlocode.localeCompare(b.port.unlocode));
  return { input, requiredDepthM: requiredDepth, plannedRemainingNm, ranked, eliminated };
}
