/**
 * What-If motoru: yakıt, doluluk, hız ve rüzgâr kaydırıcılarından anlık sefer ekonomisi.
 * Saf TypeScript, deterministik.
 *
 * Basit ve açıklanmış kurallar:
 *  - Yakıt/saat = baz yakıt/saat × (hız / servis hızı)³            (kübik ilişki)
 *  - Dalga (m) ≈ 0,0246 × (rüzgâr m/sn)² × 0,7                      (tam gelişmiş deniz formülü ×
 *    Ege'nin sınırlı açık su mesafesi için 0,7 katsayı; kaba tahmin, tahmin servisi değildir)
 *  - Dalga gemi sınırını aşarsa sefer yapılamaz; sınırın %80'inden sonra "sınıra yakın" uyarısı.
 *  - Dalga hızı düşürür: kayıp = %10 × (dalga / sınır)²  (en çok %10)
 *  - Günlük gidiş-dönüş = min(planlanan, 15,5 saatlik çalışma penceresine sığan)
 *  - Karbon ve liman gideri çekirdek hesapla aynı katsayıları kullanır (3,206 t CO₂/t yakıt;
 *    AB ETS birim fiyatı sağlanmadığında uydurulmaz, 0 € olarak bırakılır ve `etsPriceKnown: false` bildirilir).
 */
import { clamp, finiteOr } from './mathUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

export const OPERATING_WINDOW_HOURS = 15.5;
export const CO2_TONS_PER_TON_FUEL = 3.206;
export const KNOT_TO_MS = 0.514444;
export const WAVE_FROM_WIND_COEFF = 0.0246;
export const WAVE_FETCH_FACTOR = 0.7;
export const MAX_WAVE_SPEED_LOSS = 0.1;
export const NEAR_LIMIT_RATIO = 0.8;

export interface WhatIfBase {
  distanceNm: number;
  paxCapacity: number;
  serviceSpeedKnots: number;
  fuelBurnKgPerHourAtService: number;
  maxSpeedKnots: number;
  turnaroundMin: number;
  scheduledRoundTrips: number;
  fareEur: number;
  maxWaveLimitMeters: number;
  /** AB karbon kapsamı: 0, 0,5 veya 1 */
  etsScopeRatio: number;
  /** Sağlanan AB ETS birim fiyatı (€/t CO₂); girilmezse uydurulmaz (null → 0 €). */
  etsPriceEurPerTonCo2?: number | null;
  fixedDailyCostEur: number;
  portDuesPerRoundTripEur: number;
}

export interface WhatIfInput {
  fuelPriceEurPerTon: number;
  loadFactorPct: number;
  speedKnots: number;
  windKnots: number;
  /** İsteğe bağlı canlı/kullanıcı AB ETS birim fiyatı (€/t CO₂). */
  etsPriceEurPerTonCo2?: number | null;
}

export type WaveStatus = 'ok' | 'near' | 'cancel';

export interface WhatIfResult {
  input: WhatIfInput;
  waveHeightMeters: number;
  waveLimitMeters: number;
  waveRatio: number;
  waveStatus: WaveStatus;
  speedLossPct: number;
  effectiveSpeedKnots: number;
  oneWayMinutes: number;
  roundTripHours: number;
  feasibleRoundTrips: number;
  roundTripsPerDay: number;
  fuelKgPerHour: number;
  /** Tek yön sefer başına yakıt (kg) */
  fuelPerTripKg: number;
  dailyFuelKg: number;
  dailyFuelCostEur: number;
  dailyEtsCostEur: number;
  /** Hesapta kullanılan AB ETS birim fiyatı (€/t CO₂); sağlanmadıysa null. */
  etsPriceEurPerTonCo2: number | null;
  /** AB ETS birim fiyatı gerçek bir girdiden geldiyse true, girilmediyse false. */
  etsPriceKnown: boolean;
  dailyPortDuesEur: number;
  dailyFixedCostEur: number;
  dailyTotalCostEur: number;
  dailyGrossRevenueEur: number;
  /** Planlanan (sefer yapılırsa) günlük net marj */
  plannedDailyMarginEur: number;
  /** Sefer iptal ise yalnızca sabit gider kalır */
  dailyNetMarginEur: number;
  cancelled: boolean;
  /** Ham başa-baş doluluk (%), 100'ü aşabilir */
  breakevenRawPct: number;
  breakevenLoadFactorPct: number;
  breakevenReachable: boolean;
  belowBreakeven: boolean;
  seatsPerDay: number;
}

