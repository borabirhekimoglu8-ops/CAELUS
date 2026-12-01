import { describe, expect, it } from 'vitest';
import { runMonteCarloRisk, type MonteCarloInput } from '../../src/workers/wasm/montecarlo.worker';

const BASE_INPUT: MonteCarloInput = {
  seed: 20261201,
  scenarios: 10_000,
  horizonDays: 90,
  roundTripsPerDay: 3,
  seatsPerDeparture: 420,
  fareEurPerPaxLeg: 34,
  loadFactorMean: 0.72,
  loadFactorConcentration: 45,
  windWeibullShape: 2.2,
  windWeibullScaleKnots: 16.5,
  cancelThresholdKnots: 28,
  fuelTonsPerRoundTrip: 1.45,
  fuelPriceEurPerTon: 780,
  fuelAnnualVolatility: 0.32,
  localCostShare: 0.35,
  fxAnnualDrift: 0.18,
  fxAnnualVolatility: 0.22,
  fixedCostEurPerDay: 4800,
  portCostEurPerRoundTrip: 620,
  carConfidence: 0.95,
  histogramBins: 40,
};

describe('Dalga 2 · Modül 1: Deterministik Monte Carlo Risk Motoru (10.000 Senaryo)', () => {
  it('10.000 senaryoluk 90 günlük simülasyonu < 800 ms altında tamamlar ve sıralama değişmezlerini korur', () => {
    // JIT ısınma turu (küçük örneklem)
    runMonteCarloRisk({ ...BASE_INPUT, scenarios: 200 });

    const t0 = performance.now();
    const res = runMonteCarloRisk(BASE_INPUT);
    const wallMs = performance.now() - t0;

    expect(wallMs).toBeLessThan(800);
    expect(res.elapsedMs).toBeLessThan(800);
    expect(res.scenarios).toBe(10_000);
    expect(res.profits.length).toBe(10_000);

    // Kuantil ve kuyruk riski değişmezleri
    expect(res.p10ProfitEur).toBeLessThan(res.p50ProfitEur);
    expect(res.p50ProfitEur).toBeLessThan(res.p90ProfitEur);
    expect(res.worstCaseProfitAtConfidenceEur).toBeLessThanOrEqual(res.p10ProfitEur);
    expect(res.expectedShortfallEur).toBeLessThanOrEqual(res.worstCaseProfitAtConfidenceEur);
    expect(res.cashAtRiskEur).toBeGreaterThan(0);
    expect(res.cashAtRiskEur).toBeCloseTo(res.meanProfitEur - res.worstCaseProfitAtConfidenceEur, 1);

    // Histogram toplamı tam 10.000 olmalı
    const histTotal = res.histogram.reduce((s, b) => s + b.count, 0);
    expect(histTotal).toBe(10_000);
  });

  it('aynı tohum (seed) ile bit-düzeyinde özdeş Float64 dizisi üretir; farklı tohumda ayrışır', () => {
    const runA = runMonteCarloRisk(BASE_INPUT);
    const runB = runMonteCarloRisk(BASE_INPUT);
    const runC = runMonteCarloRisk({ ...BASE_INPUT, seed: 9999991 });

    expect(runA.p10ProfitEur).toBe(runB.p10ProfitEur);
    expect(runA.p50ProfitEur).toBe(runB.p50ProfitEur);
    expect(runA.p90ProfitEur).toBe(runB.p90ProfitEur);
    expect(runA.cashAtRiskEur).toBe(runB.cashAtRiskEur);
    expect(Array.from(runA.profits.subarray(0, 64))).toEqual(Array.from(runB.profits.subarray(0, 64)));

    expect(runA.p50ProfitEur).not.toBe(runC.p50ProfitEur);
  });

  it('ampirik Weibull rüzgâr iptal olasılığı analitik exp(-(thr/λ)^k) değerine yakınsar', () => {
    const res = runMonteCarloRisk(BASE_INPUT);
    // 10.000 × 90 = 900.000 bağımsız gün ⇒ standart hata < 0.0005
    expect(Math.abs(res.empiricalDailyCancelProbability - res.analyticDailyCancelProbability)).toBeLessThan(0.003);
  });

  it('sıfır oynaklık ve dejenere dolulukta deterministik kapalı-form kâra tam eşittir', () => {
    const det = runMonteCarloRisk({
      ...BASE_INPUT,
      scenarios: 500,
      horizonDays: 30,
      loadFactorConcentration: 1e7,
      cancelThresholdKnots: 500, // iptal yok
      fuelAnnualVolatility: 0,
      fxAnnualDrift: 0,
      fxAnnualVolatility: 0,
    });
    const dailyRev = 3 * 2 * 420 * 0.72 * 34;
    const dailyCost = 3 * 1.45 * 780 + 3 * 620 + 4800;
    const expected30d = 30 * (dailyRev - dailyCost);

    expect(det.meanCancelledDays).toBe(0);
    expect(det.p10ProfitEur).toBeCloseTo(expected30d, 1);
    expect(det.p50ProfitEur).toBeCloseTo(expected30d, 1);
    expect(det.p90ProfitEur).toBeCloseTo(expected30d, 1);
    expect(det.cashAtRiskEur).toBeCloseTo(0, 2);
  });

  it('geçersiz parametreleri RangeError ile reddeder', () => {
    expect(() => runMonteCarloRisk({ ...BASE_INPUT, loadFactorMean: 1.2 })).toThrow(RangeError);
    expect(() => runMonteCarloRisk({ ...BASE_INPUT, carConfidence: 1.0 })).toThrow(RangeError);
  });
});
