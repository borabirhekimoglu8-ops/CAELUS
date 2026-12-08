/**
 * Bileşik Şok + Tohumlu Monte Carlo (mulberry32, N=5000) + 2026–2035 IMO CII Yörünge motoru.
 * Saf TypeScript, tamamen deterministik (aynı tohum → birebir aynı P10/P50/P90).
 */

import {
  ADOPTED_Z_FACTORS,
  Z_EXTRAPOLATION_STEP,
  ciiReference,
  gradeCii as gradeCiiByShipType,
  projectCiiTrajectory,
  type CiiGrade,
  type CiiShipType,
} from '../../domain/regulations/cii-trajectory-2035';
import { pickLocaleText } from '../../i18n/activeLocale';

export type { CiiGrade, CiiShipType };

export const SHOCK_ASSUMPTION_NOTE_TR =
  'Monte Carlo distribution is a seeded deterministic simulation; 2023–2030 CII Z reduction factors follow IMO MEPC.338(76) and MEPC.400(83), while 2031–2035 (+2.625 pts/yr) is a linear extrapolation assumption.';

/* -------------------------------------------------------------------------- */
/*  Tohumlu PRNG (mulberry32) & Box-Muller                                    */
/* -------------------------------------------------------------------------- */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export interface CompoundShockInput {
  seed: number;
  iterations: number;
  /** Yıllık baz net gelir (€) */
  baseAnnualRevenueEur: number;
  /** Yıllık baz yakıt gideri (€) */
  baseAnnualFuelCostEur: number;
  /** Yıllık diğer sabit giderler (liman, bakım, personel, karbon, €) */
  baseOtherFixedCostEur: number;
  /** Eşzamanlı ortalama şoklar (%) */
  fuelShockMeanPct: number;
  loadShockMeanPct: number;
  fxShockMeanPct: number;
  weatherCancelPct: number;
  /** Volatilite (standart sapma, %) — 0 verilirse deterministik tek nokta */
  volatilityPct: number;
}

export interface HistogramBin {
  fromEur: number;
  toEur: number;
  count: number;
  pct: number;
}

