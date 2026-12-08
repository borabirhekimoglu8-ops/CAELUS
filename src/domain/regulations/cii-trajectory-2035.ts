/**
 * CAELUS OS · Dalga 2 · Modül 8b — 2026–2035 CII Harf Notu Yörüngesi & Retrofit ROI Motoru
 *
 * Mevzuat kaynakları (MARPOL Ek VI):
 *   • Referans çizgi  CII_ref = a · Kapasite^(−c)            — MEPC.353(78) (G2)
 *   • Derece sınırları exp(d1..d4) × CII_req                  — MEPC.354(78) (G4)
 *   • İndirim faktörü Z: 2023–2026 = 5/7/9/11 %               — MEPC.338(76) (G3)
 *                         2027–2030 = 13,625/16,25/18,875/21,5 % — MEPC.400(83) (G3 tadili)
 *   • CO2 dönüşüm faktörleri C_F (t-CO2 / t-yakıt)            — MEPC.364(79) (EEDI hesap kılavuzu)
 *   • D notu 3 ardışık yıl veya E notu ⇒ SEEMP düzeltici eylem planı (Ek VI Kural 28)
 *   • AB ETS deniz kapsamı geçiş: 2024 %40, 2025 %70, 2026+ %100  — Direktif (AB) 2023/959
 *
 * ⚠ 2031–2035 Z faktörleri IMO tarafından KABUL EDİLMEMİŞTİR. Varsayılan olarak 2027–2030
 *   eğimiyle (+2,625 puan/yıl) doğrusal uzatılır ve her yıl `zSource: 'extrapolated'` ile işaretlenir.
 */
import { roundTo } from '../math/stats';
import { pickLocaleText } from '../../i18n/activeLocale';

export type CiiShipType = 'bulk_carrier' | 'tanker' | 'container' | 'general_cargo' | 'ro_ro_passenger' | 'cruise_passenger';
export type MarineFuel = 'HFO' | 'LFO' | 'MDO_MGO' | 'LNG' | 'LPG_PROPANE' | 'LPG_BUTANE' | 'METHANOL' | 'ETHANOL';
export type CiiGrade = 'A' | 'B' | 'C' | 'D' | 'E';

export const FUEL_CF: Record<MarineFuel, number> = {
  HFO: 3.114,
  LFO: 3.151,
  MDO_MGO: 3.206,
  LNG: 2.75,
  LPG_PROPANE: 3.0,
  LPG_BUTANE: 3.03,
  METHANOL: 1.375,
  ETHANOL: 1.913,
};

interface RefLine {
  a: number;
  c: number;
  capacityMetric: 'DWT' | 'GT';
  capacityCap?: number;
}

/** MEPC.353(78) Tablo 1 (doğrulanmış alt küme). */
export function referenceLineParams(type: CiiShipType, capacity: number): RefLine {
  switch (type) {
    case 'bulk_carrier':
      return { a: 4745, c: 0.622, capacityMetric: 'DWT', capacityCap: 279_000 };
    case 'tanker':
      return { a: 5247, c: 0.61, capacityMetric: 'DWT' };
    case 'container':
      return { a: 1984, c: 0.489, capacityMetric: 'DWT' };
    case 'general_cargo':
      return capacity >= 20_000 ? { a: 31948, c: 0.792, capacityMetric: 'DWT' } : { a: 588, c: 0.3885, capacityMetric: 'DWT' };
    case 'ro_ro_passenger':
      return { a: 2023, c: 0.46, capacityMetric: 'GT' };
    case 'cruise_passenger':
      return { a: 930, c: 0.383, capacityMetric: 'GT' };
  }
}

/** MEPC.354(78) — exp(d1), exp(d2), exp(d3), exp(d4). */
export const RATING_BOUNDARIES: Record<CiiShipType, [number, number, number, number]> = {
  bulk_carrier: [0.86, 0.94, 1.06, 1.18],
  tanker: [0.82, 0.93, 1.08, 1.28],
  container: [0.83, 0.94, 1.07, 1.19],
  general_cargo: [0.83, 0.94, 1.06, 1.19],
  ro_ro_passenger: [0.76, 0.92, 1.14, 1.3],
  cruise_passenger: [0.87, 0.95, 1.06, 1.16],
};

