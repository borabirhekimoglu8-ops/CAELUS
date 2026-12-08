/**
 * Dinamik fiyatlama motoru (bilet ve navlun) — saf TypeScript, deterministik.
 *
 * Model:
 *  - 3–5 kademe, satış sırasıyla (en ucuz/erken → en pahalı/son dakika).
 *  - Fiyat = taban × kademe çarpanı (tam euroya yuvarlanır).
 *  - Talep log-lineer: D_k = D0 × pay_k × çarpan_k^(−ε × duyarlılık_k).
 *    D0 = kapasite × beklenen doluluk (taban fiyattaki potansiyel talep).
 *  - Koltuk koruma açıkken kademe limitleri EMSR-b yaklaşımıyla (Belobaba) bulunur:
 *    üst kademeler için korunan koltuk y = μ + σ·Φ⁻¹(1 − f_alt / f̄_üst).
 *  - Koruma kapalıyken kademe limitleri sabit doluluk eşikleridir.
 *
 * Referans kademe tabloları (çarpan, talep payı, duyarlılık, eşik) CAELUS varsayımıdır;
 * gerçek bir tarife ya da ölçülmüş talep değildir (bkz. PRICING_REFERENCE_NOTE_TR).
 */
import { clamp, finiteOr, invNormCdf } from './mathUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

export type TierCount = 3 | 4 | 5;

export const PRICING_REFERENCE_NOTE_TR =
  'Tier multipliers, demand shares, and sensitivity factors are CAELUS reference assumptions, not measured demand or active tariffs.';

export interface TierPreset {
  nameTr: string;
  /** Taban fiyata göre çarpan. */
  multiplier: number;
  /** Potansiyel talebin bu kademeye düşen payı (toplam 1). */
  demandShare: number;
  /** Esnekliğe uygulanan kademe katsayısı: erken alıcı fiyata duyarlı, son dakika az duyarlı. */
  sensitivity: number;
  /** Koruma kapalıyken kademenin kapanış doluluk eşiği (kümülatif, 0–1). */
  fillCeiling: number;
}

function makeTierPreset(
  name: { tr: string; en: string },
  multiplier: number,
  demandShare: number,
  sensitivity: number,
  fillCeiling: number
): TierPreset {
  return {
    get nameTr() {
      return pickLocaleText(name);
    },
    multiplier,
    demandShare,
    sensitivity,
    fillCeiling,
  };
}

export const TIER_PRESETS: Readonly<Record<TierCount, readonly TierPreset[]>> = {
  3: [
    makeTierPreset({ tr: 'Erken rezervasyon', en: 'Early booking' }, 0.8, 0.4, 1.2, 0.35),
    makeTierPreset({ tr: 'Standart', en: 'Standard' }, 1.0, 0.4, 1.0, 0.75),
    makeTierPreset({ tr: 'Son dakika', en: 'Last minute' }, 1.3, 0.2, 0.7, 1),
  ],
  4: [
    makeTierPreset({ tr: 'Erken rezervasyon', en: 'Early booking' }, 0.75, 0.3, 1.25, 0.25),
    makeTierPreset({ tr: 'Önceden alınan', en: 'Advance purchase' }, 0.95, 0.32, 1.05, 0.55),
    makeTierPreset({ tr: 'Standart', en: 'Standard' }, 1.15, 0.23, 0.85, 0.85),
    makeTierPreset({ tr: 'Son dakika', en: 'Last minute' }, 1.4, 0.15, 0.65, 1),
  ],
  5: [
    makeTierPreset({ tr: 'Çok erken', en: 'Super early' }, 0.7, 0.24, 1.3, 0.2),
    makeTierPreset({ tr: 'Erken rezervasyon', en: 'Early booking' }, 0.85, 0.26, 1.15, 0.45),
    makeTierPreset({ tr: 'Standart', en: 'Standard' }, 1.0, 0.22, 1.0, 0.7),
    makeTierPreset({ tr: 'Geç alınan', en: 'Late booking' }, 1.2, 0.17, 0.8, 0.9),
    makeTierPreset({ tr: 'Son dakika', en: 'Last minute' }, 1.45, 0.11, 0.6, 1),
  ],
};

export interface PricingInput {
  /** Sefer başına satılabilir koltuk (ya da araç) sayısı. */
  capacity: number;
  baseFareEur: number;
  tierCount: TierCount;
  /** Fiyat esnekliği (pozitif sayı; 1,1 → fiyat %1 artınca talep ≈ %1,1 düşer). */
  elasticity: number;
  expectedLoadFactorPct: number;
  /** Koltuk koruma (EMSR-b) açık mı? */
  protection: boolean;
  /** Talep değişkenlik katsayısı (σ/μ), varsayılan 0,35. */
  demandCv?: number;
}

