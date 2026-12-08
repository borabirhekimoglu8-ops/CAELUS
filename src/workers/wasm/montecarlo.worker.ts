/**
 * CAELUS OS · Dalga 2 · Modül 1 — Deterministik Monte Carlo Risk Motoru
 *
 * 10.000 senaryo (varsayılan) üzerinde sabit tohumlu xoshiro128** PRNG ile:
 *   • Rüzgâr iptali   : Günlük azami sürekli rüzgâr ~ Weibull(k, λ); W > eşik ⇒ gün iptal.
 *   • Yakıt oynaklığı : Geometrik Brown hareketi (GBM), martingal sürüklenme (E[S_t] = S_0).
 *   • Kur (FX)        : Yerel para/EUR log-normal GBM; yerel para cinsinden maliyet payı EUR'a çevrilir.
 *   • Doluluk         : Senaryo başına Beta(m·κ, (1−m)·κ) yük faktörü.
 * Çıktı: P10/P50/P90 kâr, ortalama, Cash-at-Risk (CaR = E[π] − Q_{1−α}(π)), beklenen kayıp (ES),
 * zarar olasılığı ve histogram.
 *
 * Varsayımlar (açıkça): günler arası rüzgâr bağımsızdır (meltem kalıcılığı modellenmez);
 * yakıt ve kur şokları birbirinden bağımsızdır (korelasyon = 0); iptal edilen günde yalnız
 * sabit maliyet oluşur. Bu motor saf TypeScript/Float64Array çekirdeğidir — WASM ikilisi içermez.
 */
import { createSeededRng } from '../../domain/math/prng';
import { mean, percentileSorted, roundTo, stdDev } from '../../domain/math/stats';
import { pickLocaleText } from '../../i18n/activeLocale';
import { installWorkerRpc } from './worker-rpc';

export interface MonteCarloInput {
  seed: number;
  scenarios?: number;
  horizonDays: number;
  roundTripsPerDay: number;
  seatsPerDeparture: number;
  fareEurPerPaxLeg: number;
  loadFactorMean: number;
  /** Beta yoğunlaşma parametresi κ = α + β. ≥ 1e6 ⇒ dejenere (sabit) doluluk. */
  loadFactorConcentration: number;
  windWeibullShape: number;
  windWeibullScaleKnots: number;
  cancelThresholdKnots: number;
  fuelTonsPerRoundTrip: number;
  fuelPriceEurPerTon: number;
  fuelAnnualVolatility: number;
  /** Sabit + liman maliyetlerinin yerel para (ör. TRY) cinsinden payı, 0..1. */
  localCostShare: number;
  /** Yerel para / EUR yıllık beklenen değişim (değer kaybı > 0). */
  fxAnnualDrift: number;
  fxAnnualVolatility: number;
  fixedCostEurPerDay: number;
  portCostEurPerRoundTrip: number;
  /** Cash-at-Risk güven düzeyi (varsayılan 0,95). */
  carConfidence?: number;
  histogramBins?: number;
}

export interface MonteCarloResult {
  engine: 'xoshiro128**-f64-kernel';
  seed: number;
  scenarios: number;
  horizonDays: number;
  p10ProfitEur: number;
  p50ProfitEur: number;
  p90ProfitEur: number;
  meanProfitEur: number;
  stdDevProfitEur: number;
  carConfidence: number;
  /** CaR = E[π] − Q_{1−α}(π); pozitif değer = beklenenin altına inebilecek nakit miktarı. */
  cashAtRiskEur: number;
  /** Q_{1−α}(π) — α güvenle aşılmayacak en kötü kâr seviyesi. */
  worstCaseProfitAtConfidenceEur: number;
  /** Koşullu kuyruk ortalaması (Expected Shortfall) E[π | π ≤ Q_{1−α}]. */
  expectedShortfallEur: number;
  probabilityOfLoss: number;
  meanCancelledDays: number;
  analyticDailyCancelProbability: number;
  empiricalDailyCancelProbability: number;
  histogram: { fromEur: number; toEur: number; count: number }[];
  elapsedMs: number;
  /** Ham senaryo kârları (deterministik doğrulama için). */
  profits: Float64Array;
}

