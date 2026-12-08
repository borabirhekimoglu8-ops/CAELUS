/**
 * Tedarikçi teklif kıyaslama (min-max ağırlıklı skor) ve performans karnesi motoru.
 * Saf TypeScript, deterministik. Kayıtlar `localEntityRegistry` yerel kasasından okunur;
 * kasa boşken sabit uydurma firma veya teklif üretilmez (`[]`).
 */
import { localEntityRegistry } from '../../data/localEntityRegistry';
import { pickLocaleText } from '../../i18n/activeLocale';

export type SupplierCategoryId =
  | 'bunkering'
  | 'towage'
  | 'mooring'
  | 'provisions'
  | 'agency'
  | 'class_survey'
  | 'shipyard'
  | 'spares';

export const SUPPLIER_CATEGORIES: readonly { id: SupplierCategoryId; labelTr: string }[] = [
  {
    id: 'bunkering',
    get labelTr() {
      return pickLocaleText({ tr: 'Yakıt / Bunkering', en: 'Fuel / Bunkering' });
    },
  },
  {
    id: 'towage',
    get labelTr() {
      return pickLocaleText({ tr: 'Römorkör', en: 'Towage' });
    },
  },
  {
    id: 'mooring',
    get labelTr() {
      return pickLocaleText({ tr: 'Palamar', en: 'Mooring' });
    },
  },
  {
    id: 'provisions',
    get labelTr() {
      return pickLocaleText({ tr: 'İkmal / Provizyon', en: 'Stores / Provisions' });
    },
  },
  {
    id: 'agency',
    get labelTr() {
      return pickLocaleText({ tr: 'Liman Acentesi', en: 'Port Agency' });
    },
  },
  {
    id: 'class_survey',
    get labelTr() {
      return pickLocaleText({ tr: 'Klas Sörveyi', en: 'Class Survey' });
    },
  },
  {
    id: 'shipyard',
    get labelTr() {
      return pickLocaleText({ tr: 'Tersane / Havuz', en: 'Shipyard / Dry-Dock' });
    },
  },
  {
    id: 'spares',
    get labelTr() {
      return pickLocaleText({ tr: 'Yedek Parça', en: 'Spare Parts' });
    },
  },
];

export const SUPPLIER_SAMPLE_NOTE_TR =
  'Local vault (USER_VAULT) supplier quote comparison and performance scorecard engine.';

export interface QuoteInput {
  id: string;
  labelTr: string;
  category: SupplierCategoryId;
  amount: number;
  currency: 'EUR' | 'TRY';
  /** Ödeme vadesi (gün) — uzun vade nakit akışı açısından olumludur. */
  paymentTermDays: number;
  /** Teslim süresi (gün) — kısa teslim süresi olumludur. */
  leadTimeDays: number;
  /** Kalite / teknik uygunluk puanı (0–100). */
  qualityScore: number;
}

export interface QuoteWeights {
  price: number;
  leadTime: number;
  quality: number;
  terms: number;
}

export interface ScoredQuote extends QuoteInput {
  amountEur: number;
  priceNorm: number;
  leadNorm: number;
  qualityNorm: number;
  termsNorm: number;
  weightedScore: number;
  rank: number;
}

export interface QuoteComparisonResult {
  eurTryRate: number;
  normalizedWeights: QuoteWeights;
  rows: ScoredQuote[];
  bestQuote: ScoredQuote | null;
  lowestEur: number;
  highestEur: number;
  averageEur: number;
  savingsVsHighestEur: number;
  savingsVsAverageEur: number;
}

export function normalizeWeights(w: QuoteWeights): QuoteWeights {
  const p = Math.max(0, Number.isFinite(w.price) ? w.price : 0);
  const l = Math.max(0, Number.isFinite(w.leadTime) ? w.leadTime : 0);
  const q = Math.max(0, Number.isFinite(w.quality) ? w.quality : 0);
  const t = Math.max(0, Number.isFinite(w.terms) ? w.terms : 0);
  const sum = p + l + q + t;
  if (sum <= 0) return { price: 0.4, leadTime: 0.2, quality: 0.25, terms: 0.15 };
  return { price: p / sum, leadTime: l / sum, quality: q / sum, terms: t / sum };
}

/** Düşük daha iyi (fiyat, teslim süresi): aralık 0 ise (tek teklif / eşit değer) tümüne 100. */
function normLowerBetter(val: number, min: number, max: number): number {
  if (max - min <= 1e-9) return 100;
  return Number((((max - val) / (max - min)) * 100).toFixed(2));
}

/** Yüksek daha iyi (kalite, ödeme vadesi): aralık 0 ise 100. */
function normHigherBetter(val: number, min: number, max: number): number {
  if (max - min <= 1e-9) return 100;
  return Number((((val - min) / (max - min)) * 100).toFixed(2));
}

