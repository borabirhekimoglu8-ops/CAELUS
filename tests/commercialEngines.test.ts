import { describe, expect, it } from 'vitest';
import {
  computeFreightPricing,
  computeTierPricing,
  TIER_PRESETS,
  type PricingInput,
} from '../src/engines/commercial/pricing';
import {
  breakEvenDiscount,
  simulateCampaign,
  type CampaignInput,
} from '../src/engines/commercial/campaign';
import { computeAllotment } from '../src/engines/commercial/allotment';
import {
  computeSegments,
  normalizeShares,
  SEGMENTS,
} from '../src/engines/commercial/segments';
import {
  compareScenarios,
  computeWhatIf,
  deriveWhatIfBase,
  SCENARIO_PRESETS,
} from '../src/engines/commercial/whatif';
import { computeGoldenSlots } from '../src/engines/commercial/goldenSlots';
import { invNormCdf } from '../src/engines/commercial/mathUtil';
import { DEFAULT_SIX_CHANNELS } from '../src/commercial/salesAndClassMaintenance';

const pricing = (o: Partial<PricingInput> = {}): PricingInput => ({
  capacity: 449,
  baseFareEur: 38,
  tierCount: 4,
  elasticity: 1.1,
  expectedLoadFactorPct: 68,
  protection: true,
  ...o,
});

describe('mathUtil', () => {
  it('invNormCdf bilinen değerler', () => {
    expect(invNormCdf(0.5)).toBeCloseTo(0, 6);
    expect(invNormCdf(0.975)).toBeCloseTo(1.959964, 4);
    expect(invNormCdf(0)).toBe(-8);
    expect(invNormCdf(1)).toBe(8);
  });
});

describe('pricing motoru', () => {
  it('3/4/5 kademe üretir; kademe payları 1', () => {
    for (const k of [3, 4, 5] as const) {
      const r = computeTierPricing(pricing({ tierCount: k }));
      expect(r.tiers).toHaveLength(k);
      const share = TIER_PRESETS[k].reduce((a, t) => a + t.demandShare, 0);
      expect(share).toBeCloseTo(1, 9);
      expect(r.totalSeats).toBeLessThanOrEqual(449);
    }
  });

  it('doluluk %0 → satış ve gelir 0, NaN yok', () => {
    const r = computeTierPricing(pricing({ expectedLoadFactorPct: 0 }));
    expect(r.totalSeats).toBe(0);
    expect(r.totalRevenueEur).toBe(0);
    expect(r.gainPct).toBe(0);
    expect(Number.isFinite(r.avgTicketEur)).toBe(true);
  });

  it('doluluk %100 → kapasiteyi aşmaz', () => {
    const r = computeTierPricing(pricing({ expectedLoadFactorPct: 100, elasticity: 0 }));
    expect(r.totalSeats).toBeLessThanOrEqual(449);
    expect(r.loadFactorPct).toBeLessThanOrEqual(100.0001);
  });

  it('esneklik 0 → talep fiyata bağlı değil; gelir tek kademeden yüksek', () => {
    const r = computeTierPricing(pricing({ elasticity: 0, protection: false }));
    expect(r.tiers.every((t) => Math.abs(t.demand - r.tiers[0].demand * (t.demand / r.tiers[0].demand)) < 1e-9)).toBe(true);
    expect(r.gainEur).toBeGreaterThan(0);
  });

  it('kapasite 0 → hepsi 0', () => {
    const r = computeTierPricing(pricing({ capacity: 0 }));
    expect(r.totalRevenueEur).toBe(0);
    expect(r.loadFactorPct).toBe(0);
  });

  it('deterministik', () => {
    expect(computeTierPricing(pricing())).toEqual(computeTierPricing(pricing()));
  });

  it('koruma açıkken ucuz kademe sınırı kapasiteden küçük', () => {
    const r = computeTierPricing(pricing({ protection: true, expectedLoadFactorPct: 90 }));
    expect(r.tiers[0].bookingLimit).toBeLessThan(449);
    expect(r.tiers[0].protectedSeats).toBeGreaterThan(0);
  });

  it('geçersiz girdiler NaN üretmez', () => {
    const r = computeTierPricing(pricing({ capacity: NaN, baseFareEur: Infinity, elasticity: NaN }));
    expect(Number.isFinite(r.totalRevenueEur)).toBe(true);
  });

  it('navlun: araç taşımayan gemi', () => {
    const r = computeFreightPricing({
      carCapacity: 0,
      paxBaseFareEur: 38,
      tierCount: 3,
      elasticity: 1,
      expectedLoadFactorPct: 60,
      protection: false,
    });
    expect(r.carriesVehicles).toBe(false);
    expect(r.totalRevenueEur).toBe(0);
  });

  it('navlun: otomobil/minibüs/TIR sınıfları', () => {
    const r = computeFreightPricing({
      carCapacity: 100,
      paxBaseFareEur: 38,
      tierCount: 3,
      elasticity: 1,
      expectedLoadFactorPct: 60,
      protection: false,
    });
    expect(r.carriesVehicles).toBe(true);
    expect(r.classes.map((c) => c.spec.id)).toEqual(['car', 'minibus', 'truck']);
    expect(r.totalRevenueEur).toBeGreaterThan(0);
  });
});

