/**
 * S&P (Sale & Purchase) İkinci El Gemi Değerleme: Charter-Free vs Charter-Attached.
 * Saf TypeScript, deterministik. Piyasa çarpanları açık varsayımlardır.
 */

export const SP_VALUATION_NOTE_TR =
  'Newbuild equivalent price, age depreciation curve, scrap price, and charter rates are CAELUS valuation assumptions — not a substitute for an independent broker valuation.';

export interface SpValuationInput {
  /** Yeni inşa eşdeğer değeri (€) */
  newbuildEquivalentEur: number;
  /** Gemi yaşı (yıl) */
  vesselAgeYears: number;
  /** Ekonomik ömür (yıl, ör. 30–40) */
  economicLifeYears: number;
  /** Hafif gemi tonajı (LDT) */
  ldtTons: number;
  /** Hurda fiyatı (€/LDT) */
  scrapEurPerLdt: number;
  /** Piyasa döngüsü çarpanı (0.75 durgun – 1.25 sıcak; 1.00 nötr) */
  marketCycleFactor: number;
  /** Kalan charter süresi (yıl) */
  remainingCharterYears: number;
  /** Sözleşme günlük net charter geliri (€/gün) */
  contractDailyCharterEur: number;
  /** Cari piyasa günlük charter geliri (€/gün) */
  marketDailyCharterEur: number;
  /** Yıllık sözleşme çalışma günü */
  charterDaysPerYear: number;
  /** İskonto oranı (%) */
  discountRatePct: number;
}

export interface SpValuationResult {
  scrapValueEur: number;
  /** Boş (serbest) piyasa değeri (€) */
  charterFreeValueEur: number;
  /** Charter bitimindeki tahmini boş değer (€) */
  charterFreeAtExpiryEur: number;
  /** Kalan charter akışlarının (piyasa farkı) bugünkü değeri (€) */
  charterPremiumPvEur: number;
  /** Sözleşmeli (Charter-Attached) değer (€) */
  charterAttachedValueEur: number;
  /** Charter primi / iskontosu (%) */
  premiumPct: number;
  ageDepreciationFactor: number;
}

export function charterFreeAtAge(
  newbuildEur: number,
  age: number,
  life: number,
  scrapEur: number,
  cycle: number
): { valueEur: number; factor: number } {
  const safeLife = Math.max(10, life);
  const clampedAge = Math.max(0, Math.min(safeLife, age));
  // Doğrusal-konveks karışımı standart denizcilik amortisman eğrisi
  const linearRem = 1 - clampedAge / safeLife;
  const factor = Number(Math.pow(linearRem, 1.18).toFixed(4));
  const depreciated = scrapEur + Math.max(0, newbuildEur - scrapEur) * factor;
  const valueEur = Math.round(Math.max(scrapEur, depreciated * Math.max(0.5, cycle)));
  return { valueEur, factor };
}

export function evaluateSpValuation(input: SpValuationInput): SpValuationResult {
  const scrapValueEur = Math.round(Math.max(0, input.ldtTons * input.scrapEurPerLdt));
  const cfNow = charterFreeAtAge(
    input.newbuildEquivalentEur,
    input.vesselAgeYears,
    input.economicLifeYears,
    scrapValueEur,
    input.marketCycleFactor
  );

  const remYears = Math.max(0, Math.min(15, input.remainingCharterYears));
  const cfExpiry = charterFreeAtAge(
    input.newbuildEquivalentEur,
    input.vesselAgeYears + remYears,
    input.economicLifeYears,
    scrapValueEur,
    input.marketCycleFactor
  );

  const r = Math.max(0.001, input.discountRatePct / 100);
  const annualSpread =
    (input.contractDailyCharterEur - input.marketDailyCharterEur) *
    Math.max(1, input.charterDaysPerYear);

  // Kalan charter süresindeki sözleşme − piyasa farkının bugünkü değeri
  let spreadPv = 0;
  const fullYears = Math.floor(remYears);
  const frac = remYears - fullYears;
  for (let y = 1; y <= fullYears; y++) {
    spreadPv += annualSpread / Math.pow(1 + r, y);
  }
  if (frac > 1e-6) {
    spreadPv += (annualSpread * frac) / Math.pow(1 + r, remYears);
  }

  const charterPremiumPvEur = Math.round(spreadPv);
  const charterAttachedValueEur = Math.max(scrapValueEur, cfNow.valueEur + charterPremiumPvEur);
  const premiumPct =
    cfNow.valueEur > 0 ? Number(((charterPremiumPvEur / cfNow.valueEur) * 100).toFixed(1)) : 0;

  return {
    scrapValueEur,
    charterFreeValueEur: cfNow.valueEur,
    charterFreeAtExpiryEur: cfExpiry.valueEur,
    charterPremiumPvEur,
    charterAttachedValueEur,
    premiumPct,
    ageDepreciationFactor: cfNow.factor,
  };
}
