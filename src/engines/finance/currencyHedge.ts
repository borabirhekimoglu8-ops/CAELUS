/**
 * Çoklu Kur (EUR / USD / TRY) Duyarlılığı ve Doğal Hedge motoru.
 * Saf TypeScript, deterministik. Kur seviyeleri varsayım alanıdır (canlı kur iddiası yapılmaz).
 */

export const FX_ASSUMPTION_NOTE_TR =
  'EUR/TRY, USD/TRY ve EUR/USD kurları ile gelir-gider para birimi dağılımı kullanıcı varsayımıdır; anlık piyasa kuru değildir.';

export type CurrencyCode = 'EUR' | 'USD' | 'TRY';

export interface CurrencyHedgeInput {
  annualRevenueEur: number;
  annualCostEur: number;
  /** Gelir dağılımı (toplamı otomatik %100 normalize edilir) */
  revShare: Record<CurrencyCode, number>;
  /** Gider dağılımı (toplamı otomatik %100 normalize edilir) */
  costShare: Record<CurrencyCode, number>;
  /** Baz kurlar (varsayım) */
  eurTry: number;
  eurUsd: number;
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
  tryImpactEur: number;
  usdImpactEur: number;
  unhedgedNetMarginEur: number;
  hedgedNetMarginEur: number;
}

export interface CurrencyHedgeResult {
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

  const baseMarginEur = Math.round(input.annualRevenueEur - input.annualCostEur);

  const currencies: CurrencyCode[] = ['EUR', 'USD', 'TRY'];
  const exposures: CurrencyExposureRow[] = currencies.map((c) => {
    const rev = Math.round(input.annualRevenueEur * revS[c]);
    const cost = Math.round(input.annualCostEur * costS[c]);
    const net = rev - cost;
    const nat = Math.min(rev, cost);
    const mx = Math.max(rev, cost);
    const ratio = mx > 0 ? Number(((nat / mx) * 100).toFixed(1)) : 100;
    const residual = c === 'EUR' ? 0 : Math.round(net * (1 - finHedge));
    return {
      currency: c,
      revenueEurEq: rev,
      costEurEq: cost,
      netOpenEurEq: net,
      naturalHedgeEurEq: nat,
      naturalHedgeRatioPct: ratio,
      residualAfterFinHedgeEurEq: residual,
    };
  });

  const nonEurOpenAbs = exposures
    .filter((e) => e.currency !== 'EUR')
    .reduce((a, e) => a + Math.abs(e.netOpenEurEq), 0);
  const hedgeCostEur = Math.round(nonEurOpenAbs * finHedge * hedgeCostRate);

  const tryRow = exposures.find((e) => e.currency === 'TRY')!;
  const usdRow = exposures.find((e) => e.currency === 'USD')!;

  // EUR/TRY +%s artarsa (TRY değer kaybederse) TRY net pozisyonunun EUR değeri: net * (1/(1+s) - 1)
  const impactFromTry = (netEur: number, shockPct: number) => {
    const s = shockPct / 100;
    return Math.round(netEur * (1 / Math.max(0.2, 1 + s) - 1));
  };
  // USD/EUR +%s artarsa (USD güçlenirse) USD net pozisyonunun EUR değeri: net * s
  const impactFromUsd = (netEur: number, shockPct: number) =>
    Math.round(netEur * (shockPct / 100));

  const tryImp = impactFromTry(tryRow.netOpenEurEq, input.eurTryShockPct);
  const usdImp = impactFromUsd(usdRow.netOpenEurEq, input.usdEurShockPct);
  const shockedUnhedgedMarginEur = baseMarginEur + tryImp + usdImp;
  const shockedHedgedMarginEur =
    baseMarginEur + Math.round((tryImp + usdImp) * (1 - finHedge)) - hedgeCostEur;

  const totalNat = exposures.reduce((a, e) => a + e.naturalHedgeEurEq, 0);
  const totalMax = exposures.reduce((a, e) => a + Math.max(e.revenueEurEq, e.costEurEq), 0);
  const totalNaturalHedgePct = totalMax > 0 ? Number(((totalNat / totalMax) * 100).toFixed(1)) : 100;

  const shockGrid = [-10, -5, 0, 5, 10];
  const sensitivity: FxShockPoint[] = shockGrid.map((s) => {
    const tI = impactFromTry(tryRow.netOpenEurEq, s);
    const uI = impactFromUsd(usdRow.netOpenEurEq, s);
    return {
      shockPct: s,
      tryImpactEur: tI,
      usdImpactEur: uI,
      unhedgedNetMarginEur: baseMarginEur + tI + uI,
      hedgedNetMarginEur: baseMarginEur + Math.round((tI + uI) * (1 - finHedge)) - hedgeCostEur,
    };
  });

  return {
    baseMarginEur,
    shockedUnhedgedMarginEur,
    shockedHedgedMarginEur,
    hedgeCostEur,
    totalNaturalHedgePct,
    exposures,
    sensitivity,
  };
}
