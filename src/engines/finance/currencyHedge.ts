/**
 * Çoklu Kur (EUR / USD / TRY) Duyarlılığı ve Doğal Hedge motoru.
 * Saf TypeScript, deterministik. Kur seviyeleri varsayım alanıdır (canlı kur iddiası yapılmaz).
 */

export const FX_ASSUMPTION_NOTE_TR =
  'EUR/TRY, USD/TRY ve EUR/USD kurları ile gelir-gider para birimi dağılımı kullanıcı varsayımıdır; anlık piyasa kuru değildir.';

export type CurrencyCode = 'EUR' | 'USD' | 'TRY';

export const FX_ANCHOR_EUR_TRY = 38;
export const FX_ANCHOR_EUR_USD = 1.08;

export interface CurrencyHedgeInput {
  annualRevenueEur: number;
  annualCostEur: number;
  /** Gelir dağılımı (toplamı otomatik %100 normalize edilir) */
  revShare: Record<CurrencyCode, number>;
  /** Gider dağılımı (toplamı otomatik %100 normalize edilir) */
  costShare: Record<CurrencyCode, number>;
  /** Aktif kur seviyeleri (varsayım — TRY ve USD nakit akışlarının EUR değerlemesinde kullanılır) */
  eurTry: number;
  eurUsd: number;
  /** İsteğe bağlı bütçe referans kurları (verilmezse 38.00 EUR/TRY ve 1.08 EUR/USD baz alınır) */
  anchorEurTry?: number;
  anchorEurUsd?: number;
  /** Kur şokları (%) — pozitif = yabancı para TRY'ye/EUR'ya karşı güçlenir */
  eurTryShockPct: number;
  usdEurShockPct: number;
  /** Finansal hedge (forward/opsiyon) koruma oranı (%), net açık pozisyon üzerinde */
  financialHedgePct: number;
  /** Hedge maliyeti (yıllık bps / %) */
  hedgeCostPct: number;
}

export interface CurrencyExposureRow {
  currency: CurrencyCode;
  /** Kendi para birimindeki yıllık gelir (EUR / USD / TRY) */
  revenueNative: number;
  /** Kendi para birimindeki yıllık gider (EUR / USD / TRY) */
  costNative: number;
  /** Kendi para birimindeki net açık pozisyon (EUR / USD / TRY) */
  netOpenNative: number;
  revenueEurEq: number;
  costEurEq: number;
  /** Pozitif = uzun pozisyon (gelir fazlası), negatif = kısa pozisyon (gider fazlası) */
  netOpenEurEq: number;
  naturalHedgeEurEq: number;
  naturalHedgeRatioPct: number;
  residualAfterFinHedgeEurEq: number;
}

export interface FxShockPoint {
  shockPct: number;
  eurTryAtShock: number;
  eurUsdAtShock: number;
  tryImpactEur: number;
  usdImpactEur: number;
  unhedgedNetMarginEur: number;
  hedgedNetMarginEur: number;
}

export interface CurrencyHedgeResult {
  eurTry: number;
  eurUsd: number;
  usdTryCrossRate: number;
  shockedEurTry: number;
  shockedEurUsd: number;
  baseMarginEur: number;
  shockedUnhedgedMarginEur: number;
  shockedHedgedMarginEur: number;
  hedgeCostEur: number;
  totalNaturalHedgePct: number;
  exposures: CurrencyExposureRow[];
  sensitivity: FxShockPoint[];
}

function normShares(s: Record<CurrencyCode, number>): Record<CurrencyCode, number> {
  const e = Math.max(0, s.EUR);
  const u = Math.max(0, s.USD);
  const t = Math.max(0, s.TRY);
  const sum = e + u + t;
  if (sum <= 0) return { EUR: 1, USD: 0, TRY: 0 };
  return { EUR: e / sum, USD: u / sum, TRY: t / sum };
}