export interface TierRow {
  index: number;
  nameTr: string;
  multiplier: number;
  priceEur: number;
  /** Bu fiyatta beklenen (kısıtsız) talep. */
  demand: number;
  /** Bu kademenin satışa açık kaldığı azami toplam doluluk (koltuk). */
  bookingLimit: number;
  /** Bu kademeden esirgenip üst kademelere ayrılan koltuk. */
  protectedSeats: number;
  /** Beklenen satış (tahsis edilen koltuk). */
  seats: number;
  revenueEur: number;
  /** Doluluk aralığı (satış sırasıyla), % */
  fillFromPct: number;
  fillToPct: number;
}

export interface PricingResult {
  input: Required<PricingInput>;
  capacity: number;
  potentialDemand: number;
  tiers: TierRow[];
  totalSeats: number;
  totalRevenueEur: number;
  avgTicketEur: number;
  loadFactorPct: number;
  singleSeats: number;
  singleRevenueEur: number;
  gainEur: number;
  gainPct: number;
}

function normalizeInput(input: PricingInput): Required<PricingInput> {
  const tierCount: TierCount = input.tierCount === 4 || input.tierCount === 5 ? input.tierCount : 3;
  return {
    capacity: Math.max(0, Math.floor(finiteOr(input.capacity, 0))),
    baseFareEur: Math.max(0, finiteOr(input.baseFareEur, 0)),
    tierCount,
    elasticity: clamp(finiteOr(input.elasticity, 0), 0, 5),
    expectedLoadFactorPct: clamp(finiteOr(input.expectedLoadFactorPct, 0), 0, 100),
    protection: Boolean(input.protection),
    demandCv: clamp(finiteOr(input.demandCv ?? 0.35, 0.35), 0, 2),
  };
}

export function computeTierPricing(raw: PricingInput): PricingResult {
  const input = normalizeInput(raw);
  const presets = TIER_PRESETS[input.tierCount];
  const n = presets.length;
  const C = input.capacity;
  const D0 = C * (input.expectedLoadFactorPct / 100);

  const prices = presets.map((p) => Math.round(input.baseFareEur * p.multiplier));
  const demand = presets.map(
    (p) => D0 * p.demandShare * Math.pow(p.multiplier, -input.elasticity * p.sensitivity)
  );

  // Kademe limitleri (satış sırasıyla indeks 0 = en ucuz)
  const bookingLimit: number[] = new Array(n).fill(C);
  const protectedSeats: number[] = new Array(n).fill(0);
  if (input.protection) {
    for (let k = n - 1; k >= 1; k--) {
      // Üst kümesi: k..n-1 ; alt komşu: k-1
      let mu = 0;
      let variance = 0;
      let revWeighted = 0;
      for (let i = k; i < n; i++) {
        mu += demand[i];
        variance += Math.pow(input.demandCv * demand[i], 2);
        revWeighted += prices[i] * demand[i];
      }
      let y = 0;
      if (mu > 0) {
        const fBar = revWeighted / mu;
        if (fBar > 0) {
          const r = prices[k - 1] / fBar;
          y = mu + Math.sqrt(variance) * invNormCdf(1 - clamp(r, 0, 1));
        }
      }
      y = clamp(y, 0, C);
      protectedSeats[k - 1] = y;
      bookingLimit[k - 1] = C - y;
    }
  } else {
    for (let i = 0; i < n; i++) bookingLimit[i] = C * presets[i].fillCeiling;
  }
  bookingLimit[n - 1] = C;

  // Satış: en ucuz kademe önce gelir; her kademe toplam doluluk kendi limitine erişene dek satar.
  const soldFloat: number[] = new Array(n).fill(0);
  let cum = 0;
  for (let i = 0; i < n; i++) {
    soldFloat[i] = Math.min(demand[i], Math.max(0, bookingLimit[i] - cum));
    cum += soldFloat[i];
  }
  const seats = soldFloat.map((s) => Math.round(s));
  let total = seats.reduce((a, b) => a + b, 0);
  for (let i = 0; total > C && i < n * 4; i++) {
    const idx = i % n;
    if (seats[idx] > 0) {
      seats[idx] -= 1;
      total -= 1;
    }
  }

  let fillCum = 0;
  const tiers: TierRow[] = presets.map((p, i) => {
    const from = C > 0 ? (fillCum / C) * 100 : 0;
    fillCum += seats[i];
    const to = C > 0 ? (fillCum / C) * 100 : 0;
    return {
      index: i,
      nameTr: p.nameTr,
      multiplier: p.multiplier,
      priceEur: prices[i],
      demand: demand[i],
      bookingLimit: bookingLimit[i],
      protectedSeats: protectedSeats[i],
      seats: seats[i],
      revenueEur: prices[i] * seats[i],
      fillFromPct: from,
      fillToPct: to,
    };
  });

  const totalSeats = tiers.reduce((a, t) => a + t.seats, 0);
  const totalRevenueEur = tiers.reduce((a, t) => a + t.revenueEur, 0);
  const singleSeats = Math.round(Math.min(D0, C));
  const singleRevenueEur = singleSeats * input.baseFareEur;
  const gainEur = totalRevenueEur - singleRevenueEur;

  return {
    input,
    capacity: C,
    potentialDemand: D0,
    tiers,
    totalSeats,
    totalRevenueEur,
    avgTicketEur: totalSeats > 0 ? totalRevenueEur / totalSeats : 0,
    loadFactorPct: C > 0 ? (totalSeats / C) * 100 : 0,
    singleSeats,
    singleRevenueEur,
    gainEur,
    gainPct: singleRevenueEur > 0 ? (gainEur / singleRevenueEur) * 100 : 0,
  };
}

