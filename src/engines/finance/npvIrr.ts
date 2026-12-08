/**
 * 10 Yıllık Alım / Kiralama (Time Charter) / Yeni İnşa (Newbuild) NPV–IRR finansal modeli.
 * Saf TypeScript, deterministik. Vergi hariç nakit akışı esastır (ekranda belirtilir).
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export const STUDIO_ASSUMPTION_NOTE_TR =
  'Vessel acquisition/newbuild prices, time-charter rate, loan interest, and scrap values are CAELUS assumptions — replace with actual quotes. Cash flows are pre-tax free cash flows.';

export type FinancingOptionId = 'buy' | 'charter' | 'newbuild';

export const FINANCING_LABELS_TR: Record<FinancingOptionId, string> = {
  get buy() {
    return pickLocaleText({ tr: 'İkinci El Alım', en: 'Secondhand Purchase' });
  },
  get charter() {
    return pickLocaleText({ tr: 'Kiralama (TC)', en: 'Time Charter (TC)' });
  },
  get newbuild() {
    return pickLocaleText({ tr: 'Yeni İnşa', en: 'Newbuild' });
  },
};

export interface StudioInputs {
  /** Yıllık bilet + yan gelir (net, €) */
  annualNetRevenueEur: number;
  /** Yıllık yakıt + liman + mürettebat + karbon gideri (kiralama/bakım hariç, €) */
  annualOperatingCostEur: number;
  /** Baz yıllık klas ve rutin bakım bütçesi (€) */
  annualMaintenanceEur: number;
  /** İskonto oranı (WACC, %) */
  discountRatePct: number;
  /** Kredi faiz oranı (yıllık, %) */
  loanInterestPct: number;
  /** Kredi vadesi (yıl, 1–10) */
  loanTermYears: number;
  /** Borçlanma oranı (LTV, %) */
  loanLtvPct: number;
  /** İkinci el alım bedeli (€) */
  secondhandPriceEur: number;
  /** Yıllık kiralama (Time Charter) bedeli (€) */
  annualCharterHireEur: number;
  /** Yeni inşa sözleşme bedeli (€) */
  newbuildPriceEur: number;
  /** Yeni inşa yakıt/bakım verimlilik kazancı (%) */
  newbuildOpexSavingPct: number;
  /** 5. yıl büyük havuz / retrofit ek maliyeti (€, alım için) */
  midlifeRetrofitEur: number;
  /** 10. yıl kalıntı / hurda değeri oranı (%, alım ve yeni inşa için) */
  residualPctBuy: number;
  residualPctNewbuild: number;
  /** Hafif gemi tonajı (LDT) × hurda fiyatı (€/LDT) tabanı */
  scrapFloorEur: number;
}

export interface OptionCashflowSeries {
  id: FinancingOptionId;
  labelTr: string;
  /** cashflows[0] = Yıl 0 (peşinat), cashflows[1..10] = Yıl 1..10 net nakit akışı (€). */
  cashflows: number[];
  npvEur: number;
  /** Yüzde olarak IRR (örn. 13.07 = %13,07); işaret değişimi yoksa null. */
  irrPct: number | null;
  /** Kümülatif nakit akışının 0'ı geçtiği ilk yıl (kesirli); hiç geçmezse null. */
  paybackYears: number | null;
  totalCashflowEur: number;
  annualDebtServiceEur: number;
  terminalValueEur: number;
}

export interface StudioResult {
  discountRatePct: number;
  options: Record<FinancingOptionId, OptionCashflowSeries>;
  bestByNpv: FinancingOptionId;
}

/** Standart eşit taksitli kredi annüite ödemesi (yıllık). */
export function annuityPayment(principal: number, annualRate: number, years: number): number {
  const P = Math.max(0, principal);
  const n = Math.max(1, Math.round(years));
  if (P === 0) return 0;
  if (Math.abs(annualRate) < 1e-9) return P / n;
  const r = annualRate;
  return (P * r) / (1 - Math.pow(1 + r, -n));
}

/** Net Bugünkü Değer: Σ CF_t / (1 + r)^t, t = 0..N. */
export function computeNpv(cashflows: readonly number[], discountRate: number): number {
  let sum = 0;
  for (let t = 0; t < cashflows.length; t++) {
    sum += cashflows[t] / Math.pow(1 + discountRate, t);
  }
  return Number(sum.toFixed(2));
}

/**
 * İç Verim Oranı (IRR, yüzde cinsinden).
 * İşaret değişimi yoksa (tümü ≥0 veya tümü ≤0) veya kök (−%95, +%500) aralığında değilse `null` döner.
 */