export function evaluateCurrencyHedge(input: CurrencyHedgeInput): CurrencyHedgeResult {
  const revS = normShares(input.revShare);
  const costS = normShares(input.costShare);
  const finHedge = Math.max(0, Math.min(100, input.financialHedgePct)) / 100;
  const hedgeCostRate = Math.max(0, Math.min(10, input.hedgeCostPct)) / 100;

  const safeEurTry = Math.max(0.01, Number.isFinite(input.eurTry) ? input.eurTry : FX_ANCHOR_EUR_TRY);
  const safeEurUsd = Math.max(0.01, Number.isFinite(input.eurUsd) ? input.eurUsd : FX_ANCHOR_EUR_USD);
  const anchorTry = Math.max(0.01, input.anchorEurTry ?? FX_ANCHOR_EUR_TRY);
  const anchorUsd = Math.max(0.01, input.anchorEurUsd ?? FX_ANCHOR_EUR_USD);

  const rateForCurrency = (c: CurrencyCode): { anchor: number; spot: number } => {
    if (c === 'TRY') return { anchor: anchorTry, spot: safeEurTry };
    if (c === 'USD') return { anchor: anchorUsd, spot: safeEurUsd };
    return { anchor: 1, spot: 1 };
  };

  const currencies: CurrencyCode[] = ['EUR', 'USD', 'TRY'];
  const exposures: CurrencyExposureRow[] = currencies.map((c) => {
    const { anchor, spot } = rateForCurrency(c);
    const revenueNative = Math.round(input.annualRevenueEur * revS[c] * anchor);
    const costNative = Math.round(input.annualCostEur * costS[c] * anchor);
    const netOpenNative = revenueNative - costNative;
    const rev = Math.round(revenueNative / spot);
    const cost = Math.round(costNative / spot);
    const net = rev - cost;
    const nat = Math.min(rev, cost);
    const mx = Math.max(rev, cost);
    const ratio = mx > 0 ? Number(((nat / mx) * 100).toFixed(1)) : 100;
    const residual = c === 'EUR' ? 0 : Math.round(net * (1 - finHedge));
    return {
      currency: c,
      revenueNative,
      costNative,
      netOpenNative,
      revenueEurEq: rev,
      costEurEq: cost,
      netOpenEurEq: net,
      naturalHedgeEurEq: nat,
      naturalHedgeRatioPct: ratio,
      residualAfterFinHedgeEurEq: residual,
    };
  });

  const baseMarginEur = exposures.reduce((sum, e) => sum + e.netOpenEurEq, 0);

  const nonEurOpenAbs = exposures
    .filter((e) => e.currency !== 'EUR')
    .reduce((a, e) => a + Math.abs(e.netOpenEurEq), 0);
  const hedgeCostEur = Math.round(nonEurOpenAbs * finHedge * hedgeCostRate);

  const tryRow = exposures.find((e) => e.currency === 'TRY')!;
  const usdRow = exposures.find((e) => e.currency === 'USD')!;

  // EUR/TRY +%s artarsa yeni kur = eurTry * (1+s); TRY net açık pozisyonunun EUR farkı = netOpenNative/shockedRate - netOpenEurEq
  const computeTryShockRate = (shockPct: number) =>
    Math.max(0.01, safeEurTry * Math.max(0.2, 1 + shockPct / 100));
  const impactFromTry = (shockPct: number) => {
    const shockedRate = computeTryShockRate(shockPct);
    return Math.round(tryRow.netOpenNative / shockedRate) - tryRow.netOpenEurEq;
  };

  // USD/EUR +%s artarsa (USD güçlenirse) yeni EUR/USD kuru = eurUsd / (1+s)
  const computeUsdShockRate = (shockPct: number) =>
    Math.max(0.01, safeEurUsd / Math.max(0.2, 1 + shockPct / 100));
  const impactFromUsd = (shockPct: number) => {
    const shockedRate = computeUsdShockRate(shockPct);
    return Math.round(usdRow.netOpenNative / shockedRate) - usdRow.netOpenEurEq;
  };

  const shockedEurTry = Number(computeTryShockRate(input.eurTryShockPct).toFixed(4));
  const shockedEurUsd = Number(computeUsdShockRate(input.usdEurShockPct).toFixed(4));
  const usdTryCrossRate = Number((safeEurTry / safeEurUsd).toFixed(4));

  const tryImp = impactFromTry(input.eurTryShockPct);
  const usdImp = impactFromUsd(input.usdEurShockPct);
  const shockedUnhedgedMarginEur = baseMarginEur + tryImp + usdImp;
  const shockedHedgedMarginEur =
    baseMarginEur + Math.round((tryImp + usdImp) * (1 - finHedge)) - hedgeCostEur;

  const totalNat = exposures.reduce((a, e) => a + e.naturalHedgeEurEq, 0);
  const totalMax = exposures.reduce((a, e) => a + Math.max(e.revenueEurEq, e.costEurEq), 0);
  const totalNaturalHedgePct = totalMax > 0 ? Number(((totalNat / totalMax) * 100).toFixed(1)) : 100;

  const shockGrid = [-10, -5, 0, 5, 10];
  const sensitivity: FxShockPoint[] = shockGrid.map((s) => {
    const tI = impactFromTry(s);
    const uI = impactFromUsd(s);
    return {
      shockPct: s,
      eurTryAtShock: Number(computeTryShockRate(s).toFixed(2)),
      eurUsdAtShock: Number(computeUsdShockRate(s).toFixed(4)),
      tryImpactEur: tI,
      usdImpactEur: uI,
      unhedgedNetMarginEur: baseMarginEur + tI + uI,
      hedgedNetMarginEur: baseMarginEur + Math.round((tI + uI) * (1 - finHedge)) - hedgeCostEur,
    };
  });

  return {
    eurTry: safeEurTry,
    eurUsd: safeEurUsd,
    usdTryCrossRate,
    shockedEurTry,
    shockedEurUsd,
    baseMarginEur,
    shockedUnhedgedMarginEur,
    shockedHedgedMarginEur,
    hedgeCostEur,
    totalNaturalHedgePct,
    exposures,
    sensitivity,
  };
}
