// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  annuityPayment,
  computeIrrPct,
  computeNpv,
  computePaybackYears,
  evaluateBuyCharterNewbuild,
} from '../../src/engines/finance/npvIrr';
import { evaluateCurrencyHedge } from '../../src/engines/finance/currencyHedge';
import { evaluateSpValuation } from '../../src/engines/finance/spValuation';
import { evaluateCiiTrajectory, runCompoundShockMonteCarlo } from '../../src/engines/finance/compoundShock';
import { compareOtaTerms, computeCashflow } from '../../src/engines/financeCrewSeason/cashflow';
import { buildCashflowInputs } from '../../src/engines/financeCrewSeason/cashflowInputs';
import { buildTestContext } from '../helpers/caelusTestContext';

describe('NPV / IRR / Annüite & 52 Haftalık Nakit Akışı (Dalga 2 Kapısı)', () => {
  it('bilinen NPV ve IRR örnekleri: (−100, +60, +60) → IRR ≈ %13,07; r=0 → toplam', () => {
    expect(computeNpv([-100, 60, 60], 0)).toBe(20);
    expect(computeNpv([-100, 60, 60], 0.1)).toBeCloseTo(4.13, 2);
    const irr = computeIrrPct([-100, 60, 60]);
    expect(irr).not.toBeNull();
    expect(irr!).toBeCloseTo(13.07, 1);
    expect(computeNpv([-100, 60, 60], irr! / 100)).toBeCloseTo(0, 1);
  });

  it('işaret değişimi yoksa IRR dürüstçe null döner', () => {
    expect(computeIrrPct([0, 100, 100, 100])).toBeNull();
    expect(computeIrrPct([-50, -10, -5])).toBeNull();
  });

  it('annüite ödemesi r=0 ve r>0 için standart finans formülüne uyar', () => {
    expect(annuityPayment(100000, 0, 5)).toBe(20000);
    // 100.000 @ %10, 5 yıl → 26.379,75
    expect(annuityPayment(100000, 0.1, 5)).toBeCloseTo(26379.75, 1);
  });

  it('geri ödeme süresi kesirli olarak doğru bulunur', () => {
    expect(computePaybackYears([-100, 40, 40, 40])).toBeCloseTo(2.5, 2);
    expect(computePaybackYears([-100, 10, 10])).toBeNull();
  });

  it('Alım / Kiralama / Yeni İnşa 11 noktalı (Y0..Y10) nakit akışı üretir ve en iyi NPV seçilir', () => {
    const res = evaluateBuyCharterNewbuild({
      annualNetRevenueEur: 4800000,
      annualOperatingCostEur: 1400000,
      annualMaintenanceEur: 280000,
      discountRatePct: 10,
      loanInterestPct: 6.5,
      loanTermYears: 8,
      loanLtvPct: 65,
      secondhandPriceEur: 5000000,
      annualCharterHireEur: 1200000,
      newbuildPriceEur: 12000000,
      newbuildOpexSavingPct: 15,
      midlifeRetrofitEur: 300000,
      residualPctBuy: 25,
      residualPctNewbuild: 50,
      scrapFloorEur: 250000,
    });
    expect(res.options.buy.cashflows).toHaveLength(11);
    expect(res.options.charter.cashflows).toHaveLength(11);
    expect(res.options.newbuild.cashflows).toHaveLength(11);
    expect(res.options.charter.irrPct).toBeNull();
    expect(res.options.buy.irrPct).not.toBeNull();
    const maxNpv = Math.max(res.options.buy.npvEur, res.options.charter.npvEur, res.options.newbuild.npvEur);
    expect(res.options[res.bestByNpv].npvEur).toBe(maxNpv);
  });

  it('52 haftalık nakit akışı: kümülatif = Σ net ve OTA T+15 ↔ T+30 tahsilat korunumu sağlanır', () => {
    const ctx = buildTestContext();
    const baseIn = buildCashflowInputs(ctx)!;
    const r15 = computeCashflow(baseIn);
    expect(r15.weeks).toHaveLength(52);
    let cum = r15.inputs.openingCashEur;
    for (const w of r15.weeks) {
      cum += w.netEur;
      expect(Math.abs(w.cumulativeEur - cum)).toBeLessThanOrEqual(2);
    }
    const cmp = compareOtaTerms(baseIn);
    // Tahsilat + yıl sonu sarkan alacak toplamı vadeden bağımsız korunur
    expect(Math.abs(cmp.t15.conservation.differenceEur)).toBeLessThanOrEqual(5);
    expect(Math.abs(cmp.t30.conservation.differenceEur)).toBeLessThanOrEqual(5);
    const tot15 = cmp.t15.conservation.collectedInWindowEur + cmp.t15.conservation.beyondWindowEur;
    const tot30 = cmp.t30.conservation.collectedInWindowEur + cmp.t30.conservation.beyondWindowEur;
    expect(Math.abs(tot15 - tot30)).toBeLessThanOrEqual(5);
  });

  it('Çoklu kur doğal hedge, S&P değerleme, tohumlu Monte Carlo ve CII 2026–2035 tutarlı çalışır', () => {
    const fx = evaluateCurrencyHedge({
      annualRevenueEur: 4000000,
      annualCostEur: 2500000,
      revShare: { EUR: 55, USD: 5, TRY: 40 },
      costShare: { EUR: 25, USD: 45, TRY: 30 },
      eurTry: 38,
      eurUsd: 1.08,
      eurTryShockPct: 15,
      usdEurShockPct: 10,
      financialHedgePct: 60,
      hedgeCostPct: 1.4,
    });
    expect(fx.totalNaturalHedgePct).toBeGreaterThan(0);
    expect(fx.sensitivity).toHaveLength(5);

    const sp = evaluateSpValuation({
      newbuildEquivalentEur: 12000000,
      vesselAgeYears: 15,
      economicLifeYears: 40,
      ldtTons: 300,
      scrapEurPerLdt: 500,
      marketCycleFactor: 1.0,
      remainingCharterYears: 3,
      contractDailyCharterEur: 6000,
      marketDailyCharterEur: 5000,
      charterDaysPerYear: 215,
      discountRatePct: 10,
    });
    expect(sp.charterAttachedValueEur).toBeGreaterThan(sp.charterFreeValueEur);
    expect(sp.charterFreeValueEur).toBeGreaterThanOrEqual(sp.scrapValueEur);

    const mcA = runCompoundShockMonteCarlo({
      seed: 42,
      iterations: 2000,
      baseAnnualRevenueEur: 4500000,
      baseAnnualFuelCostEur: 700000,
      baseOtherFixedCostEur: 1500000,
      fuelShockMeanPct: 10,
      loadShockMeanPct: -5,
      fxShockMeanPct: 5,
      weatherCancelPct: 4,
      volatilityPct: 10,
    });
    const mcB = runCompoundShockMonteCarlo({
      seed: 42,
      iterations: 2000,
      baseAnnualRevenueEur: 4500000,
      baseAnnualFuelCostEur: 700000,
      baseOtherFixedCostEur: 1500000,
      fuelShockMeanPct: 10,
      loadShockMeanPct: -5,
      fxShockMeanPct: 5,
      weatherCancelPct: 4,
      volatilityPct: 10,
    });
    expect(mcA.p10Eur).toBe(mcB.p10Eur);
    expect(mcA.p50Eur).toBe(mcB.p50Eur);
    expect(mcA.p90Eur).toBe(mcB.p90Eur);
    expect(mcA.p10Eur).toBeLessThanOrEqual(mcA.p50Eur);
    expect(mcA.p50Eur).toBeLessThanOrEqual(mcA.p90Eur);

    const ciiSmall = evaluateCiiTrajectory({
      grossTonnage: 431,
      annualFuelTons: 480,
      annualDistanceNm: 18000,
      retrofitSavingPct: 15,
      retrofitYear: 2028,
      retrofitCapexEur: 350000,
      fuelPriceEurPerTon: 820,
    });
    expect(ciiSmall.mandatoryByMarpol).toBe(false);
    expect(ciiSmall.points).toHaveLength(10);
    // Gerekli CII 2026 -> 2035 arasında tekdüze azalır
    for (let i = 1; i < ciiSmall.points.length; i++) {
      expect(ciiSmall.points[i].requiredCii).toBeLessThan(ciiSmall.points[i - 1].requiredCii);
    }
  });
});
