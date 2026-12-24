/**
 * CAELUS OS — Birleşik Finansal, EMSR-b, Fiziksel SFOC Yakıt, EU ETS & M/M/c Kuyruk Motoru
 * (`Single Source of Truth`: Fiyatlandırma, What-If ve Yönetici Raporu tek saf fonksiyondan beslenir)
 *
 * Kilitli Matematiksel Değişmezler:
 *   1. `fareBasisMode === 'BASE_FLOOR'` ("Taban Bilet") iken tüm kademe çarpanları >= 1.0 ve
 *      `avgTicketCents >= baseFareCents` (`avgTicketEur >= baseFareEur`).
 *   2. Tüm parasal büyüklükler IEEE-754 kaymasını önlemek için tamsayı sent (`integer cents`) ile yürütülür:
 *        • `annualEbitdaCents === annualNetRevenueCents - totalAnnualOpexCents`
 *        • `dailyNetMarginCents * operatingDays === annualOperatingContributionCents`
 *   3. Yakıt: düzeltilmiş rota mesafesi + SFOC (g/kWh) + hız kübik yasası `(v / v_design)^3` + karina kirlenme çarpanı.
 *   4. Liman pasaport/kapıda vize M/M/c Erlang-C kuyruğu dönüş süresini ve günlük maksimum sefer sayısını kısıtlar.
 *   5. Fiziksel olarak imkânsız girdi veya çıktı `PhysicalInvariantViolationError` (`PHYSICAL_INVARIANT_VIOLATION`) fırlatır.
 */
import type { VesselSpec } from '../contracts';
import {
  centsToEur,
  createProvenanceEnvelope,
  createSimClock,
  eurToCents,
  LineageGraphBuilder,
  multiplyCentsByBp,
  pctToBasisPoints,
  StalenessGuard,
  type LineageGraph,
  type MissingInputError,
  type ProvenanceEnvelope,
  type Result,
  type SimClock,
} from '../core/provenance';
import { invNormCdf } from '../engines/commercial/mathUtil';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { computeRouteSafetySnapshot, type RouteSafetySnapshot } from '../routing/routeSafetySnapshot';
import { pickLocaleText } from '../i18n/activeLocale';

export class PhysicalInvariantViolationError extends Error {
  readonly code = 'PHYSICAL_INVARIANT_VIOLATION' as const;
  readonly invariantId: string;

  constructor(invariantId: string, messageTr: string) {
    super(`PHYSICAL_INVARIANT_VIOLATION [${invariantId}]: ${messageTr}`);
    this.name = 'PhysicalInvariantViolationError';
    this.invariantId = invariantId;
  }
}

export type FareBasisMode = 'BASE_FLOOR' | 'REFERENCE_ANCHOR';
export type EmsrbTierCount = 3 | 4 | 5;

export interface EmsrbTierSpec {
  nameTr: string;
  multiplier: number;
  demandShare: number;
  sensitivity: number;
  fillCeiling: number;
}

function makeLocalizedTier(spec: {
  name: { tr: string; en: string };
  multiplier: number;
  demandShare: number;
  sensitivity: number;
  fillCeiling: number;
}): EmsrbTierSpec {
  return {
    get nameTr(): string {
      return pickLocaleText(spec.name);
    },
    multiplier: spec.multiplier,
    demandShare: spec.demandShare,
    sensitivity: spec.sensitivity,
    fillCeiling: spec.fillCeiling,
  };
}

/**
 * 'BASE_FLOOR' ("Taban Bilet") kademeleri: tüm çarpanlar >= 1.0 (indirimli kademe yasaktır).
 */