export function waveFromWind(windKnots: number): number {
  const u = Math.max(0, finiteOr(windKnots, 0)) * KNOT_TO_MS;
  return WAVE_FROM_WIND_COEFF * u * u * WAVE_FETCH_FACTOR;
}

export function computeWhatIf(base: WhatIfBase, raw: WhatIfInput): WhatIfResult {
  const input: WhatIfInput = {
    fuelPriceEurPerTon: Math.max(0, finiteOr(raw.fuelPriceEurPerTon, 0)),
    loadFactorPct: clamp(finiteOr(raw.loadFactorPct, 0), 0, 100),
    speedKnots: clamp(finiteOr(raw.speedKnots, base.serviceSpeedKnots), 1, 80),
    windKnots: clamp(finiteOr(raw.windKnots, 0), 0, 80),
  };
  const limit = Math.max(0.1, base.maxWaveLimitMeters);
  const wave = waveFromWind(input.windKnots);
  const ratio = wave / limit;
  const waveStatus: WaveStatus = wave > limit ? 'cancel' : ratio >= NEAR_LIMIT_RATIO ? 'near' : 'ok';
  const loss = MAX_WAVE_SPEED_LOSS * Math.pow(Math.min(1, ratio), 2);
  const eff = input.speedKnots * (1 - loss);
  const dist = Math.max(0.1, base.distanceNm);
  const oneWayH = dist / eff;
  const rtH = 2 * oneWayH + (2 * base.turnaroundMin) / 60;
  const feasible = Math.max(0, Math.floor(OPERATING_WINDOW_HOURS / rtH));
  const trips = Math.max(0, Math.min(Math.round(base.scheduledRoundTrips), feasible));

  const ref = Math.max(1, base.serviceSpeedKnots);
  const fuelHr = base.fuelBurnKgPerHourAtService * Math.pow(input.speedKnots / ref, 3);
  const fuelPerTrip = fuelHr * oneWayH;
  const dailyFuelKg = fuelPerTrip * 2 * trips;
  const dailyFuelCost = (dailyFuelKg / 1000) * input.fuelPriceEurPerTon;
  const rawEtsPrice = raw.etsPriceEurPerTonCo2 ?? base.etsPriceEurPerTonCo2;
  const etsPriceEurPerTonCo2 =
    typeof rawEtsPrice === 'number' && Number.isFinite(rawEtsPrice) && rawEtsPrice >= 0 ? rawEtsPrice : null;
  const etsPriceKnown = etsPriceEurPerTonCo2 !== null;
  const dailyEts =
    etsPriceEurPerTonCo2 !== null
      ? (dailyFuelKg / 1000) * CO2_TONS_PER_TON_FUEL * base.etsScopeRatio * etsPriceEurPerTonCo2
      : 0;
  const dailyDues = base.portDuesPerRoundTripEur * trips;
  const dailyFixed = base.fixedDailyCostEur;
  const totalCost = dailyFuelCost + dailyEts + dailyDues + dailyFixed;
  const seatsPerDay = base.paxCapacity * 2 * trips;
  const revenue = seatsPerDay * (input.loadFactorPct / 100) * base.fareEur;
  const planned = revenue - totalCost;
  const cancelled = waveStatus === 'cancel';
  const beRaw =
    seatsPerDay > 0 && base.fareEur > 0 ? (totalCost / (base.fareEur * seatsPerDay)) * 100 : Infinity;
  const beReachable = Number.isFinite(beRaw) && beRaw <= 100;

  return {
    input,
    waveHeightMeters: wave,
    waveLimitMeters: limit,
    waveRatio: ratio,
    waveStatus,
    speedLossPct: loss * 100,
    effectiveSpeedKnots: eff,
    oneWayMinutes: oneWayH * 60,
    roundTripHours: rtH,
    feasibleRoundTrips: feasible,
    roundTripsPerDay: trips,
    fuelKgPerHour: fuelHr,
    fuelPerTripKg: fuelPerTrip,
    dailyFuelKg,
    dailyFuelCostEur: dailyFuelCost,
    dailyEtsCostEur: dailyEts,
    etsPriceEurPerTonCo2,
    etsPriceKnown,
    dailyPortDuesEur: dailyDues,
    dailyFixedCostEur: dailyFixed,
    dailyTotalCostEur: totalCost,
    dailyGrossRevenueEur: revenue,
    plannedDailyMarginEur: planned,
    dailyNetMarginEur: cancelled ? -dailyFixed : planned,
    cancelled,
    breakevenRawPct: beRaw,
    breakevenLoadFactorPct: Number.isFinite(beRaw) ? Math.min(100, beRaw) : 100,
    breakevenReachable: beReachable,
    belowBreakeven: !beReachable || input.loadFactorPct < beRaw,
    seatsPerDay,
  };
}