export const ADOPTED_Z_FACTORS: Record<number, number> = {
  2023: 5, 2024: 7, 2025: 9, 2026: 11, 2027: 13.625, 2028: 16.25, 2029: 18.875, 2030: 21.5,
};
export const Z_EXTRAPOLATION_STEP = 2.625;

export function zFactor(year: number, overrides?: Record<number, number>): { z: number; source: 'adopted' | 'extrapolated' | 'override' } {
  if (overrides && overrides[year] !== undefined) return { z: overrides[year], source: 'override' };
  if (ADOPTED_Z_FACTORS[year] !== undefined) return { z: ADOPTED_Z_FACTORS[year], source: 'adopted' };
  if (year > 2030) return { z: ADOPTED_Z_FACTORS[2030] + Z_EXTRAPOLATION_STEP * (year - 2030), source: 'extrapolated' };
  return { z: 0, source: 'adopted' }; // 2019–2022: indirim yok
}

export function euEtsPhaseIn(year: number): number {
  if (year < 2024) return 0;
  if (year === 2024) return 0.4;
  if (year === 2025) return 0.7;
  return 1;
}

export function ciiReference(type: CiiShipType, capacity: number): number {
  const p = referenceLineParams(type, capacity);
  const cap = p.capacityCap ? Math.min(capacity, p.capacityCap) : capacity;
  return p.a * Math.pow(cap, -p.c);
}

export function gradeCii(type: CiiShipType, attained: number, required: number): CiiGrade {
  const [d1, d2, d3, d4] = RATING_BOUNDARIES[type];
  const r = attained / required;
  if (r <= d1) return 'A';
  if (r <= d2) return 'B';
  if (r <= d3) return 'C';
  if (r <= d4) return 'D';
  return 'E';
}

export interface RetrofitMeasure {
  id: string;
  nameTr: string;
  capexEur: number;
  fuelSavingPct: number;
  startYear: number;
  annualOpexEur?: number;
}

export interface CiiTrajectoryInput {
  shipType: CiiShipType;
  /** DWT veya GT (gemi tipine göre; bkz. referenceLineParams().capacityMetric). */
  capacity: number;
  baselineYear: number;
  annualDistanceNm: number;
  annualFuelTonnes: Partial<Record<MarineFuel, number>>;
  /** Yıllık operasyonel bozulma (karina kirlenmesi/yaşlanma), % / yıl. */
  annualDriftPct?: number;
  fuelPriceEurPerTon: number;
  euEtsPriceEurPerTco2: number;
  /** AB ETS kapsamındaki emisyon payı (iç sefer 1,0; AB dışı sefer 0,5; kapsam dışı 0). */
  euEtsCoverageShare: number;
  retrofits: RetrofitMeasure[];
  discountRatePct: number;
  startYear?: number;
  endYear?: number;
  zFactorOverrides?: Record<number, number>;
}

export interface CiiYearRow {
  year: number;
  z: number;
  zSource: 'adopted' | 'extrapolated' | 'override';
  requiredCii: number;
  attainedCiiNoAction: number;
  gradeNoAction: CiiGrade;
  attainedCiiWithRetrofit: number;
  gradeWithRetrofit: CiiGrade;
  co2TonnesNoAction: number;
  co2TonnesWithRetrofit: number;
  etsCostNoActionEur: number;
  etsCostWithRetrofitEur: number;
  netSavingEur: number;
}

export interface RoiSummary {
  totalCapexEur: number;
  npvEur: number;
  irrPct: number | null;
  simplePaybackYear: number | null;
  cumulativeSavingEur: number;
}

export interface CiiTrajectoryResult {
  referenceCii: number;
  capacityMetric: 'DWT' | 'GT';
  rows: CiiYearRow[];
  correctiveActionPlanYearsNoAction: number[];
  correctiveActionPlanYearsWithRetrofit: number[];
  roiCombined: RoiSummary;
  roiPerMeasure: { id: string; nameTr: string; roi: RoiSummary }[];
  assumptionsTr: string[];
}

function co2Tonnes(fuel: Partial<Record<MarineFuel, number>>, mult: number): number {
  let s = 0;
  for (const [k, t] of Object.entries(fuel) as [MarineFuel, number][]) s += (t ?? 0) * mult * FUEL_CF[k];
  return s;
}