export const BASE_FLOOR_TIER_PRESETS: Readonly<Record<EmsrbTierCount, readonly EmsrbTierSpec[]>> = {
  3: [
    makeLocalizedTier({ name: { tr: 'Taban Standart', en: 'Base Standard' }, multiplier: 1.0, demandShare: 0.46, sensitivity: 1.1, fillCeiling: 0.45 }),
    makeLocalizedTier({ name: { tr: 'Esnek Ekonomi', en: 'Flex Economy' }, multiplier: 1.18, demandShare: 0.34, sensitivity: 0.9, fillCeiling: 0.8 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika Esnek', en: 'Last-Minute Flex' }, multiplier: 1.42, demandShare: 0.2, sensitivity: 0.65, fillCeiling: 1.0 }),
  ],
  4: [
    makeLocalizedTier({ name: { tr: 'Taban Standart', en: 'Base Standard' }, multiplier: 1.0, demandShare: 0.36, sensitivity: 1.15, fillCeiling: 0.35 }),
    makeLocalizedTier({ name: { tr: 'Öncelikli Ekonomi', en: 'Priority Economy' }, multiplier: 1.12, demandShare: 0.28, sensitivity: 0.95, fillCeiling: 0.65 }),
    makeLocalizedTier({ name: { tr: 'Esnek Kabin', en: 'Flex Cabin' }, multiplier: 1.28, demandShare: 0.22, sensitivity: 0.8, fillCeiling: 0.88 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika Tavan', en: 'Last-Minute Ceiling' }, multiplier: 1.48, demandShare: 0.14, sensitivity: 0.6, fillCeiling: 1.0 }),
  ],
  5: [
    makeLocalizedTier({ name: { tr: 'Taban Standart', en: 'Base Standard' }, multiplier: 1.0, demandShare: 0.3, sensitivity: 1.15, fillCeiling: 0.3 }),
    makeLocalizedTier({ name: { tr: 'Standart Artı', en: 'Standard Plus' }, multiplier: 1.08, demandShare: 0.24, sensitivity: 1.0, fillCeiling: 0.54 }),
    makeLocalizedTier({ name: { tr: 'Esnek', en: 'Flexible' }, multiplier: 1.2, demandShare: 0.2, sensitivity: 0.85, fillCeiling: 0.74 }),
    makeLocalizedTier({ name: { tr: 'Öncelikli', en: 'Priority' }, multiplier: 1.35, demandShare: 0.15, sensitivity: 0.72, fillCeiling: 0.9 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika VIP', en: 'Last-Minute VIP' }, multiplier: 1.55, demandShare: 0.11, sensitivity: 0.58, fillCeiling: 1.0 }),
  ],
};

/**
 * 'REFERENCE_ANCHOR' ("Referans Bilet") kademeleri: erken kademe iskontosu açıkça
 * "Referans Bilet" başlığıyla ayrılır.
 */
export const REFERENCE_ANCHOR_TIER_PRESETS: Readonly<Record<EmsrbTierCount, readonly EmsrbTierSpec[]>> = {
  3: [
    makeLocalizedTier({ name: { tr: 'Erken Kampanya (Referans Altı)', en: 'Early Promo (Below Reference)' }, multiplier: 0.85, demandShare: 0.38, sensitivity: 1.2, fillCeiling: 0.35 }),
    makeLocalizedTier({ name: { tr: 'Referans Standart', en: 'Reference Standard' }, multiplier: 1.0, demandShare: 0.4, sensitivity: 1.0, fillCeiling: 0.75 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika', en: 'Last-Minute' }, multiplier: 1.32, demandShare: 0.22, sensitivity: 0.7, fillCeiling: 1.0 }),
  ],
  4: [
    makeLocalizedTier({ name: { tr: 'Erken Kampanya (Referans Altı)', en: 'Early Promo (Below Reference)' }, multiplier: 0.82, demandShare: 0.3, sensitivity: 1.25, fillCeiling: 0.28 }),
    makeLocalizedTier({ name: { tr: 'Referans Standart', en: 'Reference Standard' }, multiplier: 1.0, demandShare: 0.32, sensitivity: 1.0, fillCeiling: 0.6 }),
    makeLocalizedTier({ name: { tr: 'Esnek', en: 'Flexible' }, multiplier: 1.18, demandShare: 0.23, sensitivity: 0.85, fillCeiling: 0.85 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika', en: 'Last-Minute' }, multiplier: 1.42, demandShare: 0.15, sensitivity: 0.65, fillCeiling: 1.0 }),
  ],
  5: [
    makeLocalizedTier({ name: { tr: 'Erken Kampanya (Referans Altı)', en: 'Early Promo (Below Reference)' }, multiplier: 0.8, demandShare: 0.24, sensitivity: 1.3, fillCeiling: 0.22 }),
    makeLocalizedTier({ name: { tr: 'Ön Satış', en: 'Advance Sale' }, multiplier: 0.92, demandShare: 0.24, sensitivity: 1.1, fillCeiling: 0.46 }),
    makeLocalizedTier({ name: { tr: 'Referans Standart', en: 'Reference Standard' }, multiplier: 1.0, demandShare: 0.22, sensitivity: 1.0, fillCeiling: 0.7 }),
    makeLocalizedTier({ name: { tr: 'Geç Satış', en: 'Late Booking' }, multiplier: 1.22, demandShare: 0.18, sensitivity: 0.8, fillCeiling: 0.9 }),
    makeLocalizedTier({ name: { tr: 'Son Dakika', en: 'Last-Minute' }, multiplier: 1.48, demandShare: 0.12, sensitivity: 0.6, fillCeiling: 1.0 }),
  ],
};

const EU_EEA_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
]);

export interface BorderQueueParams {
  passportBoothCount: number;
  secondsPerPassenger: number;
  visaOnArrivalSharePct: number;
  visaExtraSecondsPerPax: number;
  technicalTurnaroundMinutes: number;
}

export interface FeasibilityInputs {
  selectedVessel: VesselSpec | null;
  route: ComputedSeaRoute | null;
  clock?: SimClock;
  // Zorunlu ekonomik girdiler (ham sayı veya ProvenanceEnvelope olarak verilebilir)
  fareEur: number | ProvenanceEnvelope<number> | null;
  fareBasisMode?: FareBasisMode;
  tierCount?: EmsrbTierCount;
  customTiers?: readonly EmsrbTierSpec[];
  priceElasticity?: number;
  emsrbProtection?: boolean;
  demandCv?: number;

  expectedLoadFactorPct: number | ProvenanceEnvelope<number> | null;
  fuelPriceEurPerTon: number | ProvenanceEnvelope<number> | null;
  euEtsPriceEurPerTonCo2?: number | ProvenanceEnvelope<number>;
  operatingDaysPerYear?: number;
  requestedDailyRoundTrips?: number;
  operatingWindowHoursPerDay?: number;
  speedKnots?: number;
  waveHeightMeters?: number;

  /** Fiziksel sevk & maliyet parametreleri */
  sfocGramsPerKwh?: number;
  hullFoulingFactor?: number; // 1.00 = temiz karina, 1.15 = %15 kirlenme direnci
  fuelCo2FactorTonsPerTon?: number; // MGO varsayılan 3.206 (IMO MEPC.364(79))
  euEtsPhaseInRatio?: number; // 2026+ = 1.0
  channelCommissionPct?: number;
  ancillaryNetEurPerPax?: number;
  portDuesPerRoundTripEur?: number;
  dailyFixedCrewInsuranceEur?: number;
  annualClassMaintenanceEur?: number;
  initialCapexEur?: number;
  discountRatePct?: number;
  borderQueue?: Partial<BorderQueueParams>;
}

export interface EmsrbTierAllocationRow {
  index: number;
  nameTr: string;
  multiplier: number;
  priceCents: number;
  priceEur: number;
  unconstrainedDemand: number;
  protectedSeats: number;
  bookingLimit: number;
  seatsSoldPerLeg: number;
  legRevenueCents: number;
}

export interface MmcQueueDiagnostics {
  borderCrossingActive: boolean;
  passportBoothCount: number;
  effectiveServiceSecondsPerPax: number;
  utilizationRho: number;
  erlangCProbability: number;
  expectedQueueWaitMinutes: number;
  clearanceMinutesPerCall: number;
  effectiveTurnaroundMinutes: number;
  bottleneckIsBorderQueue: boolean;
}

export interface ScenarioFinancialMetrics {
  scenarioId: 'pessimistic' | 'base' | 'optimistic';
  labelTr: string;
  fareBasisMode: FareBasisMode;
  fareAnchorLabelTr: 'Base Floor Fare' | 'Reference Fare' | 'Taban Bilet' | 'Referans Bilet';
  baseFareCents: number;
  avgTicketCents: number;
  baseFareEur: number;
  avgTicketEur: number;
  tiers: EmsrbTierAllocationRow[];

  speedKnots: number;
  sfocGramsPerKwh: number;
  hullFoulingFactor: number;
  propulsionPowerKw: number;
  fuelKgPerSeaHour: number;
  oneWayDurationMinutes: number;
  queue: MmcQueueDiagnostics;
  roundTripCycleHours: number;
  maxFeasibleDailyRoundTrips: number;
  effectiveDailyRoundTrips: number;

  passengersPerLeg: number;
  dailyPassengers: number;
  annualPassengers: number;
  realizedLoadFactorBp: number;
  realizedLoadFactorPct: number;
  breakevenLoadFactorBp: number;
  breakevenLoadFactorPct: number;

  euEtsScopeRatio: number;
  dailyFuelKg: number;
  dailyCo2Tons: number;

  // Kilitli tamsayı sent muhasebesi
  dailyGrossTicketRevenueCents: number;
  dailyChannelCommissionCents: number;
  dailyAncillaryNetCents: number;
  dailyNetRevenueCents: number;

  dailyFuelCostCents: number;
  dailyEtsCarbonCostCents: number;
  dailyPortDuesCents: number;
  dailyFixedCrewInsuranceCents: number;
  dailyVoyageOpexCents: number;
  dailyNetMarginCents: number;

  operatingDays: number;
  annualNetRevenueCents: number;
  annualOperatingVoyageOpexCents: number;
  annualOperatingContributionCents: number;
  annualClassMaintenanceCents: number;
  totalAnnualOpexCents: number;
  annualEbitdaCents: number;
  npv5YearCents: number;

  // Sunum (EUR) aynaları
  dailyNetMarginEur: number;
  annualNetRevenueEur: number;
  totalAnnualOpexEur: number;
  annualOperatingContributionEur: number;
  annualEbitdaEur: number;
  npv5YearEur: number;
}

export interface FeasibilitySnapshot {
  fareBasisMode: FareBasisMode;
  fareAnchorLabelTr: 'Base Floor Fare' | 'Reference Fare' | 'Taban Bilet' | 'Referans Bilet';
  /** True when the caller supplied an explicit EU ETS carbon price; false when left unpriced (€0, no invented default). */
  etsPriceKnown: boolean;
  routeSafety: RouteSafetySnapshot;
  base: ScenarioFinancialMetrics;
  scenarios: {
    pessimistic: ScenarioFinancialMetrics;
    base: ScenarioFinancialMetrics;
    optimistic: ScenarioFinancialMetrics;
  };
  identitiesVerified: {
    ebitdaIdentityExact: boolean;
    operatingContributionIdentityExact: boolean;
    emsrbFloorInvariantExact: boolean;
  };
  kpis: {
    annualEbitdaEur: ProvenanceEnvelope<number>;
    npv5YearEur: ProvenanceEnvelope<number>;
    breakevenLoadFactorPct: ProvenanceEnvelope<number>;
    minUkcMeters: ProvenanceEnvelope<number>;
  };
  lineageGraph: LineageGraph;
  snapshotSha256: string;
}

function toEnvelope(
  raw: number | ProvenanceEnvelope<number> | null | undefined,
  field: string,
  clock: SimClock
): ProvenanceEnvelope<number> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return createProvenanceEnvelope({
      value: raw,
      origin: 'USER_VAULT',
      sourceUri: `caelus://input/${field}`,
      observedAtIso: clock.nowIso(),
      ttlSeconds: null,
      status: 'FRESH',
      clock,
    });
  }
  return raw;
}

/**
 * M/M/c Erlang-C pasaport / kapıda vize gişe kuyruğu analitik modeli.
 */
export function evaluateMmcBorderQueue(params: {
  passengersPerLeg: number;
  borderCrossingActive: boolean;
  queue: BorderQueueParams;
}): MmcQueueDiagnostics {
  const { passengersPerLeg, borderCrossingActive, queue } = params;
  const c = Math.max(1, Math.floor(queue.passportBoothCount));
  if (!borderCrossingActive || passengersPerLeg <= 0) {
    return {
      borderCrossingActive,
      passportBoothCount: c,
      effectiveServiceSecondsPerPax: 0,
      utilizationRho: 0,
      erlangCProbability: 0,
      expectedQueueWaitMinutes: 0,
      clearanceMinutesPerCall: 0,
      effectiveTurnaroundMinutes: queue.technicalTurnaroundMinutes,
      bottleneckIsBorderQueue: false,
    };
  }

  const visaShare = Math.min(1, Math.max(0, queue.visaOnArrivalSharePct / 100));
  const effSec = queue.secondsPerPassenger + visaShare * queue.visaExtraSecondsPerPax;
  const muPerMinPerBooth = 60 / Math.max(1, effSec);
  // Tahliye dalgası 18 dakikalık tepe penceresinde gişelere yüklenir
  const peakDischargeWindowMin = 18;
  const lambdaPerMin = passengersPerLeg / peakDischargeWindowMin;
  const a = lambdaPerMin / muPerMinPerBooth; // sunulan trafik (Erlang)
  const rho = Math.min(0.96, a / c);
  const aEff = rho * c;

  // Erlang-C olasılığı P(Wait > 0) (taşmayı önlemek için kademeli terim hesabı)
  let sumTerms = 1;
  let term = 1;
  for (let k = 1; k < c; k++) {
    term *= aEff / k;
    sumTerms += term;
  }
  const cTerm = (term * (aEff / c)) / Math.max(1e-6, 1 - rho);
  const erlangC = cTerm / (sumTerms + cTerm);
  const wqMin = erlangC / Math.max(1e-6, c * muPerMinPerBooth - lambdaPerMin > 0 ? c * muPerMinPerBooth - lambdaPerMin : c * muPerMinPerBooth * (1 - rho));
  const batchServiceMin = (passengersPerLeg * (effSec / 60)) / c;
  const clearanceMin = Number((batchServiceMin + Math.min(25, wqMin)).toFixed(2));
  const effectiveTurnaround = Number(
    Math.max(queue.technicalTurnaroundMinutes, clearanceMin + 6).toFixed(2)
  );

  return {
    borderCrossingActive: true,
    passportBoothCount: c,
    effectiveServiceSecondsPerPax: Number(effSec.toFixed(2)),
    utilizationRho: Number(rho.toFixed(4)),
    erlangCProbability: Number(erlangC.toFixed(4)),
    expectedQueueWaitMinutes: Number(Math.min(25, wqMin).toFixed(2)),
    clearanceMinutesPerCall: clearanceMin,
    effectiveTurnaroundMinutes: effectiveTurnaround,
    bottleneckIsBorderQueue: effectiveTurnaround > queue.technicalTurnaroundMinutes,
  };
}

export function solveEmsrbLegAllocation(params: {
  capacity: number;
  baseFareCents: number;
  fareBasisMode: FareBasisMode;
  tiers: readonly EmsrbTierSpec[];
  elasticity: number;
  expectedLoadFactorPct: number;
  protection: boolean;
  demandCv: number;
}): {
  rows: EmsrbTierAllocationRow[];
  seatsSoldPerLeg: number;
  legGrossRevenueCents: number;
  avgTicketCents: number;
} {
  const {
    capacity,
    baseFareCents,
    fareBasisMode,
    tiers,
    elasticity,
    expectedLoadFactorPct,
    protection,
    demandCv,
  } = params;

  if (fareBasisMode === 'BASE_FLOOR') {
    for (const t of tiers) {
      if (t.multiplier < 1.0 - 1e-12) {
        throw new PhysicalInvariantViolationError(
          'EMSRB_BASE_FLOOR_MULTIPLIER',
          pickLocaleText({
            tr: `"Taban Bilet" (BASE_FLOOR) modunda kademe çarpanı 1.0 altına inemez (${t.nameTr}: ${t.multiplier}). İndirimli kademe için REFERENCE_ANCHOR kullanın.`,
            en: `In BASE_FLOOR mode, tier multiplier cannot fall below 1.0 (${t.nameTr}: ${t.multiplier}). Use REFERENCE_ANCHOR for discounted tiers.`,
          })
        );
      }
    }
  }

  const n = tiers.length;
  const D0 = capacity * (expectedLoadFactorPct / 100);
  const priceCents = tiers.map((t) => Math.round(baseFareCents * t.multiplier));
  const demand = tiers.map(
    (t) => D0 * t.demandShare * Math.pow(t.multiplier, -elasticity * t.sensitivity)
  );

  const bookingLimit = new Array<number>(n).fill(capacity);
  const protectedSeats = new Array<number>(n).fill(0);

  if (protection) {
    for (let k = n - 1; k >= 1; k--) {
      let mu = 0;
      let variance = 0;
      let revWeighted = 0;
      for (let i = k; i < n; i++) {
        mu += demand[i];
        variance += Math.pow(demandCv * demand[i], 2);
        revWeighted += priceCents[i] * demand[i];
      }
      let y = 0;
      if (mu > 0) {
        const fBar = revWeighted / mu;
        if (fBar > 0) {
          const r = Math.min(1, Math.max(0, priceCents[k - 1] / fBar));
          y = mu + Math.sqrt(variance) * invNormCdf(1 - r);
        }
      }
      y = Math.min(capacity, Math.max(0, y));
      protectedSeats[k - 1] = Number(y.toFixed(2));
      bookingLimit[k - 1] = Math.max(0, capacity - y);
    }
  } else {
    for (let i = 0; i < n; i++) {
      bookingLimit[i] = capacity * tiers[i].fillCeiling;
    }
  }
  bookingLimit[n - 1] = capacity;

  let cum = 0;
  const seats = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const rawSold = Math.min(demand[i], Math.max(0, bookingLimit[i] - cum));
    seats[i] = Math.round(rawSold);
    cum += seats[i];
  }
  let totalSeats = seats.reduce((a, b) => a + b, 0);
  while (totalSeats > capacity) {
    const idx = seats.findIndex((s) => s > 0);
    if (idx < 0) break;
    seats[idx] -= 1;
    totalSeats -= 1;
  }

  const rows: EmsrbTierAllocationRow[] = tiers.map((t, i) => {
    const legRev = seats[i] * priceCents[i];
    return {
      index: i,
      nameTr: t.nameTr,
      multiplier: t.multiplier,
      priceCents: priceCents[i],
      priceEur: centsToEur(priceCents[i]),
      unconstrainedDemand: Number(demand[i].toFixed(2)),
      protectedSeats: protectedSeats[i],
      bookingLimit: Number(bookingLimit[i].toFixed(2)),
      seatsSoldPerLeg: seats[i],
      legRevenueCents: legRev,
    };
  });

  const legGrossRevenueCents = rows.reduce((s, r) => s + r.legRevenueCents, 0);
  const avgTicketCents =
    totalSeats > 0 ? Math.round(legGrossRevenueCents / totalSeats) : baseFareCents;

  if (fareBasisMode === 'BASE_FLOOR' && avgTicketCents < baseFareCents) {
    throw new PhysicalInvariantViolationError(
      'EMSRB_AVG_BELOW_BASE',
      pickLocaleText({
        tr: `Ortalama bilet (${avgTicketCents} sent) taban biletin (${baseFareCents} sent) altına düştü.`,
        en: `Average ticket (${avgTicketCents} cents) fell below base floor fare (${baseFareCents} cents).`,
      })
    );
  }

  return {
    rows,
    seatsSoldPerLeg: totalSeats,
    legGrossRevenueCents,
    avgTicketCents,
  };
}

function computeSingleScenario(params: {
  scenarioId: 'pessimistic' | 'base' | 'optimistic';
  labelTr: string;
  vessel: VesselSpec;
  route: ComputedSeaRoute;
  fareBasisMode: FareBasisMode;
  baseFareCents: number;
  tiers: readonly EmsrbTierSpec[];
  elasticity: number;
  protection: boolean;
  demandCv: number;
  loadFactorPct: number;
  fuelPriceEurPerTon: number;
  euEtsPriceEurPerTonCo2: number;
  euEtsPhaseInRatio: number;
  fuelCo2Factor: number;
  speedKnots: number;
  sfocGramsPerKwh: number;
  hullFoulingFactor: number;
  operatingWindowHours: number;
  requestedRoundTrips: number;
  operatingDays: number;
  channelCommissionBp: number;
  ancillaryNetCentsPerPax: number;
  portDuesPerRoundTripCents: number;
  dailyFixedCrewInsuranceCents: number;
  annualClassMaintenanceCents: number;
  initialCapexCents: number;
  discountRatePct: number;
  borderQueue: BorderQueueParams;
}): ScenarioFinancialMetrics {
  const {
    vessel,
    route,
    fareBasisMode,
    baseFareCents,
    speedKnots,
    sfocGramsPerKwh,
    hullFoulingFactor,
  } = params;

  // Fiziksel sınır doğrulamaları
  // The registers write an unknown top speed or engine power as 0: what is not known sets no limit.
  if (speedKnots <= 0 || (vessel.maxSpeedKnots > 0 && speedKnots > vessel.maxSpeedKnots * 1.05)) {
    throw new PhysicalInvariantViolationError(
      'VESSEL_SPEED_ENVELOPE',
      pickLocaleText({
        tr: `İstenen hız (${speedKnots} kn) geminin fiziksel azami hız zarfını (${vessel.maxSpeedKnots} kn) aşıyor.`,
        en: `Requested speed (${speedKnots} kn) exceeds vessel physical maximum speed envelope (${vessel.maxSpeedKnots} kn).`,
      })
    );
  }
  if (params.loadFactorPct < 0 || params.loadFactorPct > 100) {
    throw new PhysicalInvariantViolationError(
      'LOAD_FACTOR_BOUNDS',
      pickLocaleText({
        tr: `Doluluk oranı [0, 100] dışına çıkamaz: ${params.loadFactorPct}`,
        en: `Load factor must remain within [0, 100]: ${params.loadFactorPct}`,
      })
    );
  }
  if (hullFoulingFactor < 1.0 || hullFoulingFactor > 2.5) {
    throw new PhysicalInvariantViolationError(
      'HULL_FOULING_BOUNDS',
      pickLocaleText({
        tr: `Karina kirlenme katsayısı [1.0, 2.5] aralığında olmalıdır: ${hullFoulingFactor}`,
        en: `Hull fouling factor must be within [1.0, 2.5]: ${hullFoulingFactor}`,
      })
    );
  }
  if (vessel.mainEngineKw > 0 && (sfocGramsPerKwh <= 80 || sfocGramsPerKwh > 450)) {
    throw new PhysicalInvariantViolationError(
      'SFOC_BOUNDS',
      pickLocaleText({
        tr: `Özgül yakıt tüketimi (SFOC = ${sfocGramsPerKwh} g/kWh) fiziksel deniz motoru sınırları dışında.`,
        en: `Specific fuel oil consumption (SFOC = ${sfocGramsPerKwh} g/kWh) is outside physical marine engine bounds.`,
      })
    );
  }

  // 1. EMSR-b bacak başına bilet tahsisi
  const emsrb = solveEmsrbLegAllocation({
    capacity: vessel.paxCapacity,
    baseFareCents,
    fareBasisMode,
    tiers: params.tiers,
    elasticity: params.elasticity,
    expectedLoadFactorPct: params.loadFactorPct,
    protection: params.protection,
    demandCv: params.demandCv,
  });

  // 2. Fiziksel kübik hız-güç yasası + SFOC + karina kirlenmesi
  const distNm = Math.max(0.5, route.totalDistanceNm);
  const speedRatio = speedKnots / Math.max(1, vessel.serviceSpeedKnots);
  const propulsionPowerKw = Number(
    (vessel.mainEngineKw * Math.pow(speedRatio, 3) * hullFoulingFactor).toFixed(2)
  );
  // Without the engine's power the same law runs from the fuel the ship burns at service speed.
  const fuelKgPerSeaHour = Number(
    (vessel.mainEngineKw > 0
      ? (propulsionPowerKw * sfocGramsPerKwh) / 1000
      : vessel.fuelBurnKgPerHourAtService * Math.pow(speedRatio, 3) * hullFoulingFactor
    ).toFixed(3)
  );
  const oneWaySeaHours = distNm / speedKnots;
  const oneWayDurationMinutes = Math.max(1, Math.round(oneWaySeaHours * 60));

  // 3. M/M/c pasaport & kapıda vize kuyruk darboğazı
  const borderCrossingActive =
    route.origin.country !== route.destination.country ||
    route.origin.schengenGate !== route.destination.schengenGate;
  const queue = evaluateMmcBorderQueue({
    passengersPerLeg: emsrb.seatsSoldPerLeg,
    borderCrossingActive,
    queue: params.borderQueue,
  });

  const roundTripCycleHours = Number(
    (2 * oneWaySeaHours + (2 * queue.effectiveTurnaroundMinutes) / 60).toFixed(4)
  );
  const maxFeasibleDailyRoundTrips = Math.max(
    1,
    Math.floor(params.operatingWindowHours / Math.max(0.25, roundTripCycleHours))
  );
  const effectiveDailyRoundTrips = Math.max(
    1,
    Math.min(Math.round(params.requestedRoundTrips), maxFeasibleDailyRoundTrips)
  );

  // 4. EU ETS Denizcilik Kapsamı (%0 / %50 / %100)
  const euCount =
    (EU_EEA_COUNTRIES.has(route.origin.country.toUpperCase()) ? 1 : 0) +
    (EU_EEA_COUNTRIES.has(route.destination.country.toUpperCase()) ? 1 : 0);
  const euEtsScopeRatio = euCount === 2 ? 1.0 : euCount === 1 ? 0.5 : 0.0;

  const fuelKgPerRoundTrip = 2 * oneWaySeaHours * fuelKgPerSeaHour;
  const dailyFuelKg = Number((fuelKgPerRoundTrip * effectiveDailyRoundTrips).toFixed(2));
  const dailyCo2Tons = Number(
    (
      (dailyFuelKg / 1000) *
      params.fuelCo2Factor *
      euEtsScopeRatio *
      params.euEtsPhaseInRatio
    ).toFixed(4)
  );

  // 5. Kilitli Tamsayı Sent (Integer Cents) Muhasebesi
  const legsPerDay = 2 * effectiveDailyRoundTrips;
  const dailyPassengers = emsrb.seatsSoldPerLeg * legsPerDay;
  const annualPassengers = dailyPassengers * params.operatingDays;

  const dailyGrossTicketRevenueCents = emsrb.legGrossRevenueCents * legsPerDay;
  const dailyChannelCommissionCents = multiplyCentsByBp(
    dailyGrossTicketRevenueCents,
    params.channelCommissionBp
  );
  const dailyAncillaryNetCents = dailyPassengers * params.ancillaryNetCentsPerPax;
  const dailyNetRevenueCents =
    dailyGrossTicketRevenueCents - dailyChannelCommissionCents + dailyAncillaryNetCents;

  const dailyFuelCostCents = eurToCents((dailyFuelKg / 1000) * params.fuelPriceEurPerTon);
  const dailyEtsCarbonCostCents = eurToCents(dailyCo2Tons * params.euEtsPriceEurPerTonCo2);
  const dailyPortDuesCents = params.portDuesPerRoundTripCents * effectiveDailyRoundTrips;
  const dailyFixedCrewInsuranceCents = params.dailyFixedCrewInsuranceCents;
  const dailyVoyageOpexCents =
    dailyFuelCostCents +
    dailyEtsCarbonCostCents +
    dailyPortDuesCents +
    dailyFixedCrewInsuranceCents;

  const dailyNetMarginCents = dailyNetRevenueCents - dailyVoyageOpexCents;

  const annualNetRevenueCents = dailyNetRevenueCents * params.operatingDays;
  const annualOperatingVoyageOpexCents = dailyVoyageOpexCents * params.operatingDays;
  const annualOperatingContributionCents = dailyNetMarginCents * params.operatingDays;
  const annualClassMaintenanceCents = params.annualClassMaintenanceCents;
  const totalAnnualOpexCents = annualOperatingVoyageOpexCents + annualClassMaintenanceCents;
  const annualEbitdaCents = annualNetRevenueCents - totalAnnualOpexCents;

  // 5 Yıllık İndirgenmiş Nakit Akışı (NBD / NPV, tamsayı sent)
  const r = Math.max(0, params.discountRatePct / 100);
  let pvSumCents = -params.initialCapexCents;
  for (let yr = 1; yr <= 5; yr++) {
    pvSumCents += Math.round(annualEbitdaCents / Math.pow(1 + r, yr));
  }

  // Başabaş doluluk (baz puan ve %)
  const dailyCapacitySeats = Math.max(1, vessel.paxCapacity * legsPerDay);
  const netYieldPerSoldSeatCents =
    dailyPassengers > 0
      ? Math.max(1, Math.round(dailyNetRevenueCents / dailyPassengers))
      : Math.max(1, emsrb.avgTicketCents);
  const dailyFullAllInOpexCents =
    dailyVoyageOpexCents + Math.round(annualClassMaintenanceCents / params.operatingDays);
  const breakevenSeatsPerDay = dailyFullAllInOpexCents / netYieldPerSoldSeatCents;
  const breakevenLoadFactorBp = Math.min(
    10_000,
    Math.max(0, Math.round((breakevenSeatsPerDay / dailyCapacitySeats) * 10_000))
  );
  const realizedLoadFactorBp = Math.min(
    10_000,
    Math.round((dailyPassengers / dailyCapacitySeats) * 10_000)
  );

  return {
    scenarioId: params.scenarioId,
    labelTr: params.labelTr,
    fareBasisMode,
    fareAnchorLabelTr:
      fareBasisMode === 'BASE_FLOOR'
        ? pickLocaleText({ tr: 'Taban Bilet', en: 'Base Floor Fare' })
        : pickLocaleText({ tr: 'Referans Bilet', en: 'Reference Fare' }),
    baseFareCents,
    avgTicketCents: emsrb.avgTicketCents,
    baseFareEur: centsToEur(baseFareCents),
    avgTicketEur: centsToEur(emsrb.avgTicketCents),
    tiers: emsrb.rows,
    speedKnots,
    sfocGramsPerKwh: Number(sfocGramsPerKwh.toFixed(2)),
    hullFoulingFactor,
    propulsionPowerKw,
    fuelKgPerSeaHour,
    oneWayDurationMinutes,
    queue,
    roundTripCycleHours,
    maxFeasibleDailyRoundTrips,
    effectiveDailyRoundTrips,
    passengersPerLeg: emsrb.seatsSoldPerLeg,
    dailyPassengers,
    annualPassengers,
    realizedLoadFactorBp,
    realizedLoadFactorPct: realizedLoadFactorBp / 100,
    breakevenLoadFactorBp,
    breakevenLoadFactorPct: breakevenLoadFactorBp / 100,
    euEtsScopeRatio,
    dailyFuelKg,
    dailyCo2Tons,
    dailyGrossTicketRevenueCents,
    dailyChannelCommissionCents,
    dailyAncillaryNetCents,
    dailyNetRevenueCents,
    dailyFuelCostCents,
    dailyEtsCarbonCostCents,
    dailyPortDuesCents,
    dailyFixedCrewInsuranceCents,
    dailyVoyageOpexCents,
    dailyNetMarginCents,
    operatingDays: params.operatingDays,
    annualNetRevenueCents,
    annualOperatingVoyageOpexCents,
    annualOperatingContributionCents,
    annualClassMaintenanceCents,
    totalAnnualOpexCents,
    annualEbitdaCents,
    npv5YearCents: pvSumCents,
    dailyNetMarginEur: centsToEur(dailyNetMarginCents),
    annualNetRevenueEur: centsToEur(annualNetRevenueCents),
    totalAnnualOpexEur: centsToEur(totalAnnualOpexCents),
    annualOperatingContributionEur: centsToEur(annualOperatingContributionCents),
    annualEbitdaEur: centsToEur(annualEbitdaCents),
    npv5YearEur: centsToEur(pvSumCents),
  };
}

export function computeFeasibilitySnapshot(
  inputs: FeasibilityInputs
): Result<FeasibilitySnapshot> {
  const clock = inputs.clock ?? createSimClock('2026-12-01T09:00:00.000Z');

  if (inputs.selectedVessel === null) {
    return {
      ok: false,
      status: 'UNCONFIGURED_NO_VESSEL',
      errors: [
        {
          field: 'selectedVessel',
          code: 'UNCONFIGURED_NO_VESSEL',
          messageTr: pickLocaleText({
            tr: 'Gemi seçilmedi: birleşik fizibilite hesabı çalıştırılamaz.',
            en: 'No vessel selected: unified feasibility calculation cannot run.',
          }),
        },
      ],
      staleWarnings: [],
    };
  }

  if (inputs.route === null) {
    return {
      ok: false,
      status: 'BLOCKED_MISSING_DATA',
      errors: [
        {
          field: 'route',
          code: 'BLOCKED_MISSING_DATA',
          messageTr: pickLocaleText({
            tr: 'Deniz rotası tanımlanmadı.',
            en: 'Maritime route is not configured.',
          }),
        },
      ],
      staleWarnings: [],
    };
  }

  const fareEnv = toEnvelope(inputs.fareEur, 'fareEur', clock);
  const loadEnv = toEnvelope(inputs.expectedLoadFactorPct, 'expectedLoadFactorPct', clock);
  const fuelEnv = toEnvelope(inputs.fuelPriceEurPerTon, 'fuelPriceEurPerTon', clock);
  const etsPriceKnown =
    inputs.euEtsPriceEurPerTonCo2 !== undefined && inputs.euEtsPriceEurPerTonCo2 !== null;
  const etsEnv = etsPriceKnown
    ? toEnvelope(inputs.euEtsPriceEurPerTonCo2, 'euEtsPriceEurPerTonCo2', clock)
    : createProvenanceEnvelope({
        value: 0,
        origin: 'USER_VAULT',
        sourceUri: 'caelus://unpriced/euEtsPriceEurPerTonCo2',
        observedAtIso: clock.nowIso(),
        ttlSeconds: null,
        status: 'FRESH',
        clock,
      });

  const guard = StalenessGuard.guardCriticalMap(
    {
      fareEur: fareEnv,
      expectedLoadFactorPct: loadEnv,
      fuelPriceEurPerTon: fuelEnv,
      euEtsPriceEurPerTonCo2: etsEnv,
    },
    clock,
    { blockOnStale: true }
  );

  if (!guard.ok || !fareEnv || !loadEnv || !fuelEnv || !etsEnv) {
    return {
      ok: false,
      status: 'BLOCKED_MISSING_DATA',
      errors: guard.errors,
      staleWarnings: guard.staleWarnings,
    };
  }

  if (fareEnv.value <= 0 || fuelEnv.value <= 0 || etsEnv.value < 0) {
    const errs: MissingInputError[] = [];
    if (fareEnv.value <= 0) {
      errs.push({
        field: 'fareEur',
        code: 'INVALID_DOMAIN_RANGE',
        messageTr: pickLocaleText({
          tr: 'Bilet fiyatı 0 € veya negatif olamaz.',
          en: 'Ticket fare must be greater than €0.',
        }),
      });
    }
    if (fuelEnv.value <= 0) {
      errs.push({
        field: 'fuelPriceEurPerTon',
        code: 'INVALID_DOMAIN_RANGE',
        messageTr: pickLocaleText({
          tr: 'Yakıt fiyatı 0 €/ton veya negatif olamaz.',
          en: 'Fuel price must be greater than €0/ton.',
        }),
      });
    }
    if (etsEnv.value < 0) {
      errs.push({
        field: 'euEtsPriceEurPerTonCo2',
        code: 'INVALID_DOMAIN_RANGE',
        messageTr: pickLocaleText({
          tr: 'AB ETS karbon fiyatı negatif olamaz.',
          en: 'EU ETS carbon price cannot be negative.',
        }),
      });
    }
    return {
      ok: false,
      status: 'BLOCKED_MISSING_DATA',
      errors: errs,
      staleWarnings: guard.staleWarnings,
    };
  }

  const vessel = inputs.selectedVessel;
  const route = inputs.route;
  const shipSpeed = inputs.speedKnots ?? vessel.serviceSpeedKnots;
  const unknown: MissingInputError[] = [];
  const need = (known: boolean, field: string, tr: string, en: string) => {
    if (!known) unknown.push({ field, code: 'BLOCKED_MISSING_DATA', messageTr: pickLocaleText({ tr, en }) });
  };
  need(shipSpeed > 0, 'speedKnots', 'Geminin hızı bilinmiyor.', 'The speed of the ship is not known.');
  need(vessel.paxCapacity > 0, 'paxCapacity', 'Geminin koltuk sayısı bilinmiyor.', 'The seats of the ship are not known.');
  need(vessel.fuelBurnKgPerHourAtService > 0, 'fuelBurnKgPerHourAtService', 'Geminin yakıt tüketimi bilinmiyor.', 'The fuel use of the ship is not known.');
  if (unknown.length > 0) return { ok: false, status: 'BLOCKED_MISSING_DATA', errors: unknown, staleWarnings: guard.staleWarnings };
  const fareBasisMode: FareBasisMode = inputs.fareBasisMode ?? 'BASE_FLOOR';
  const tierCount: EmsrbTierCount = inputs.tierCount ?? 3;
  const tiers =
    inputs.customTiers ??
    (fareBasisMode === 'BASE_FLOOR'
      ? BASE_FLOOR_TIER_PRESETS[tierCount]
      : REFERENCE_ANCHOR_TIER_PRESETS[tierCount]);

  const speedKnots = shipSpeed;
  const derivedSfoc = vessel.mainEngineKw > 0 ? (vessel.fuelBurnKgPerHourAtService * 1000) / vessel.mainEngineKw : 0;
  const sfocGramsPerKwh = inputs.sfocGramsPerKwh ?? derivedSfoc;
  const hullFoulingFactor = inputs.hullFoulingFactor ?? 1.0;
  const operatingDays = Math.max(1, Math.round(inputs.operatingDaysPerYear ?? 215));
  const operatingWindowHours = inputs.operatingWindowHoursPerDay ?? 15.5;
  const requestedRoundTrips = inputs.requestedDailyRoundTrips ?? 2;

  const channelCommissionBp = pctToBasisPoints(inputs.channelCommissionPct ?? 8.9);
  const ancillaryNetCentsPerPax = eurToCents(inputs.ancillaryNetEurPerPax ?? 3.4);
  const portDuesPerRoundTripCents = eurToCents(
    inputs.portDuesPerRoundTripEur ?? (vessel.grossTonnage > 3000 ? 1480 : 490)
  );
  const dailyFixedCrewInsuranceCents = eurToCents(
    inputs.dailyFixedCrewInsuranceEur ?? (vessel.grossTonnage > 3000 ? 4600 : 1450)
  );
  const annualClassMaintenanceCents = eurToCents(
    inputs.annualClassMaintenanceEur ?? (vessel.grossTonnage > 3000 ? 210_000 : 128_000)
  );
  const initialCapexCents = eurToCents(inputs.initialCapexEur ?? 1_850_000);
  const discountRatePct = inputs.discountRatePct ?? 10;

  const borderQueue: BorderQueueParams = {
    passportBoothCount: inputs.borderQueue?.passportBoothCount ?? 4,
    secondsPerPassenger: inputs.borderQueue?.secondsPerPassenger ?? 22,
    visaOnArrivalSharePct: inputs.borderQueue?.visaOnArrivalSharePct ?? 25,
    visaExtraSecondsPerPax: inputs.borderQueue?.visaExtraSecondsPerPax ?? 55,
    technicalTurnaroundMinutes:
      inputs.borderQueue?.technicalTurnaroundMinutes ??
      (route.origin.schengenGate !== route.destination.schengenGate ? 28 : 22),
  };

  const baseFareCents = eurToCents(fareEnv.value);
  const baseCommon = {
    vessel,
    route,
    fareBasisMode,
    baseFareCents,
    tiers,
    elasticity: inputs.priceElasticity ?? 1.05,
    protection: inputs.emsrbProtection ?? true,
    demandCv: inputs.demandCv ?? 0.35,
    euEtsPriceEurPerTonCo2: etsEnv.value,
    euEtsPhaseInRatio: inputs.euEtsPhaseInRatio ?? 1.0,
    fuelCo2Factor: inputs.fuelCo2FactorTonsPerTon ?? 3.206,
    speedKnots,
    sfocGramsPerKwh,
    operatingWindowHours,
    requestedRoundTrips,
    operatingDays,
    channelCommissionBp,
    ancillaryNetCentsPerPax,
    portDuesPerRoundTripCents,
    dailyFixedCrewInsuranceCents,
    annualClassMaintenanceCents,
    initialCapexCents,
    discountRatePct,
  };

  const base = computeSingleScenario({
    ...baseCommon,
    scenarioId: 'base',
    labelTr: pickLocaleText({ tr: 'Baz Senaryo', en: 'Base Scenario' }),
    loadFactorPct: loadEnv.value,
    fuelPriceEurPerTon: fuelEnv.value,
    hullFoulingFactor,
    borderQueue,
  });

  const pessimistic = computeSingleScenario({
    ...baseCommon,
    scenarioId: 'pessimistic',
    labelTr: pickLocaleText({
      tr: 'Kötümser Senaryo (Yüksek Yakıt & Sınır Kuyruğu)',
      en: 'Pessimistic Scenario (High Fuel & Border Queue)',
    }),
    loadFactorPct: Math.max(5, loadEnv.value - 12),
    fuelPriceEurPerTon: Number((fuelEnv.value * 1.18).toFixed(2)),
    hullFoulingFactor: Math.min(2.4, Number((hullFoulingFactor * 1.06).toFixed(3))),
    borderQueue: {
      ...borderQueue,
      secondsPerPassenger: Math.round(borderQueue.secondsPerPassenger * 1.25),
    },
  });

  const optimistic = computeSingleScenario({
    ...baseCommon,
    scenarioId: 'optimistic',
    labelTr: pickLocaleText({
      tr: 'İyimser Senaryo (Yüksek Doluluk & Temiz Karina)',
      en: 'Optimistic Scenario (High Load & Clean Hull)',
    }),
    loadFactorPct: Math.min(96, loadEnv.value + 10),
    fuelPriceEurPerTon: Number((fuelEnv.value * 0.9).toFixed(2)),
    hullFoulingFactor: 1.0,
    borderQueue: {
      ...borderQueue,
      passportBoothCount: borderQueue.passportBoothCount + 1,
    },
  });

  // Emniyet & UKC Anlık Görüntüsü
  const routeSafety = computeRouteSafetySnapshot({
    selectedVessel: vessel,
    route,
    speedKnots,
    waveHeightMeters: inputs.waveHeightMeters ?? 0.6,
    clock,
  });

  // Kilitli matematiksel eşitlik denetimi
  const ebitdaIdentityExact =
    base.annualEbitdaCents === base.annualNetRevenueCents - base.totalAnnualOpexCents &&
    pessimistic.annualEbitdaCents ===
      pessimistic.annualNetRevenueCents - pessimistic.totalAnnualOpexCents &&
    optimistic.annualEbitdaCents ===
      optimistic.annualNetRevenueCents - optimistic.totalAnnualOpexCents;

  const operatingContributionIdentityExact =
    base.dailyNetMarginCents * base.operatingDays === base.annualOperatingContributionCents &&
    pessimistic.dailyNetMarginCents * pessimistic.operatingDays ===
      pessimistic.annualOperatingContributionCents &&
    optimistic.dailyNetMarginCents * optimistic.operatingDays ===
      optimistic.annualOperatingContributionCents;

  const emsrbFloorInvariantExact =
    fareBasisMode === 'BASE_FLOOR' ? base.avgTicketCents >= base.baseFareCents : true;

  if (!ebitdaIdentityExact || !operatingContributionIdentityExact || !emsrbFloorInvariantExact) {
    throw new PhysicalInvariantViolationError(
      'ACCOUNTING_IDENTITY_BREACH',
      pickLocaleText({
        tr: 'Tamsayı sent muhasebe özdeşliği veya EMSR-b taban bilet değişmezi ihlal edildi.',
        en: 'Integer-cent accounting identity or EMSR-b base floor fare invariant breached.',
      })
    );
  }

  // Veri Soy Ağacı (DAG) inşası
  const routeEnv = createProvenanceEnvelope({
    value: route.totalDistanceNm,
    origin: 'COMPUTED_DETERMINISTIC',
    sourceUri: `caelus://routing/${route.origin.unlocode}-${route.destination.unlocode}`,
    observedAtIso: clock.nowIso(),
    ttlSeconds: null,
    clock,
  });
  const vesselEnv = createProvenanceEnvelope({
    value: { imo: vessel.imo, draftM: vessel.draftMeters, mainEngineKw: vessel.mainEngineKw },
    origin: 'USER_VAULT',
    sourceUri: `caelus://vessel/imo/${vessel.imo}`,
    observedAtIso: clock.nowIso(),
    ttlSeconds: null,
    clock,
  });

  const dag = new LineageGraphBuilder()
    .addEnvelopeInput(
      'input.fareEur',
      pickLocaleText({ tr: 'Bilet Çapası', en: 'Fare Anchor' }),
      fareEnv,
      'EUR'
    )
    .addEnvelopeInput(
      'input.expectedLoadFactorPct',
      pickLocaleText({ tr: 'Beklenen Doluluk', en: 'Expected Load Factor' }),
      loadEnv,
      '%'
    )
    .addEnvelopeInput(
      'input.fuelPriceEurPerTon',
      pickLocaleText({ tr: 'Yakıt Birim Fiyatı', en: 'Fuel Unit Price' }),
      fuelEnv,
      'EUR/t'
    )
    .addEnvelopeInput(
      'input.euEtsPriceEurPerTonCo2',
      pickLocaleText({ tr: 'AB ETS Karbon Fiyatı', en: 'EU ETS Carbon Price' }),
      etsEnv,
      'EUR/tCO2'
    )
    .addEnvelopeInput(
      'input.routeDistanceNm',
      pickLocaleText({ tr: 'Düzeltilmiş Deniz Rotası Mesafesi', en: 'Adjusted Sea Route Distance' }),
      routeEnv,
      'NM'
    )
    .addEnvelopeInput(
      'input.vesselSpec',
      pickLocaleText({ tr: 'Seçili IMO Gemi Sicili', en: 'Selected IMO Vessel Registry' }),
      vesselEnv
    );

  dag.addDerived({
    id: 'model.emsrbYield',
    kind: 'INTERMEDIATE',
    labelTr: pickLocaleText({
      tr: 'EMSR-b Kademe Tahsisi & Ortalama Bilet',
      en: 'EMSR-b Tier Allocation & Average Ticket',
    }),
    formula: 'y_k = μ + σ·Φ⁻¹(1 − f_{k−1}/f̄_k)',
    value: base.avgTicketCents,
    unit: 'cents',
    parentIds: ['input.fareEur', 'input.expectedLoadFactorPct', 'input.vesselSpec'],
  });
  dag.addDerived({
    id: 'model.cubicSfocFuel',
    kind: 'INTERMEDIATE',
    labelTr: pickLocaleText({
      tr: 'Kübik Sevk Gücü & SFOC Yakıt Tüketimi',
      en: 'Cubic Propulsion Power & SFOC Fuel Burn',
    }),
    formula: 'P = P_0·(v/v_0)³·α_foul ; m_dot = P·SFOC/1000',
    value: base.dailyFuelCostCents,
    unit: 'cents/day',
    parentIds: ['input.routeDistanceNm', 'input.fuelPriceEurPerTon', 'input.vesselSpec'],
  });
  dag.addDerived({
    id: 'model.mmcBorderQueue',
    kind: 'INTERMEDIATE',
    labelTr: pickLocaleText({
      tr: 'M/M/c Erlang-C Hudut Kuyruğu & Günlük Sefer Tavanı',
      en: 'M/M/c Erlang-C Border Queue & Daily Trip Ceiling',
    }),
    formula: 'T_turn = max(T_tech, N_pax·s/c + W_q)',
    value: base.effectiveDailyRoundTrips,
    unit: 'roundTrips/day',
    parentIds: ['input.routeDistanceNm', 'model.emsrbYield'],
  });
  dag.addDerived({
    id: 'model.euEtsCarbon',
    kind: 'INTERMEDIATE',
    labelTr: pickLocaleText({
      tr: 'AB ETS Denizcilik Karbon Maliyeti',
      en: 'EU ETS Maritime Carbon Cost',
    }),
    formula: 'CO2 = Fuel_t · C_F · Scope_EU · PhaseIn',
    value: base.dailyEtsCarbonCostCents,
    unit: 'cents/day',
    parentIds: ['model.cubicSfocFuel', 'input.euEtsPriceEurPerTonCo2'],
  });

  const ebitdaStatus = dag.addDerived({
    id: 'kpi.annualEbitda',
    kind: 'FINAL_KPI',
    labelTr: pickLocaleText({
      tr: 'Yıllık Net İşletme Kârı (FAVÖK)',
      en: 'Annual Net Operating Profit (EBITDA)',
    }),
    formula: 'annualNetRevenueCents - totalAnnualOpexCents',
    value: base.annualEbitdaCents,
    unit: 'cents',
    parentIds: ['model.emsrbYield', 'model.cubicSfocFuel', 'model.mmcBorderQueue', 'model.euEtsCarbon'],
  });
  const npvStatus = dag.addDerived({
    id: 'kpi.npv5Year',
    kind: 'FINAL_KPI',
    labelTr: pickLocaleText({
      tr: '5 Yıllık Net Bugünkü Değer (NBD)',
      en: '5-Year Net Present Value (NPV)',
    }),
    formula: '-CapEx + Σ_{t=1..5} EBITDA / (1 + r)^t',
    value: base.npv5YearCents,
    unit: 'cents',
    parentIds: ['kpi.annualEbitda'],
  });
  const beStatus = dag.addDerived({
    id: 'kpi.breakevenLoadFactor',
    kind: 'FINAL_KPI',
    labelTr: pickLocaleText({
      tr: 'Başabaş Doluluk Oranı',
      en: 'Breakeven Load Factor',
    }),
    formula: 'AllInDailyOpex / (DailySeats · NetYieldPerSeat)',
    value: base.breakevenLoadFactorBp,
    unit: 'bp',
    parentIds: ['model.emsrbYield', 'model.cubicSfocFuel', 'model.euEtsCarbon'],
  });
  const ukcStatus = dag.addDerived({
    id: 'kpi.minUkcMeters',
    kind: 'FINAL_KPI',
    labelTr: pickLocaleText({
      tr: 'Asgari Karina Altı Açıklık (Min UKC)',
      en: 'Minimum Under-Keel Clearance (Min UKC)',
    }),
    formula: 'min(H_seabed - (T_draft + δ_Barrass + H_wave))',
    value: routeSafety.routeMinimum?.minUkcM ?? null,
    unit: 'm',
    parentIds: ['input.routeDistanceNm', 'input.vesselSpec'],
  });

  const lineageGraph = dag.build();

  return {
    ok: true,
    status: 'OK',
    staleWarnings: guard.staleWarnings,
    value: {
      fareBasisMode,
      fareAnchorLabelTr: base.fareAnchorLabelTr,
      etsPriceKnown,
      routeSafety,
      base,
      scenarios: {
        pessimistic,
        base,
        optimistic,
      },
      identitiesVerified: {
        ebitdaIdentityExact,
        operatingContributionIdentityExact,
        emsrbFloorInvariantExact,
      },
      kpis: {
        annualEbitdaEur: createProvenanceEnvelope({
          value: base.annualEbitdaEur,
          origin: 'COMPUTED_DETERMINISTIC',
          sourceUri: 'caelus://kpi/annualEbitdaEur',
          observedAtIso: clock.nowIso(),
          ttlSeconds: null,
          status: ebitdaStatus,
          clock,
        }),
        npv5YearEur: createProvenanceEnvelope({
          value: base.npv5YearEur,
          origin: 'COMPUTED_DETERMINISTIC',
          sourceUri: 'caelus://kpi/npv5YearEur',
          observedAtIso: clock.nowIso(),
          ttlSeconds: null,
          status: npvStatus,
          clock,
        }),
        breakevenLoadFactorPct: createProvenanceEnvelope({
          value: base.breakevenLoadFactorPct,
          origin: 'COMPUTED_DETERMINISTIC',
          sourceUri: 'caelus://kpi/breakevenLoadFactorPct',
          observedAtIso: clock.nowIso(),
          ttlSeconds: null,
          status: beStatus,
          clock,
        }),
        minUkcMeters: createProvenanceEnvelope({
          value: routeSafety.routeMinimum?.minUkcM ?? 0,
          origin: 'COMPUTED_DETERMINISTIC',
          sourceUri: 'caelus://kpi/minUkcMeters',
          observedAtIso: clock.nowIso(),
          ttlSeconds: null,
          status: ukcStatus,
          clock,
        }),
      },
      lineageGraph,
      snapshotSha256: lineageGraph.snapshotSha256,
    },
  };
}