/**
 * AB Direktifi (AB) 2023/959 denizcilik ETS kapsamındaki 27 AB üye ülkesi + 3 AEA (IS, LI, NO) ISO-3166-1 alpha-2 kodu.
 */
export const EU_EEA_COUNTRIES: ReadonlySet<string> = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO',
]);

/**
 * AB ETS kapsam oranı (Direktif (AB) 2023/959 Madde 3ga):
 * - Her iki liman AB/AEA içindeyse: %100 (`1.0`)
 * - Limanlardan yalnız biri AB/AEA içindeyse: %50 (`0.5`)
 * - Her iki liman AB/AEA dışındaysa: %0 (`0`)
 */
export function computeEuEtsScopeRatio(
  originCountry?: string,
  destinationCountry?: string
): 0 | 0.5 | 1 {
  const origEu = EU_EEA_COUNTRIES.has((originCountry ?? '').trim().toUpperCase()) ? 1 : 0;
  const destEu = EU_EEA_COUNTRIES.has((destinationCountry ?? '').trim().toUpperCase()) ? 1 : 0;
  const euPorts = origEu + destEu;
  return euPorts === 2 ? 1 : euPorts === 1 ? 0.5 : 0;
}

/** Düz verilerden baz parametreleri kurar (gemi verilmezse nötr hızlı feribot referans zarfı kullanılır). */
export function deriveWhatIfBase(args: {
  distanceNm: number;
  originCountry?: string;
  destinationCountry?: string;
  vessel?: {
    paxCapacity: number;
    serviceSpeedKnots: number;
    maxSpeedKnots?: number;
    fuelBurnKgPerHourAtService: number;
    grossTonnage: number;
  } | null;
  turnaroundMin?: number;
  scheduledRoundTrips?: number;
  fareEur: number;
  maxWaveLimitMeters?: number;
  etsPriceEurPerTonCo2?: number | null;
}): WhatIfBase {
  const v = args.vessel ?? null;
  const gt = v?.grossTonnage ?? 431;
  return {
    distanceNm: args.distanceNm,
    paxCapacity: v?.paxCapacity ?? 449,
    serviceSpeedKnots: v?.serviceSpeedKnots ?? 28.5,
    fuelBurnKgPerHourAtService: v?.fuelBurnKgPerHourAtService ?? 760,
    maxSpeedKnots: v?.maxSpeedKnots ?? 32,
    turnaroundMin: args.turnaroundMin ?? 35,
    scheduledRoundTrips: args.scheduledRoundTrips ?? 2,
    fareEur: args.fareEur,
    maxWaveLimitMeters: args.maxWaveLimitMeters ?? 2.5,
    etsScopeRatio: computeEuEtsScopeRatio(args.originCountry, args.destinationCountry),
    etsPriceEurPerTonCo2: args.etsPriceEurPerTonCo2 ?? null,
    fixedDailyCostEur: gt > 3000 ? 4600 : 1450,
    portDuesPerRoundTripEur: gt > 3000 ? 1480 : 490,
  };
}

/* -------------------------------------------------------------------------- */
/*  Senaryo kıyaslama (A/B)                                                   */
/* -------------------------------------------------------------------------- */

