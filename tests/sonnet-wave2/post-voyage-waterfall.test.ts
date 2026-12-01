// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  computePostVoyageAutopsy,
  type VoyageFinancialSnapshot,
} from '../../src/engines/finance/variance';

describe('Sefer Sonrası Kâr-Zarar Otopsisi (Post-Voyage Variance Waterfall)', () => {
  const plan: VoyageFinancialSnapshot = {
    passengers: 610,
    netFareEur: 34.85,
    fuelTons: 1.12,
    fuelPriceEurPerTon: 820,
    delayCostEur: 0,
    weatherCostEur: 0,
    fxCostEur: 0,
    otherCostEur: 622.5,
  };

  const cases: { name: string; actual: VoyageFinancialSnapshot }[] = [
    {
      name: 'tipik sefer sapması (düşük doluluk, yakıt artışı, gecikme, kur)',
      actual: {
        passengers: 573,
        netFareEur: 36.12,
        fuelTons: 1.27,
        fuelPriceEurPerTon: 874.33,
        delayCostEur: 425.75,
        weatherCostEur: 310.4,
        fxCostEur: 188.19,
        otherCostEur: 641.22,
      },
    },
    {
      name: 'sıfır sapma (plan === gerçekleşen)',
      actual: { ...plan },
    },
    {
      name: 'yüksek sezon fazlası (yüksek doluluk + düşük yakıt fiyatı + pozitif kur)',
      actual: {
        passengers: 812,
        netFareEur: 41.37,
        fuelTons: 1.03,
        fuelPriceEurPerTon: 762.15,
        delayCostEur: 0,
        weatherCostEur: 0,
        fxCostEur: -142.65,
        otherCostEur: 610.0,
      },
    },
    {
      name: 'zarar eden fırtına seferi',
      actual: {
        passengers: 95,
        netFareEur: 31.11,
        fuelTons: 1.65,
        fuelPriceEurPerTon: 990.55,
        delayCostEur: 1250.33,
        weatherCostEur: 1840.77,
        fxCostEur: 312.44,
        otherCostEur: 750.0,
      },
    },
  ];

  for (const c of cases) {
    it(`kuruşu kuruşuna (0 sent sapma) uzlaşım: ${c.name}`, () => {
      const res = computePostVoyageAutopsy(plan, c.actual);
      expect(res.reconciliationDiffCents).toBe(0);
      const sumCents = res.steps.reduce((a, s) => a + s.deltaCents, 0);
      expect(res.planProfitCents + sumCents).toBe(res.actualProfitCents);
      expect(res.steps[res.steps.length - 1].endEur).toBe(res.actualProfitEur);
    });
  }

  it('yön doğrulaması: daha yüksek yakıt fiyatı negatif, daha fazla yolcu pozitif etki üretir', () => {
    const res = computePostVoyageAutopsy(plan, {
      ...plan,
      passengers: plan.passengers + 50,
      fuelPriceEurPerTon: plan.fuelPriceEurPerTon + 100,
    });
    const vol = res.steps.find((s) => s.id === 'load_volume')!;
    const fp = res.steps.find((s) => s.id === 'fuel_price')!;
    expect(vol.deltaEur).toBeGreaterThan(0);
    expect(fp.deltaEur).toBeLessThan(0);
    expect(res.reconciliationDiffCents).toBe(0);
  });
});