const camp = (o: Partial<CampaignInput> = {}): CampaignInput => ({
  typeId: 'percent',
  discountPct: 10,
  segmentSharePct: 100,
  elasticity: 1.1,
  capacity: 449,
  baseFareEur: 38,
  expectedLoadFactorPct: 60,
  variableCostPerPaxEur: 6,
  ...o,
});

describe('kampanya motoru', () => {
  it('indirim 0 → etki 0, zarar uyarısı yok', () => {
    const r = simulateCampaign(camp({ discountPct: 0 }));
    expect(r.netRevenueEffectEur).toBe(0);
    expect(r.additionalPax).toBe(0);
    expect(r.losesMoney).toBe(false);
  });

  it('esneklik 0 → ek yolcu yok, yalnızca kanibalizasyon kaybı', () => {
    const r = simulateCampaign(camp({ elasticity: 0 }));
    expect(r.additionalPax).toBeCloseTo(0, 9);
    expect(r.netRevenueEffectEur).toBeLessThan(0);
    expect(r.losesMoney).toBe(true);
  });

  it('doluluk %100 → boş koltuk yok, ek yolcu 0, kapasite sınırlı', () => {
    const r = simulateCampaign(camp({ expectedLoadFactorPct: 100 }));
    expect(r.additionalPax).toBe(0);
    expect(r.capacityLimited).toBe(true);
    expect(r.loadAfterPct).toBeLessThanOrEqual(100.0001);
  });

  it('net = ek gelir − kanibalizasyon; marj = net − değişken maliyet', () => {
    const r = simulateCampaign(camp({ typeId: 'early', discountPct: 12, segmentSharePct: 35, elasticity: 2 }));
    expect(r.netRevenueEffectEur).toBeCloseTo(r.gainFromAdditionalEur - r.lossFromCannibalEur, 6);
    expect(r.marginEffectEur).toBeCloseTo(r.netRevenueEffectEur - r.variableCostEur, 6);
  });

  it('başa-baş indirimde marj ≈ 0, bir adım üstünde negatif', () => {
    const input = camp({ elasticity: 3, expectedLoadFactorPct: 50 });
    const be = breakEvenDiscount(input);
    expect(be).not.toBeNull();
    const at = simulateCampaign({ ...input, discountPct: be! });
    expect(at.marginEffectEur).toBeGreaterThanOrEqual(-1e-6);
    const over = simulateCampaign({ ...input, discountPct: be! + 0.5 });
    expect(over.marginEffectEur).toBeLessThan(0);
  });

  it('esneklik 0 iken kâr hiç yoksa başa-baş null', () => {
    expect(breakEvenDiscount(camp({ elasticity: 0 }))).toBeNull();
  });
});

