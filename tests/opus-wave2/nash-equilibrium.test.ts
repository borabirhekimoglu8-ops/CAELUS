import { describe, expect, it } from 'vitest';
import {
  closedFormNashPrices,
  frequencyIntercepts,
  maxUnilateralDeviationGain,
  respondToExtraSailing,
  respondToPriceCut,
  solvePriceEquilibrium,
  solveSlotGame,
  supportEnumeration,
  type MarketModel,
  type OperatorProfile,
} from '../../src/workers/wasm/nash-gametheory.worker';

const US: OperatorProfile = {
  name: 'CAELUS Aegean Lines',
  marginalCostEurPerPax: 9,
  costPerSailingEur: 1850,
  fixedCostEurPerDay: 2400,
  seatsPerSailing: 450,
  minSailingsPerDay: 1,
  maxSailingsPerDay: 4,
};

const RIVAL: OperatorProfile = {
  name: 'Aegean Rival Ferries',
  marginalCostEurPerPax: 11,
  costPerSailingEur: 2100,
  fixedCostEurPerDay: 2600,
  seatsPerSailing: 400,
  minSailingsPerDay: 1,
  maxSailingsPerDay: 4,
};

const MARKET: MarketModel = {
  marketSizePaxPerDay: 2200,
  ownPriceSensitivity: 32,
  crossPriceSensitivity: 14,
  frequencyExponent: 1.15,
};

describe('Dalga 2 · Modül 2: Nash Dengesi / Oyun Teorisi Rakip Savaş Motoru', () => {
  it('kapasite bağlayıcı değilken kapalı-form Bertrand-Nash denklemiyle tam örtüşür ve sapma kazancı ≤ 0 olur', () => {
    const roomyUs = { ...US, seatsPerSailing: 2000 };
    const roomyRival = { ...RIVAL, seatsPerSailing: 2000 };
    const eq = solvePriceEquilibrium(roomyUs, roomyRival, MARKET, 2, 2);
    const { aUs, aRival } = frequencyIntercepts(MARKET, 2, 2);
    const closed = closedFormNashPrices(
      aUs,
      aRival,
      MARKET.ownPriceSensitivity,
      MARKET.crossPriceSensitivity,
      roomyUs.marginalCostEurPerPax,
      roomyRival.marginalCostEurPerPax
    );

    expect(eq.converged).toBe(true);
    expect(eq.capacityBindingUs).toBe(false);
    expect(eq.capacityBindingRival).toBe(false);
    expect(eq.priceUs).toBeCloseTo(closed.priceUs, 6);
    expect(eq.priceRival).toBeCloseTo(closed.priceRival, 6);

    const dev = maxUnilateralDeviationGain(roomyUs, roomyRival, MARKET, 2, 2, eq, 4000);
    expect(dev.gainUs).toBeLessThanOrEqual(1e-5);
    expect(dev.gainRival).toBeLessThanOrEqual(1e-5);
  });

  it('kapasite kısıtı bağlayıcı olduğunda da tek taraflı sapma kazancı sıfırdır', () => {
    const tightUs = { ...US, seatsPerSailing: 180 };
    const tightRival = { ...RIVAL, seatsPerSailing: 180 };
    const eq = solvePriceEquilibrium(tightUs, tightRival, MARKET, 1, 1);

    expect(eq.converged).toBe(true);
    expect(eq.capacityBindingUs).toBe(true);
    const dev = maxUnilateralDeviationGain(tightUs, tightRival, MARKET, 1, 1, eq, 4000);
    expect(dev.gainUs).toBeLessThanOrEqual(1e-4);
    expect(dev.gainRival).toBeLessThanOrEqual(1e-4);
  });

  it('iki aşamalı slot-fiyat oyununda saf Nash dengesini bulur ve önerilen strateji üretir', () => {
    const slotRes = solveSlotGame(US, RIVAL, MARKET);

    expect(slotRes.payoffUs.length).toBe(4);
    expect(slotRes.payoffUs[0].length).toBe(4);
    expect(slotRes.pureEquilibria.length).toBeGreaterThanOrEqual(1);
    expect(slotRes.recommended).not.toBeNull();

    // Doğrulama: önerilen dengede hiçbir taraf sefer sayısını tek başına değiştirerek kârını artıramaz
    const rec = slotRes.recommended!;
    const i = slotRes.sailingsUs.indexOf(rec.sailingsUs);
    const j = slotRes.sailingsRival.indexOf(rec.sailingsRival);
    for (let i2 = 0; i2 < slotRes.sailingsUs.length; i2++) {
      expect(slotRes.payoffUs[i2][j]).toBeLessThanOrEqual(slotRes.payoffUs[i][j] + 1e-6);
    }
    for (let j2 = 0; j2 < slotRes.sailingsRival.length; j2++) {
      expect(slotRes.payoffRival[i][j2]).toBeLessThanOrEqual(slotRes.payoffRival[i][j] + 1e-6);
    }
  });

  it('destek sayımı (support enumeration) saf dengesi olmayan oyunda karma Nash dengesini (0.5, 0.5) çözer', () => {
    // Eşleşen Paralar (Matching Pennies)
    const A = [
      [1, -1],
      [-1, 1],
    ];
    const B = [
      [-1, 1],
      [1, -1],
    ];
    const eqs = supportEnumeration(A, B);
    expect(eqs.length).toBe(1);
    expect(eqs[0].x[0]).toBeCloseTo(0.5, 6);
    expect(eqs[0].x[1]).toBeCloseTo(0.5, 6);
    expect(eqs[0].y[0]).toBeCloseTo(0.5, 6);
    expect(eqs[0].y[1]).toBeCloseTo(0.5, 6);
    expect(eqs[0].payoffRow).toBeCloseTo(0, 6);
  });

  it('rakip fiyat kırdığında ve ek sefer açtığında optimal tepkiyi ve inandırıcılığı hesaplar', () => {
    const cut = respondToPriceCut(US, RIVAL, MARKET, 2, 2, 18);
    expect(cut.bestResponseProfitEur).toBeGreaterThanOrEqual(cut.holdPriceProfitEur - 1e-6);
    expect(cut.bestResponseProfitEur).toBeGreaterThanOrEqual(cut.matchPriceProfitEur - 1e-6);
    expect(cut.cutIsCredible).toBe(false); // 18 € rakibin kendi en iyi tepkisinin çok altında

    const extra = respondToExtraSailing(US, RIVAL, MARKET, 4);
    const maxProfit = Math.max(...extra.profitBySailingsUs.map((x) => x.profitEur));
    expect(extra.equilibrium.profitUs).toBeCloseTo(maxProfit, 6);
  });
});