/* -------------------------------------------------------------------------- */
/*  Navlun (araç / kargo)                                                     */
/* -------------------------------------------------------------------------- */

export type FreightClassId = 'car' | 'minibus' | 'truck';

export interface FreightClassSpec {
  id: FreightClassId;
  nameTr: string;
  /** Otomobil eşdeğeri (güverte alanı) */
  carEquivalent: number;
  /** Araç güvertesinin bu sınıfa ayrılan payı (otomobil eşdeğeri üzerinden) */
  deckShare: number;
  /** Otomobil taban navlununa göre çarpan */
  fareFactor: number;
}

/** Referans model katsayıları: gerçek navlun tarifesi değildir. */
export const FREIGHT_CLASSES: readonly FreightClassSpec[] = [
  {
    id: 'car',
    get nameTr() {
      return pickLocaleText({ tr: 'Otomobil', en: 'Passenger car' });
    },
    carEquivalent: 1,
    deckShare: 0.7,
    fareFactor: 1,
  },
  {
    id: 'minibus',
    get nameTr() {
      return pickLocaleText({ tr: 'Minibüs', en: 'Minibus / van' });
    },
    carEquivalent: 2,
    deckShare: 0.12,
    fareFactor: 1.8,
  },
  {
    id: 'truck',
    get nameTr() {
      return pickLocaleText({ tr: 'TIR', en: 'HGV / Truck' });
    },
    carEquivalent: 4,
    deckShare: 0.18,
    fareFactor: 3.5,
  },
];

/** Otomobil taban navlunu = ortalama yolcu bileti × bu katsayı (referans model). */
export const CAR_FARE_TO_PAX_FARE_RATIO = 3;

export interface FreightClassResult {
  spec: FreightClassSpec;
  baseFareEur: number;
  result: PricingResult;
}

export interface FreightPricingResult {
  carriesVehicles: boolean;
  deckCapacityCarEq: number;
  classes: FreightClassResult[];
  totalVehicles: number;
  totalRevenueEur: number;
  singleRevenueEur: number;
  gainEur: number;
  gainPct: number;
}

export function computeFreightPricing(params: {
  carCapacity: number;
  paxBaseFareEur: number;
  tierCount: TierCount;
  elasticity: number;
  expectedLoadFactorPct: number;
  protection: boolean;
}): FreightPricingResult {
  const deck = Math.max(0, Math.floor(finiteOr(params.carCapacity, 0)));
  const carFare = Math.max(0, finiteOr(params.paxBaseFareEur, 0)) * CAR_FARE_TO_PAX_FARE_RATIO;
  const classes: FreightClassResult[] = FREIGHT_CLASSES.map((spec) => {
    const baseFareEur = Math.round(carFare * spec.fareFactor);
    const cap = Math.floor((deck * spec.deckShare) / spec.carEquivalent);
    return {
      spec,
      baseFareEur,
      result: computeTierPricing({
        capacity: cap,
        baseFareEur,
        tierCount: params.tierCount,
        elasticity: params.elasticity,
        expectedLoadFactorPct: params.expectedLoadFactorPct,
        protection: params.protection,
      }),
    };
  });
  const totalRevenueEur = classes.reduce((a, c) => a + c.result.totalRevenueEur, 0);
  const singleRevenueEur = classes.reduce((a, c) => a + c.result.singleRevenueEur, 0);
  return {
    carriesVehicles: deck > 0,
    deckCapacityCarEq: deck,
    classes,
    totalVehicles: classes.reduce((a, c) => a + c.result.totalSeats, 0),
    totalRevenueEur,
    singleRevenueEur,
    gainEur: totalRevenueEur - singleRevenueEur,
    gainPct: singleRevenueEur > 0 ? ((totalRevenueEur - singleRevenueEur) / singleRevenueEur) * 100 : 0,
  };
}