const TRADING_DAYS_PER_YEAR = 365;

function validate(input: MonteCarloInput): void {
  const errs: string[] = [];
  const pos = (k: keyof MonteCarloInput) => {
    const v = input[k] as number;
    if (!(typeof v === 'number' && Number.isFinite(v) && v > 0)) {
      errs.push(pickLocaleText({ tr: `${String(k)} > 0 olmalı`, en: `${String(k)} must be > 0` }));
    }
  };
  const nonneg = (k: keyof MonteCarloInput) => {
    const v = input[k] as number;
    if (!(typeof v === 'number' && Number.isFinite(v) && v >= 0)) {
      errs.push(pickLocaleText({ tr: `${String(k)} ≥ 0 olmalı`, en: `${String(k)} must be >= 0` }));
    }
  };
  pos('horizonDays');
  nonneg('roundTripsPerDay');
  pos('seatsPerDeparture');
  nonneg('fareEurPerPaxLeg');
  pos('loadFactorConcentration');
  pos('windWeibullShape');
  pos('windWeibullScaleKnots');
  pos('cancelThresholdKnots');
  nonneg('fuelTonsPerRoundTrip');
  nonneg('fuelPriceEurPerTon');
  nonneg('fuelAnnualVolatility');
  nonneg('fxAnnualVolatility');
  nonneg('fixedCostEurPerDay');
  nonneg('portCostEurPerRoundTrip');
  if (!(input.loadFactorMean > 0 && input.loadFactorMean < 1)) {
    errs.push(pickLocaleText({ tr: 'loadFactorMean (0,1) aralığında olmalı', en: 'loadFactorMean must be in (0, 1)' }));
  }
  if (!(input.localCostShare >= 0 && input.localCostShare <= 1)) {
    errs.push(pickLocaleText({ tr: 'localCostShare [0,1] aralığında olmalı', en: 'localCostShare must be in [0, 1]' }));
  }
  const sc = input.scenarios ?? 10_000;
  if (!Number.isInteger(sc) || sc < 100 || sc > 1_000_000) {
    errs.push(pickLocaleText({ tr: 'scenarios 100..1.000.000 tam sayı olmalı', en: 'scenarios must be an integer in 100..1,000,000' }));
  }
  const cc = input.carConfidence ?? 0.95;
  if (!(cc > 0.5 && cc < 1)) {
    errs.push(pickLocaleText({ tr: 'carConfidence (0,5 ; 1) aralığında olmalı', en: 'carConfidence must be in (0.5, 1)' }));
  }
  if (errs.length) {
    throw new RangeError(
      pickLocaleText({
        tr: `Monte Carlo girdi hatası: ${errs.join('; ')}`,
        en: `Monte Carlo input error: ${errs.join('; ')}`,
      })
    );
  }
}