export function computeIrrPct(cashflows: readonly number[]): number | null {
  let hasPos = false;
  let hasNeg = false;
  for (const cf of cashflows) {
    if (cf > 1e-6) hasPos = true;
    if (cf < -1e-6) hasNeg = true;
  }
  if (!hasPos || !hasNeg) return null;

  const npvAt = (r: number) => {
    let s = 0;
    for (let t = 0; t < cashflows.length; t++) {
      s += cashflows[t] / Math.pow(1 + r, t);
    }
    return s;
  };

  // Kökü bracketing ile bul (deterministik, yakınsama garantili)
  let lo = -0.95;
  let hi = 5.0;
  let fLo = npvAt(lo);
  let fHi = npvAt(hi);

  // Kök daraltma taraması (birden fazla işaret değişiminde ilk anlamlı kök)
  if (fLo * fHi > 0) {
    const grid = [-0.9, -0.5, -0.2, -0.05, 0, 0.05, 0.1, 0.2, 0.4, 0.8, 1.5, 3.0, 5.0];
    let found = false;
    for (let i = 0; i < grid.length - 1; i++) {
      const a = npvAt(grid[i]);
      const b = npvAt(grid[i + 1]);
      if (a * b <= 0) {
        lo = grid[i];
        hi = grid[i + 1];
        fLo = a;
        fHi = b;
        found = true;
        break;
      }
    }
    if (!found) return null;
  }

  for (let iter = 0; iter < 80; iter++) {
    const mid = (lo + hi) / 2;
    const fMid = npvAt(mid);
    if (Math.abs(fMid) < 1e-7 || hi - lo < 1e-9) {
      return Number((mid * 100).toFixed(2));
    }
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return Number((((lo + hi) / 2) * 100).toFixed(2));
}

export function computePaybackYears(cashflows: readonly number[]): number | null {
  if (cashflows.length === 0) return null;
  let cum = cashflows[0];
  if (cum >= 0) return 0;
  for (let t = 1; t < cashflows.length; t++) {
    const prev = cum;
    cum += cashflows[t];
    if (cum >= 0 && cashflows[t] > 0) {
      return Number((t - 1 + -prev / cashflows[t]).toFixed(2));
    }
  }
  return null;
}

export function evaluateBuyCharterNewbuild(inputs: StudioInputs): StudioResult {
  const r = Math.max(0, inputs.discountRatePct) / 100;
  const loanRate = Math.max(0, inputs.loanInterestPct) / 100;
  const loanTerm = Math.max(1, Math.min(10, Math.round(inputs.loanTermYears)));
  const ltv = Math.max(0, Math.min(90, inputs.loanLtvPct)) / 100;
  const baseEbitda = inputs.annualNetRevenueEur - inputs.annualOperatingCostEur - inputs.annualMaintenanceEur;

  // 1) İkinci El Alım
  const buyEquity = Math.round(inputs.secondhandPriceEur * (1 - ltv));
  const buyDebt = Math.round(inputs.secondhandPriceEur * ltv);
  const buyDebtSvc = Math.round(annuityPayment(buyDebt, loanRate, loanTerm));
  const buyTerminal = Math.round(
    Math.max(inputs.scrapFloorEur, inputs.secondhandPriceEur * (inputs.residualPctBuy / 100))
  );
  const buyCF: number[] = [-buyEquity];
  for (let y = 1; y <= 10; y++) {
    const debt = y <= loanTerm ? buyDebtSvc : 0;
    const dockExtra = y === 5 || y === 10 ? inputs.midlifeRetrofitEur : 0;
    const term = y === 10 ? buyTerminal : 0;
    // Yaşlanmaya bağlı yıllık %1 bakım artışı
    const agingPenalty = Math.round(inputs.annualMaintenanceEur * 0.01 * (y - 1));
    buyCF.push(Math.round(baseEbitda - debt - dockExtra - agingPenalty + term));
  }

  // 2) Kiralama (Time Charter — ön yatırım yok, yıllık kira gideri, hurda yok)
  const charterCF: number[] = [0];
  for (let y = 1; y <= 10; y++) {
    // Kiralamada klas/havuz mal sahibi kapsamındadır (%40 operasyonel bakım payı kiracıda kalır)
    const charterEbitda =
      inputs.annualNetRevenueEur -
      inputs.annualOperatingCostEur -
      Math.round(inputs.annualMaintenanceEur * 0.4) -
      inputs.annualCharterHireEur;
    charterCF.push(Math.round(charterEbitda));
  }

  // 3) Yeni İnşa (verimlilik kazancı + daha yüksek kalıntı değeri + düşük CII retrofit)
  const nbEquity = Math.round(inputs.newbuildPriceEur * (1 - ltv));
  const nbDebt = Math.round(inputs.newbuildPriceEur * ltv);
  const nbDebtSvc = Math.round(annuityPayment(nbDebt, loanRate, loanTerm));
  const nbTerminal = Math.round(
    Math.max(inputs.scrapFloorEur, inputs.newbuildPriceEur * (inputs.residualPctNewbuild / 100))
  );
  const nbOpexSaving = Math.round(
    (inputs.annualOperatingCostEur + inputs.annualMaintenanceEur) *
      (Math.max(0, Math.min(40, inputs.newbuildOpexSavingPct)) / 100)
  );
  const nbCF: number[] = [-nbEquity];
  for (let y = 1; y <= 10; y++) {
    const debt = y <= loanTerm ? nbDebtSvc : 0;
    const dockExtra = y === 5 ? Math.round(inputs.midlifeRetrofitEur * 0.35) : 0;
    const term = y === 10 ? nbTerminal : 0;
    nbCF.push(Math.round(baseEbitda + nbOpexSaving - debt - dockExtra + term));
  }

  const build = (
    id: FinancingOptionId,
    cashflows: number[],
    annualDebtServiceEur: number,
    terminalValueEur: number
  ): OptionCashflowSeries => ({
    id,
    labelTr: FINANCING_LABELS_TR[id],
    cashflows,
    npvEur: computeNpv(cashflows, r),
    irrPct: computeIrrPct(cashflows),
    paybackYears: computePaybackYears(cashflows),
    totalCashflowEur: cashflows.reduce((a, b) => a + b, 0),
    annualDebtServiceEur,
    terminalValueEur,
  });

  const options: Record<FinancingOptionId, OptionCashflowSeries> = {
    buy: build('buy', buyCF, buyDebtSvc, buyTerminal),
    charter: build('charter', charterCF, 0, 0),
    newbuild: build('newbuild', nbCF, nbDebtSvc, nbTerminal),
  };

  const bestByNpv = (['buy', 'charter', 'newbuild'] as const).reduce((best, cur) =>
    options[cur].npvEur > options[best].npvEur ? cur : best
  );

  return { discountRatePct: inputs.discountRatePct, options, bestByNpv };
}