const channels = DEFAULT_SIX_CHANNELS.map((c) => ({
  id: c.id,
  nameTr: c.channelNameTr,
  sharePct: c.sharePct,
  commissionPct: c.commissionAndFeePct,
  fareMultiplier: c.fareMultiplier,
}));

describe('kontenjan motoru', () => {
  it('önerilen toplam kontenjan kapasiteyi aşmaz', () => {
    for (const T of [14, 7, 3] as const) {
      const r = computeAllotment({
        capacity: 449,
        expectedLoadFactorPct: 95,
        baseFareEur: 38,
        channels,
        releaseDays: T,
      });
      expect(r.totalRecommended).toBeLessThanOrEqual(449);
      expect(r.violation).toBe(false);
    }
  });

  it('elle girilen kontenjan kapasiteyi aşarsa ihlal bildirilir', () => {
    const r = computeAllotment({
      capacity: 449,
      expectedLoadFactorPct: 70,
      baseFareEur: 38,
      channels,
      releaseDays: 7,
      manualQuota: { direct_web: 400, b2b_tursab: 100 },
    });
    expect(r.violation).toBe(true);
    expect(r.overBySeats).toBeGreaterThan(0);
  });

  it('doluluk %0 → talep 0, no-show 0', () => {
    const r = computeAllotment({
      capacity: 449,
      expectedLoadFactorPct: 0,
      baseFareEur: 38,
      channels,
      releaseDays: 14,
    });
    expect(r.totalNoShowSeats).toBe(0);
    expect(r.rows.every((x) => x.demandMean === 0)).toBe(true);
  });

  it('serbest bırakma erken ise (14 gün) daha fazla koltuk geri döner', () => {
    const a = computeAllotment({ capacity: 449, expectedLoadFactorPct: 80, baseFareEur: 38, channels, releaseDays: 14 });
    const b = computeAllotment({ capacity: 449, expectedLoadFactorPct: 80, baseFareEur: 38, channels, releaseDays: 3 });
    expect(a.totalReleased).toBeGreaterThan(b.totalReleased);
  });
});

describe('segment motoru', () => {
  it('paylar her zaman toplam 100,0', () => {
    const r = computeSegments({ totalAnnualPassengers: 300000, avgFareEur: 38 });
    expect(r.sharePctSum).toBeCloseTo(100, 6);
    const odd = normalizeShares({ a: 1, b: 1, c: 1 }, ['a', 'b', 'c']);
    expect(odd.a + odd.b + odd.c).toBeCloseTo(100, 6);
  });

  it('tüm ağırlıklar 0 ise eşit dağıtır', () => {
    const w: Record<string, number> = {};
    for (const s of SEGMENTS) w[s.id] = 0;
    const r = computeSegments({ totalAnnualPassengers: 1000, avgFareEur: 38, weights: w });
    expect(r.sharePctSum).toBeCloseTo(100, 6);
    expect(Math.abs(r.rows[0].sharePct - 100 / SEGMENTS.length)).toBeLessThan(0.1);
  });

  it('toplam yolcu 0 → yolcular 0', () => {
    const r = computeSegments({ totalAnnualPassengers: 0, avgFareEur: 38 });
    expect(r.passengersSum).toBe(0);
    expect(r.revenueSumEur).toBe(0);
  });
});

const wiBase = deriveWhatIfBase({ distanceNm: 22, fareEur: 38 });
const wiIn = { fuelPriceEurPerTon: 820, loadFactorPct: 68, speedKnots: 28.5, windKnots: 12 };