export function runMonteCarloRisk(input: MonteCarloInput): MonteCarloResult {
  validate(input);
  const t0 = performance.now();
  const scenarios = input.scenarios ?? 10_000;
  const days = Math.round(input.horizonDays);
  const alpha = input.carConfidence ?? 0.95;
  const rng = createSeededRng(input.seed);

  const dt = 1 / TRADING_DAYS_PER_YEAR;
  const fuelSig = input.fuelAnnualVolatility * Math.sqrt(dt);
  const fuelDrift = -0.5 * input.fuelAnnualVolatility * input.fuelAnnualVolatility * dt;
  const fxSig = input.fxAnnualVolatility * Math.sqrt(dt);
  const fxDrift = (input.fxAnnualDrift - 0.5 * input.fxAnnualVolatility * input.fxAnnualVolatility) * dt;

  const degenerateLf = input.loadFactorConcentration >= 1e6;
  const aLf = input.loadFactorMean * input.loadFactorConcentration;
  const bLf = (1 - input.loadFactorMean) * input.loadFactorConcentration;

  const trips = input.roundTripsPerDay;
  const paxSeatsPerDay = trips * 2 * input.seatsPerDeparture;
  const share = input.localCostShare;
  const k = input.windWeibullShape;
  const lambda = input.windWeibullScaleKnots;
  const thr = input.cancelThresholdKnots;

  const profits = new Float64Array(scenarios);
  let totalCancelled = 0;

  for (let s = 0; s < scenarios; s++) {
    const lf = degenerateLf ? input.loadFactorMean : rng.nextBeta(aLf, bLf);
    const revenuePerOpDay = paxSeatsPerDay * lf * input.fareEurPerPaxLeg;
    let logFuel = 0; // ln(S_t / S_0)
    let logFx = 0; // ln(FX_t / FX_0), FX = yerel para / EUR
    let profit = 0;
    let cancelled = 0;
    for (let d = 0; d < days; d++) {
      const wind = rng.nextWeibull(k, lambda);
      logFuel += fuelDrift + fuelSig * rng.nextNormal();
      logFx += fxDrift + fxSig * rng.nextNormal();
      // Yerel para cinsinden maliyetin EUR karşılığı FX_0/FX_t ile ölçeklenir.
      const costFx = 1 - share + share * Math.exp(-logFx);
      const fixed = input.fixedCostEurPerDay * costFx;
      if (wind > thr) {
        cancelled++;
        profit -= fixed;
      } else {
        const fuel = trips * input.fuelTonsPerRoundTrip * input.fuelPriceEurPerTon * Math.exp(logFuel);
        const port = trips * input.portCostEurPerRoundTrip * costFx;
        profit += revenuePerOpDay - fuel - port - fixed;
      }
    }
    profits[s] = profit;
    totalCancelled += cancelled;
  }

  const sorted = Float64Array.from(profits).sort();
  const m = mean(sorted);
  const q = percentileSorted(sorted, 1 - alpha);
  let tailSum = 0;
  let tailN = 0;
  let losses = 0;
  for (let i = 0; i < scenarios; i++) {
    if (sorted[i] <= q) {
      tailSum += sorted[i];
      tailN++;
    }
    if (sorted[i] < 0) losses++;
  }

  const bins = Math.max(5, Math.min(200, input.histogramBins ?? 40));
  const lo = sorted[0];
  const hi = sorted[scenarios - 1];
  const width = hi > lo ? (hi - lo) / bins : 1;
  const counts = new Array<number>(bins).fill(0);
  for (let i = 0; i < scenarios; i++) {
    const b = Math.min(bins - 1, Math.floor((sorted[i] - lo) / width));
    counts[b]++;
  }

  return {
    engine: 'xoshiro128**-f64-kernel',
    seed: input.seed >>> 0,
    scenarios,
    horizonDays: days,
    p10ProfitEur: roundTo(percentileSorted(sorted, 0.1), 2),
    p50ProfitEur: roundTo(percentileSorted(sorted, 0.5), 2),
    p90ProfitEur: roundTo(percentileSorted(sorted, 0.9), 2),
    meanProfitEur: roundTo(m, 2),
    stdDevProfitEur: roundTo(stdDev(sorted), 2),
    carConfidence: alpha,
    cashAtRiskEur: roundTo(m - q, 2),
    worstCaseProfitAtConfidenceEur: roundTo(q, 2),
    expectedShortfallEur: roundTo(tailN ? tailSum / tailN : q, 2),
    probabilityOfLoss: losses / scenarios,
    meanCancelledDays: totalCancelled / scenarios,
    analyticDailyCancelProbability: Math.exp(-Math.pow(thr / lambda, k)),
    empiricalDailyCancelProbability: totalCancelled / (scenarios * days),
    histogram: counts.map((count, i) => ({
      fromEur: roundTo(lo + i * width, 2),
      toEur: roundTo(lo + (i + 1) * width, 2),
      count,
    })),
    elapsedMs: performance.now() - t0,
    profits,
  };
}

installWorkerRpc({
  RUN_MONTE_CARLO: (payload: MonteCarloInput) => {
    const { profits, ...rest } = runMonteCarloRisk(payload);
    return { ...rest, profitsLength: profits.length };
  },
});