export interface MonteCarloResult {
  seed: number;
  iterations: number;
  baseAnnualMarginEur: number;
  meanEur: number;
  p10Eur: number;
  p50Eur: number;
  p90Eur: number;
  lossProbabilityPct: number;
  bins: HistogramBin[];
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function runCompoundShockMonteCarlo(input: CompoundShockInput): MonteCarloResult {
  const N = Math.max(100, Math.min(20000, Math.round(input.iterations)));
  const rng = mulberry32(input.seed);
  const vol = Math.max(0, input.volatilityPct) / 100;
  const baseMargin = Math.round(
    input.baseAnnualRevenueEur - input.baseAnnualFuelCostEur - input.baseOtherFixedCostEur
  );

  const samples: number[] = new Array(N);
  let sum = 0;
  let lossCount = 0;

  for (let i = 0; i < N; i++) {
    // Ortak makro-denizcilik faktörü (korelasyon ρ ≈ 0.45)
    const common = nextNormal(rng);
    const zFuel = 0.65 * common + 0.76 * nextNormal(rng);
    const zLoad = -0.55 * common + 0.835 * nextNormal(rng);
    const zFx = 0.4 * common + 0.916 * nextNormal(rng);
    const zWeather = nextNormal(rng);

    const fuelMult = Math.max(0.4, 1 + input.fuelShockMeanPct / 100 + vol * zFuel);
    const loadMult = Math.max(0.2, Math.min(1.25, 1 + input.loadShockMeanPct / 100 + vol * 0.75 * zLoad));
    const fxMult = Math.max(0.6, 1 + input.fxShockMeanPct / 100 + vol * 0.5 * zFx);
    const cancelFrac = Math.max(
      0,
      Math.min(0.4, input.weatherCancelPct / 100 + vol * 0.25 * Math.max(0, zWeather))
    );

    const rev = input.baseAnnualRevenueEur * loadMult * (1 - cancelFrac);
    const fuel = input.baseAnnualFuelCostEur * fuelMult * (1 - cancelFrac * 0.85) * fxMult;
    const margin = Math.round(rev - fuel - input.baseOtherFixedCostEur);
    samples[i] = margin;
    sum += margin;
    if (margin < 0) lossCount++;
  }

  samples.sort((a, b) => a - b);
  const minV = samples[0];
  const maxV = samples[N - 1];
  const binCount = 12;
  const span = Math.max(1, maxV - minV);
  const step = span / binCount;
  const counts = new Array<number>(binCount).fill(0);
  for (const s of samples) {
    const idx = Math.min(binCount - 1, Math.floor((s - minV) / step));
    counts[idx]++;
  }

  const bins: HistogramBin[] = counts.map((c, idx) => ({
    fromEur: Math.round(minV + idx * step),
    toEur: Math.round(minV + (idx + 1) * step),
    count: c,
    pct: Number(((c / N) * 100).toFixed(1)),
  }));

  return {
    seed: input.seed,
    iterations: N,
    baseAnnualMarginEur: baseMargin,
    meanEur: Math.round(sum / N),
    p10Eur: Math.round(quantile(samples, 0.1)),
    p50Eur: Math.round(quantile(samples, 0.5)),
    p90Eur: Math.round(quantile(samples, 0.9)),
    lossProbabilityPct: Number(((lossCount / N) * 100).toFixed(1)),
    bins,
  };
}

/* -------------------------------------------------------------------------- */
/*  IMO CII (2026–2035) Yörünge ve Retrofit Motoru (MEPC.353(78) Ortak Kaynak) */
/* -------------------------------------------------------------------------- */

export interface CiiInput {
  /** Gemi brüt tonajı — MARPOL Annex VI Kural 28 zorunluluk eşiği ≥ 5.000 GT. */
  grossTonnage: number;
  /** Yıllık yakıt tüketimi (ton, MGO/MDO) */
  annualFuelTons: number;
  /** Yıllık toplam seyir mesafesi (NM) */
  annualDistanceNm: number;
  /** Retrofit yakıt tasarrufu (%, 0–30) */
  retrofitSavingPct: number;
  /** Retrofit uygulama yılı (2026–2035) */
  retrofitYear: number;
  /** Retrofit yatırım maliyeti (€) */
  retrofitCapexEur: number;
  /** Yıllık ortalama yakıt fiyatı (€/ton) */
  fuelPriceEurPerTon: number;
  /** 2030 sonrası yıllık ek Z azaltım varsayımı (puan/yıl, varsayılan MEPC.400(83) eğimi 2.625) */
  post2026AnnualStepPct?: number;
  /** Gemi tipi (varsayılan MEPC.353(78) Ro-Ro yolcu: a=2023, c=0.460) */
  shipType?: CiiShipType;
  /** AB ETS karbon fiyatı (€/tCO2, varsayılan 0 — yakıt bazlı kıyas için) */
  euEtsPriceEurPerTco2?: number;
  /** AB ETS kapsam payı (0..1) */
  euEtsCoverageShare?: number;
  /** İskonto oranı (%, varsayılan 10) */
  discountRatePct?: number;
}

export interface CiiYearPoint {
  year: number;
  zFactorPct: number;
  zIsAssumption: boolean;
  requiredCii: number;
  attainedBaseline: number;
  attainedWithRetrofit: number;
  gradeBaseline: CiiGrade;
  gradeWithRetrofit: CiiGrade;
}

export interface CiiTrajectoryResult {
  mandatoryByMarpol: boolean;
  effectiveGtForCalc: number;
  referenceCii: number;
  points: CiiYearPoint[];
  retrofitAnnualFuelSavingEur: number;
  retrofitSimplePaybackYears: number | null;
  retrofitPaybackCalendarYear: number | null;
  retrofitNpvEur: number;
  retrofitIrrPct: number | null;
  correctiveActionPlanYearsBaseline: number[];
  correctiveActionPlanYearsWithRetrofit: number[];
}

export function gradeCii(
  attained: number,
  required: number,
  shipType: CiiShipType = 'ro_ro_passenger'
): CiiGrade {
  if (required <= 0) return 'C';
  return gradeCiiByShipType(shipType, attained, required);
}

export function evaluateCiiTrajectory(input: CiiInput): CiiTrajectoryResult {
  const shipType: CiiShipType = input.shipType ?? 'ro_ro_passenger';
  const mandatoryByMarpol = input.grossTonnage >= 5000;
  const effectiveGtForCalc = Math.max(400, input.grossTonnage);
  const dist = Math.max(100, input.annualDistanceNm);
  const savingPct = Math.max(0, Math.min(40, input.retrofitSavingPct));
  const savingFrac = savingPct / 100;

  // Custom post-2030 extrapolation override only when caller explicitly supplies post2026AnnualStepPct
  let zFactorOverrides: Record<number, number> | undefined;
  if (input.post2026AnnualStepPct !== undefined) {
    const customStep = Math.max(0, input.post2026AnnualStepPct);
    if (Math.abs(customStep - Z_EXTRAPOLATION_STEP) > 1e-6) {
      zFactorOverrides = {};
      for (let y = 2031; y <= 2035; y++) {
        zFactorOverrides[y] = Math.min(45, ADOPTED_Z_FACTORS[2030] + (y - 2030) * customStep);
      }
    }
  }

  const projected = projectCiiTrajectory({
    shipType,
    capacity: effectiveGtForCalc,
    baselineYear: 2026,
    annualDistanceNm: dist,
    annualFuelTonnes: { MDO_MGO: Math.max(0, input.annualFuelTons) },
    fuelPriceEurPerTon: Math.max(0, input.fuelPriceEurPerTon),
    euEtsPriceEurPerTco2: Math.max(0, input.euEtsPriceEurPerTco2 ?? 0),
    euEtsCoverageShare: Math.max(0, Math.min(1, input.euEtsCoverageShare ?? 0)),
    retrofits:
      savingPct > 0 || input.retrofitCapexEur > 0
        ? [
            {
              id: 'primary-retrofit',
              nameTr: pickLocaleText({
                tr: 'Filo Verimlilik Retrofiti',
                en: 'Fleet Efficiency Retrofit',
              }),
              capexEur: Math.max(0, input.retrofitCapexEur),
              fuelSavingPct: savingPct,
              startYear: input.retrofitYear,
            },
          ]
        : [],
    discountRatePct: input.discountRatePct ?? 10,
    startYear: 2026,
    endYear: 2035,
    zFactorOverrides,
  });

  const referenceCii = Number(ciiReference(shipType, effectiveGtForCalc).toFixed(2));
  const points: CiiYearPoint[] = projected.rows.map((r) => ({
    year: r.year,
    zFactorPct: r.z,
    zIsAssumption: r.zSource !== 'adopted',
    requiredCii: Number(r.requiredCii.toFixed(2)),
    attainedBaseline: Number(r.attainedCiiNoAction.toFixed(2)),
    attainedWithRetrofit: Number(r.attainedCiiWithRetrofit.toFixed(2)),
    gradeBaseline: r.gradeNoAction,
    gradeWithRetrofit: r.gradeWithRetrofit,
  }));

  const retrofitAnnualFuelSavingEur = Math.round(
    input.annualFuelTons * savingFrac * input.fuelPriceEurPerTon
  );
  const retrofitSimplePaybackYears =
    retrofitAnnualFuelSavingEur > 0
      ? Number((input.retrofitCapexEur / retrofitAnnualFuelSavingEur).toFixed(1))
      : null;

  return {
    mandatoryByMarpol,
    effectiveGtForCalc,
    referenceCii,
    points,
    retrofitAnnualFuelSavingEur,
    retrofitSimplePaybackYears,
    retrofitPaybackCalendarYear: projected.roiCombined.simplePaybackYear,
    retrofitNpvEur: Math.round(projected.roiCombined.npvEur),
    retrofitIrrPct: projected.roiCombined.irrPct,
    correctiveActionPlanYearsBaseline: projected.correctiveActionPlanYearsNoAction,
    correctiveActionPlanYearsWithRetrofit: projected.correctiveActionPlanYearsWithRetrofit,
  };
}