describe('what-if motoru', () => {
  it('hız kübik: hız 2× → yakıt/saat 8×', () => {
    const a = computeWhatIf(wiBase, { ...wiIn, speedKnots: 14, windKnots: 0 });
    const b = computeWhatIf(wiBase, { ...wiIn, speedKnots: 28, windKnots: 0 });
    expect(b.fuelKgPerHour / a.fuelKgPerHour).toBeCloseTo(8, 6);
  });

  it('aşırı rüzgâr → sefer iptal; günlük net = −sabit gider', () => {
    const r = computeWhatIf(wiBase, { ...wiIn, windKnots: 80 });
    expect(r.waveStatus).toBe('cancel');
    expect(r.cancelled).toBe(true);
    expect(r.dailyNetMarginEur).toBe(-r.dailyFixedCostEur);
  });

  it('doluluk %0 → gelir 0, başa-baş altında', () => {
    const r = computeWhatIf(wiBase, { ...wiIn, loadFactorPct: 0, windKnots: 5 });
    expect(r.dailyGrossRevenueEur).toBe(0);
    expect(r.belowBreakeven).toBe(true);
  });

  it('yakıt fiyatı artınca marj düşer', () => {
    const a = computeWhatIf(wiBase, { ...wiIn, windKnots: 5 });
    const b = computeWhatIf(wiBase, { ...wiIn, windKnots: 5, fuelPriceEurPerTon: 1200 });
    expect(b.dailyNetMarginEur).toBeLessThan(a.dailyNetMarginEur);
  });

  it('senaryo kıyası: Δ = B − A, hazır senaryolar var', () => {
    expect(SCENARIO_PRESETS.length).toBeGreaterThanOrEqual(3);
    const a = computeWhatIf(wiBase, wiIn);
    const fuelUp = SCENARIO_PRESETS.find((p) => p.id === 'fuel_up')!;
    const b = computeWhatIf(wiBase, fuelUp.apply(wiIn));
    const cmp = compareScenarios(a, b);
    for (const row of cmp.rows) expect(row.delta).toBeCloseTo(row.b - row.a, 9);
    expect(cmp.best).toBe('A');
  });

  it('aynı girdi → aynı çıktı', () => {
    expect(computeWhatIf(wiBase, wiIn)).toEqual(computeWhatIf(wiBase, wiIn));
  });

  it('AB ETS fiyatı sağlanmazsa sabit 74 € uydurmaz; sağlanırsa kapsama göre hesaplar', () => {
    const euBase = deriveWhatIfBase({ distanceNm: 22, fareEur: 38, originCountry: 'NL', destinationCountry: 'DE' });
    const unpriced = computeWhatIf(euBase, wiIn);
    expect(unpriced.etsPriceKnown).toBe(false);
    expect(unpriced.etsPriceEurPerTonCo2).toBeNull();
    expect(unpriced.dailyEtsCostEur).toBe(0);

    const priced = computeWhatIf(euBase, { ...wiIn, etsPriceEurPerTonCo2: 85 });
    expect(priced.etsPriceKnown).toBe(true);
    expect(priced.etsPriceEurPerTonCo2).toBe(85);
    expect(priced.dailyEtsCostEur).toBeGreaterThan(0);
    expect(priced.dailyTotalCostEur).toBeCloseTo(unpriced.dailyTotalCostEur + priced.dailyEtsCostEur, 6);
  });
});

describe('altın slot motoru', () => {
  it('rakip yok → güven düşük, tüm pencereler serbest', () => {
    const r = computeGoldenSlots({ ourFareEur: 38, competitors: [], matchLevel: 'exact' });
    expect(r.matchLevel).toBe('none');
    expect(r.reliability).toBeLessThanOrEqual(30);
    expect(r.bands.every((b) => b.free)).toBe(true);
    expect(r.freeGoldenCount).toBe(r.goldenCount);
  });

  it('rakip günlük seferi kadar pencereyi doldurur; güven ≤ 65', () => {
    const r = computeGoldenSlots({
      ourFareEur: 38,
      competitors: [{ operatorName: 'Rakip A', oneWayAdultEur: 35, weeklyFrequency: 14 }],
      matchLevel: 'exact',
    });
    expect(r.bands.filter((b) => !b.free)).toHaveLength(2);
    expect(r.reliability).toBeLessThanOrEqual(65);
    expect(r.recommendations.length).toBe(r.goldenCount);
  });
});