export interface ScenarioPreset {
  id: 'base' | 'harsh_meltem' | 'fuel_up' | 'high_season';
  nameTr: string;
  descriptionTr: string;
  apply: (base: WhatIfInput) => WhatIfInput;
}

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: 'base',
    get nameTr() {
      return pickLocaleText({ tr: 'Baz', en: 'Baseline', el: 'Βασικό', fr: 'Référence' });
    },
    get descriptionTr() {
      return pickLocaleText({ tr: 'Mevcut kaydırıcı değerleri.', en: 'Current slider values.' });
    },
    apply: (b) => ({ ...b }),
  },
  {
    id: 'harsh_meltem',
    get nameTr() {
      return pickLocaleText({ tr: 'Sert Meltem', en: 'Strong Meltemi' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Rüzgâr 22 kn, hız %10 düşük.',
        en: 'Wind 22 kn, speed reduced by 10%.',
      });
    },
    apply: (b) => ({ ...b, windKnots: 22, speedKnots: Math.round(b.speedKnots * 0.9 * 10) / 10 }),
  },
  {
    id: 'fuel_up',
    get nameTr() {
      return pickLocaleText({ tr: 'Yakıt +%20', en: 'Fuel +20%' });
    },
    get descriptionTr() {
      return pickLocaleText({ tr: 'Yakıt fiyatı %20 yüksek.', en: 'Fuel price 20% higher.' });
    },
    apply: (b) => ({ ...b, fuelPriceEurPerTon: Math.round(b.fuelPriceEurPerTon * 1.2) }),
  },
  {
    id: 'high_season',
    get nameTr() {
      return pickLocaleText({ tr: 'Yüksek Sezon', en: 'Peak Season' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Doluluk %92, rüzgâr zayıf.',
        en: '92% load factor, light wind.',
      });
    },
    apply: (b) => ({ ...b, loadFactorPct: 92, windKnots: Math.min(b.windKnots, 10) }),
  },
];

export interface CompareRow {
  key: 'oneWayMinutes' | 'fuelPerTripKg' | 'dailyNetMarginEur' | 'breakevenLoadFactorPct';
  labelTr: string;
  unitTr: string;
  a: number;
  b: number;
  /** B − A */
  delta: number;
  higherIsBetter: boolean;
  better: 'A' | 'B' | 'tie';
}

export interface ScenarioComparison {
  rows: CompareRow[];
  best: 'A' | 'B' | 'tie';
  marginDeltaEur: number;
}

export function compareScenarios(a: WhatIfResult, b: WhatIfResult): ScenarioComparison {
  const spec: Omit<CompareRow, 'a' | 'b' | 'delta' | 'better'>[] = [
    {
      key: 'oneWayMinutes',
      labelTr: pickLocaleText({ tr: 'Sefer süresi', en: 'Crossing time' }),
      unitTr: pickLocaleText({ tr: 'dk', en: 'min' }),
      higherIsBetter: false,
    },
    {
      key: 'fuelPerTripKg',
      labelTr: pickLocaleText({ tr: 'Yakıt (sefer başı)', en: 'Fuel (per trip)' }),
      unitTr: 'kg',
      higherIsBetter: false,
    },
    {
      key: 'dailyNetMarginEur',
      labelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }),
      unitTr: '€',
      higherIsBetter: true,
    },
    {
      key: 'breakevenLoadFactorPct',
      labelTr: pickLocaleText({ tr: 'Başa-baş doluluk', en: 'Break-even load factor' }),
      unitTr: '%',
      higherIsBetter: false,
    },
  ];
  const rows: CompareRow[] = spec.map((s) => {
    const av = a[s.key];
    const bv = b[s.key];
    const delta = bv - av;
    const eps = 1e-9;
    const better: CompareRow['better'] =
      Math.abs(delta) < eps ? 'tie' : (delta > 0) === s.higherIsBetter ? 'B' : 'A';
    return { ...s, a: av, b: bv, delta, better };
  });
  const md = b.dailyNetMarginEur - a.dailyNetMarginEur;
  return {
    rows,
    best: Math.abs(md) < 0.5 ? 'tie' : md > 0 ? 'B' : 'A',
    marginDeltaEur: md,
  };
}