export function compareSupplierQuotes(params: {
  quotes: readonly QuoteInput[];
  weights: QuoteWeights;
  eurTryRate: number;
}): QuoteComparisonResult {
  const fx = Math.max(1, Number.isFinite(params.eurTryRate) ? params.eurTryRate : 38);
  const w = normalizeWeights(params.weights);
  if (params.quotes.length === 0) {
    return {
      eurTryRate: fx,
      normalizedWeights: w,
      rows: [],
      bestQuote: null,
      lowestEur: 0,
      highestEur: 0,
      averageEur: 0,
      savingsVsHighestEur: 0,
      savingsVsAverageEur: 0,
    };
  }

  const withEur = params.quotes.map((q) => ({
    ...q,
    amountEur: Number((q.currency === 'TRY' ? q.amount / fx : q.amount).toFixed(2)),
  }));

  const prices = withEur.map((q) => q.amountEur);
  const leads = withEur.map((q) => q.leadTimeDays);
  const quals = withEur.map((q) => Math.max(0, Math.min(100, q.qualityScore)));
  const terms = withEur.map((q) => q.paymentTermDays);

  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const minL = Math.min(...leads);
  const maxL = Math.max(...leads);
  const minQ = Math.min(...quals);
  const maxQ = Math.max(...quals);
  const minT = Math.min(...terms);
  const maxT = Math.max(...terms);

  const scored: ScoredQuote[] = withEur.map((q) => {
    const priceNorm = normLowerBetter(q.amountEur, minP, maxP);
    const leadNorm = normLowerBetter(q.leadTimeDays, minL, maxL);
    const qualityNorm = normHigherBetter(Math.max(0, Math.min(100, q.qualityScore)), minQ, maxQ);
    const termsNorm = normHigherBetter(q.paymentTermDays, minT, maxT);
    const weightedScore = Number(
      (priceNorm * w.price + leadNorm * w.leadTime + qualityNorm * w.quality + termsNorm * w.terms).toFixed(1)
    );
    return { ...q, priceNorm, leadNorm, qualityNorm, termsNorm, weightedScore, rank: 0 };
  });

  scored.sort((a, b) => b.weightedScore - a.weightedScore || a.amountEur - b.amountEur);
  scored.forEach((s, i) => {
    s.rank = i + 1;
  });

  const best = scored[0];
  const avg = Number((prices.reduce((a, b) => a + b, 0) / prices.length).toFixed(2));

  return {
    eurTryRate: fx,
    normalizedWeights: w,
    rows: scored,
    bestQuote: best,
    lowestEur: minP,
    highestEur: maxP,
    averageEur: avg,
    savingsVsHighestEur: Number((maxP - best.amountEur).toFixed(2)),
    savingsVsAverageEur: Number((avg - best.amountEur).toFixed(2)),
  };
}

/* -------------------------------------------------------------------------- */
/*  Tedarikçi Performans Karnesi                                              */
/* -------------------------------------------------------------------------- */

export type ScorecardStatus = 'strong' | 'watch' | 'risky';

export const SCORECARD_LABEL_TR: Record<ScorecardStatus, string> = {
  get strong() {
    return pickLocaleText({ tr: 'Güçlü', en: 'Strong' });
  },
  get watch() {
    return pickLocaleText({ tr: 'İzlemede', en: 'Watch' });
  },
  get risky() {
    return pickLocaleText({ tr: 'Riskli', en: 'At Risk' });
  },
};

export interface SupplierPerformanceInput {
  id: string;
  labelTr: string;
  category: SupplierCategoryId;
  /** Zamanında teslim oranı (%) */
  onTimeDeliveryPct: number;
  /** Kalite / uygunluk oranı (%) */
  qualityPct: number;
  /** Sözleşme fiyatından sapma (% — 0 ideal, pozitif aşım) */
  priceVariancePct: number;
  /** Son 12 aydaki uygunsuzluk / gecikme olayı sayısı */
  incidentCount: number;
}

export interface SupplierScorecardRow extends SupplierPerformanceInput {
  score: number;
  status: ScorecardStatus;
}

export function evaluateSupplierScorecard(
  entries: readonly SupplierPerformanceInput[]
): SupplierScorecardRow[] {
  return entries.map((e) => {
    const otd = Math.max(0, Math.min(100, e.onTimeDeliveryPct));
    const qual = Math.max(0, Math.min(100, e.qualityPct));
    const varPenalty = Math.min(25, Math.max(0, e.priceVariancePct) * 2.5);
    const incPenalty = Math.min(30, Math.max(0, e.incidentCount) * 6);
    const raw = otd * 0.45 + qual * 0.55 - varPenalty - incPenalty;
    const score = Number(Math.max(0, Math.min(100, raw)).toFixed(1));
    const status: ScorecardStatus = score >= 80 ? 'strong' : score >= 60 ? 'watch' : 'risky';
    return { ...e, score, status };
  });
}

export function defaultSampleQuotes(category: SupplierCategoryId): QuoteInput[] {
  return localEntityRegistry.querySupplierQuotes(category).items.map((q) => ({ ...q }));
}

const liveScorecardMirror: SupplierPerformanceInput[] = [];
function syncSupplierScorecardMirror(): void {
  const items = localEntityRegistry.querySupplierScorecards().items;
  liveScorecardMirror.splice(0, liveScorecardMirror.length, ...items);
}
syncSupplierScorecardMirror();
localEntityRegistry.subscribe(syncSupplierScorecardMirror);

export const DEFAULT_SAMPLE_SCORECARD: readonly SupplierPerformanceInput[] = liveScorecardMirror;