function fuelTotal(fuel: Partial<Record<MarineFuel, number>>): number {
  return Object.values(fuel).reduce((s, t) => s + (t ?? 0), 0);
}

export function irr(cashflows: number[]): number | null {
  const npv = (r: number) => cashflows.reduce((s, cf, t) => s + cf / Math.pow(1 + r, t), 0);
  let lo = -0.99;
  let hi = 10;
  let flo = npv(lo);
  const fhi = npv(hi);
  if (Number.isNaN(flo) || flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (fm * flo < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

function capFlags(grades: { year: number; g: CiiGrade }[]): number[] {
  const out: number[] = [];
  let dRun = 0;
  for (const { year, g } of grades) {
    dRun = g === 'D' ? dRun + 1 : 0;
    if (g === 'E' || dRun >= 3) out.push(year);
  }
  return out;
}

function simulate(input: CiiTrajectoryInput, measures: RetrofitMeasure[]): { rows: CiiYearRow[]; roi: RoiSummary } {
  const start = input.startYear ?? 2026;
  const end = input.endYear ?? 2035;
  const ref = ciiReference(input.shipType, input.capacity);
  // Elde edilen CII gerçek kapasiteyle hesaplanır (kapasite tavanı yalnız referans çizgide uygulanır).
  const capForCii = input.capacity;
  let grossSaving = 0;
  const drift = (input.annualDriftPct ?? 0) / 100;
  const fuelT = fuelTotal(input.annualFuelTonnes);
  const r = input.discountRatePct / 100;
  const rows: CiiYearRow[] = [];
  const cash: number[] = [];
  let payback: number | null = null;
  const capexAt = (y: number) => measures.filter((m) => m.startYear === y).reduce((s, m) => s + m.capexEur, 0);
  const capexBefore = measures.filter((m) => m.startYear < start).reduce((s, m) => s + m.capexEur, 0);
  const totalMeasureCapex = measures.reduce((s, m) => s + m.capexEur, 0);
  const earliestMeasureYear = measures.length ? Math.min(...measures.map((m) => m.startYear)) : Infinity;
  let cumulative = -capexBefore;
  let incurredCapex = capexBefore;
  let npv = -capexBefore;
  cash.push(-capexBefore);
  for (let y = start; y <= end; y++) {
    const { z, source } = zFactor(y, input.zFactorOverrides);
    const required = ref * (1 - z / 100);
    const driftMult = Math.pow(1 + drift, y - input.baselineYear);
    const active = measures.filter((m) => m.startYear <= y);
    const retroMult = active.reduce((p, m) => p * (1 - m.fuelSavingPct / 100), 1);
    const co2No = co2Tonnes(input.annualFuelTonnes, driftMult);
    const co2Re = co2Tonnes(input.annualFuelTonnes, driftMult * retroMult);
    const attNo = (co2No * 1e6) / (capForCii * input.annualDistanceNm);
    const attRe = (co2Re * 1e6) / (capForCii * input.annualDistanceNm);
    const etsFactor = input.euEtsCoverageShare * euEtsPhaseIn(y) * input.euEtsPriceEurPerTco2;
    const etsNo = co2No * etsFactor;
    const etsRe = co2Re * etsFactor;
    const fuelSaving = fuelT * driftMult * (1 - retroMult) * input.fuelPriceEurPerTon;
    const opex = active.reduce((s, m) => s + (m.annualOpexEur ?? 0), 0);
    const netSaving = fuelSaving + (etsNo - etsRe) - opex;
    const yearCapex = capexAt(y);
    incurredCapex += yearCapex;
    const flow = netSaving - yearCapex;
    const t = y - start + 1;
    npv += flow / Math.pow(1 + r, t);
    cash.push(flow);
    cumulative += flow;
    grossSaving += netSaving;
    if (cumulative < 0) {
      payback = null;
    } else if (
      payback === null &&
      measures.length > 0 &&
      y >= earliestMeasureYear &&
      (totalMeasureCapex === 0 || incurredCapex > 0) &&
      cumulative >= 0
    ) {
      payback = y;
    }
    rows.push({
      year: y,
      z,
      zSource: source,
      requiredCii: roundTo(required, 4),
      attainedCiiNoAction: roundTo(attNo, 4),
      gradeNoAction: gradeCii(input.shipType, attNo, required),
      attainedCiiWithRetrofit: roundTo(attRe, 4),
      gradeWithRetrofit: gradeCii(input.shipType, attRe, required),
      co2TonnesNoAction: roundTo(co2No, 2),
      co2TonnesWithRetrofit: roundTo(co2Re, 2),
      etsCostNoActionEur: roundTo(etsNo, 2),
      etsCostWithRetrofitEur: roundTo(etsRe, 2),
      netSavingEur: roundTo(netSaving, 2),
    });
  }
  const totalCapex = measures.reduce((s, m) => s + m.capexEur, 0);
  return {
    rows,
    roi: {
      totalCapexEur: totalCapex,
      npvEur: roundTo(npv, 2),
      irrPct: measures.length ? (() => { const v = irr(cash); return v === null ? null : roundTo(v * 100, 2); })() : null,
      simplePaybackYear: payback,
      cumulativeSavingEur: roundTo(grossSaving, 2),
    },
  };
}

export function projectCiiTrajectory(input: CiiTrajectoryInput): CiiTrajectoryResult {
  if (!(input.capacity > 0 && input.annualDistanceNm > 0)) {
    throw new RangeError(pickLocaleText({ tr: 'capacity ve annualDistanceNm > 0 olmalı', en: 'capacity and annualDistanceNm must be > 0' }));
  }
  if (!(input.euEtsCoverageShare >= 0 && input.euEtsCoverageShare <= 1)) {
    throw new RangeError(pickLocaleText({ tr: 'euEtsCoverageShare 0..1 olmalı', en: 'euEtsCoverageShare must be within 0..1' }));
  }
  for (const m of input.retrofits) {
    if (!(m.fuelSavingPct >= 0 && m.fuelSavingPct < 100)) {
      throw new RangeError(pickLocaleText({ tr: `${m.id}: fuelSavingPct 0..100 olmalı`, en: `${m.id}: fuelSavingPct must be within 0..100` }));
    }
  }
  const combined = simulate(input, input.retrofits);
  const per = input.retrofits.map((m) => ({ id: m.id, nameTr: m.nameTr, roi: simulate(input, [m]).roi }));
  const assumptions = [
    pickLocaleText({
      tr: 'Elde edilen CII = Σ(yakıt × C_F) / (kapasite × mesafe); sefer düzeltme faktörleri (G1 düzeltmeleri) uygulanmadı.',
      en: 'Attained CII = Σ(fuel × C_F) / (capacity × distance); voyage correction factors (G1 adjustments) are not applied.',
    }),
    pickLocaleText({
      tr: 'Retrofit yakıt tasarrufları çarpımsal birleştirilir: Π(1 − s_i).',
      en: 'Retrofit fuel savings are combined multiplicatively: Π(1 − s_i).',
    }),
    pickLocaleText({
      tr: 'Yakıt ve AB ETS fiyatları ufuk boyunca sabit (reel) kabul edildi.',
      en: 'Fuel and EU ETS prices are assumed constant (real terms) across the horizon.',
    }),
  ];
  if (combined.rows.some((r) => r.zSource === 'extrapolated')) {
    assumptions.push(
      pickLocaleText({
        tr: '2031+ Z faktörleri IMO tarafından kabul edilmemiştir; 2027–2030 eğimiyle (+2,625 puan/yıl) doğrusal uzatıldı.',
        en: '2031+ Z factors are not yet adopted by IMO; linearly extrapolated using the 2027–2030 slope (+2.625 pts/year).',
      })
    );
  }
  return {
    referenceCii: roundTo(ciiReference(input.shipType, input.capacity), 4),
    capacityMetric: referenceLineParams(input.shipType, input.capacity).capacityMetric,
    rows: combined.rows,
    correctiveActionPlanYearsNoAction: capFlags(combined.rows.map((r) => ({ year: r.year, g: r.gradeNoAction }))),
    correctiveActionPlanYearsWithRetrofit: capFlags(combined.rows.map((r) => ({ year: r.year, g: r.gradeWithRetrofit }))),
    roiCombined: combined.roi,
    roiPerMeasure: per,
    assumptionsTr: assumptions,
  };
}
