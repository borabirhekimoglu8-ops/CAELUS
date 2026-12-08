/**
 * CAELUS OS · Dalga 2 · Modül 2 — Nash Dengesi / Oyun Teorisi Rakip Savaş Motoru
 *
 * İki aşamalı oyun (önce sefer/slot sayısı, sonra fiyat):
 *   Talep (farklılaştırılmış Bertrand, doğrusal):
 *     q_i = a_i − b·p_i + d·p_j ,   a_i = M · n_i^γ / (n_i^γ + n_j^γ)   (S-eğrisi frekans payı)
 *   Kapasite: satış_i = min(q_i, K_i),  K_i = koltuk_i · n_i
 *   Kâr: π_i = (p_i − c_i)·satış_i − F_sefer,i · n_i − F_sabit,i
 *
 * Fiyat aşaması: kapasite kısıtlı en iyi tepki
 *     p_i^BR = clamp( max( (a_i + d·p_j + b·c_i)/(2b) , (a_i + d·p_j − K_i)/b ), c_i, tavan_i )
 * Jacobi en iyi tepki yinelemesiyle çözülür (d < b ⇒ eğim ≤ d/b < 1, büzülme ⇒ tek denge).
 * Kapasite bağlayıcı değilse kapalı form:
 *     p_1* = (2b(a_1 + b c_1) + d(a_2 + b c_2)) / (4b² − d²)
 *
 * Slot aşaması: tüm (n_1, n_2) çiftleri için alt oyun fiyat dengesi → iki matrisli oyun;
 * saf Nash dengeleri + destek sayımı (support enumeration) ile karma dengeler.
 *
 * Varsayım: kapasite aşımında taşan yolcu rakibe geçmez (verimli tayınlama modellenmez).
 */
import { roundTo } from '../../domain/math/stats';
import { pickLocaleText } from '../../i18n/activeLocale';
import { installWorkerRpc } from './worker-rpc';

export interface OperatorProfile {
  name: string;
  marginalCostEurPerPax: number;
  costPerSailingEur: number;
  fixedCostEurPerDay?: number;
  seatsPerSailing: number;
  minSailingsPerDay: number;
  maxSailingsPerDay: number;
  /** Düzenleyici tavan fiyat (opsiyonel). */
  priceCapEur?: number;
}

export interface MarketModel {
  /** Günlük toplam potansiyel talep ölçeği M (yolcu). */
  marketSizePaxPerDay: number;
  /** Kendi fiyat duyarlılığı b (yolcu / €). */
  ownPriceSensitivity: number;
  /** Çapraz fiyat duyarlılığı d (yolcu / €), 0 ≤ d < b. */
  crossPriceSensitivity: number;
  /** Frekans payı üssü γ (S-eğrisi; 1 = doğrusal pay). */
  frequencyExponent: number;
}

export interface PriceEquilibrium {
  priceUs: number;
  priceRival: number;
  salesUs: number;
  salesRival: number;
  profitUs: number;
  profitRival: number;
  capacityBindingUs: boolean;
  capacityBindingRival: boolean;
  iterations: number;
  converged: boolean;
}

export interface MixedStrategyEquilibrium {
  us: { sailings: number; probability: number }[];
  rival: { sailings: number; probability: number }[];
  expectedProfitUs: number;
  expectedProfitRival: number;
}

export interface SlotGameResult {
  sailingsUs: number[];
  sailingsRival: number[];
  payoffUs: number[][];
  payoffRival: number[][];
  pureEquilibria: { sailingsUs: number; sailingsRival: number; equilibrium: PriceEquilibrium }[];
  mixedEquilibria: MixedStrategyEquilibrium[];
  recommended: { sailingsUs: number; sailingsRival: number; equilibrium: PriceEquilibrium; rationaleTr: string } | null;
}

interface Side {
  c: number;
  K: number;
  cap: number;
  n: number;
  fSail: number;
  fFix: number;
}

function validateMarket(m: MarketModel): void {
  if (!(m.ownPriceSensitivity > 0)) {
    throw new RangeError(pickLocaleText({ tr: 'ownPriceSensitivity > 0 olmalı', en: 'ownPriceSensitivity must be > 0' }));
  }
  if (!(m.crossPriceSensitivity >= 0 && m.crossPriceSensitivity < m.ownPriceSensitivity)) {
    throw new RangeError(
      pickLocaleText({
        tr: '0 ≤ crossPriceSensitivity < ownPriceSensitivity olmalı (tekil denge koşulu)',
        en: '0 <= crossPriceSensitivity < ownPriceSensitivity required (unique equilibrium condition)',
      })
    );
  }
  if (!(m.marketSizePaxPerDay > 0)) {
    throw new RangeError(pickLocaleText({ tr: 'marketSizePaxPerDay > 0 olmalı', en: 'marketSizePaxPerDay must be > 0' }));
  }
  if (!(m.frequencyExponent > 0)) {
    throw new RangeError(pickLocaleText({ tr: 'frequencyExponent > 0 olmalı', en: 'frequencyExponent must be > 0' }));
  }
}

export function frequencyIntercepts(m: MarketModel, nUs: number, nRival: number): { aUs: number; aRival: number } {
  const wu = Math.pow(Math.max(0, nUs), m.frequencyExponent);
  const wr = Math.pow(Math.max(0, nRival), m.frequencyExponent);
  const tot = wu + wr;
  if (tot === 0) return { aUs: 0, aRival: 0 };
  return { aUs: (m.marketSizePaxPerDay * wu) / tot, aRival: (m.marketSizePaxPerDay * wr) / tot };
}

function side(op: OperatorProfile, n: number): Side {
  return {
    c: op.marginalCostEurPerPax,
    K: op.seatsPerSailing * n,
    cap: op.priceCapEur ?? Number.POSITIVE_INFINITY,
    n,
    fSail: op.costPerSailingEur,
    fFix: op.fixedCostEurPerDay ?? 0,
  };
}

function demand(a: number, b: number, d: number, p: number, pj: number): number {
  return a - b * p + d * pj;
}

/** Kapasite ve tavan kısıtlı en iyi tepki fiyatı (kâr p'de içbükey ⇒ kesin optimum). */
export function bestResponsePrice(a: number, b: number, d: number, s: Pick<Side, 'c' | 'K' | 'cap'>, pRival: number): number {
  const pUnc = (a + d * pRival + b * s.c) / (2 * b);
  const pCap = (a + d * pRival - s.K) / b;
  const p = Math.max(pUnc, pCap);
  return Math.min(s.cap, Math.max(s.c, p));
}

function profitAt(a: number, b: number, d: number, s: Side, p: number, pj: number): { sales: number; profit: number } {
  const sales = Math.max(0, Math.min(s.K, demand(a, b, d, p, pj)));
  return { sales, profit: (p - s.c) * sales - s.fSail * s.n - s.fFix };
}

export function solvePriceEquilibrium(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel,
  sailingsUs: number,
  sailingsRival: number
): PriceEquilibrium {
  validateMarket(market);
  const { aUs, aRival } = frequencyIntercepts(market, sailingsUs, sailingsRival);
  const b = market.ownPriceSensitivity;
  const d = market.crossPriceSensitivity;
  const su = side(us, sailingsUs);
  const sr = side(rival, sailingsRival);
  let pu = su.c;
  let pr = sr.c;
  let it = 0;
  let converged = false;
  for (; it < 10_000; it++) {
    const nu = bestResponsePrice(aUs, b, d, su, pr);
    const nr = bestResponsePrice(aRival, b, d, sr, pu);
    const delta = Math.abs(nu - pu) + Math.abs(nr - pr);
    pu = nu;
    pr = nr;
    if (delta < 1e-10) {
      converged = true;
      break;
    }
  }
  const ru = profitAt(aUs, b, d, su, pu, pr);
  const rr = profitAt(aRival, b, d, sr, pr, pu);
  return {
    priceUs: pu,
    priceRival: pr,
    salesUs: ru.sales,
    salesRival: rr.sales,
    profitUs: ru.profit,
    profitRival: rr.profit,
    capacityBindingUs: demand(aUs, b, d, pu, pr) >= su.K - 1e-9,
    capacityBindingRival: demand(aRival, b, d, pr, pu) >= sr.K - 1e-9,
    iterations: it + 1,
    converged,
  };
}

/** Kapasite/tavan bağlayıcı değilken analitik Nash fiyatları (doğrulama için). */
export function closedFormNashPrices(
  aUs: number,
  aRival: number,
  b: number,
  d: number,
  cUs: number,
  cRival: number
): { priceUs: number; priceRival: number } {
  const den = 4 * b * b - d * d;
  return {
    priceUs: (2 * b * (aUs + b * cUs) + d * (aRival + b * cRival)) / den,
    priceRival: (2 * b * (aRival + b * cRival) + d * (aUs + b * cUs)) / den,
  };
}

/** Tek taraflı sapma denetimi: ızgara üzerinde daha kârlı fiyat var mı? (gstack QA kapısı) */
export function maxUnilateralDeviationGain(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel,
  sailingsUs: number,
  sailingsRival: number,
  eq: PriceEquilibrium,
  gridSteps = 4000
): { gainUs: number; gainRival: number } {
  const { aUs, aRival } = frequencyIntercepts(market, sailingsUs, sailingsRival);
  const b = market.ownPriceSensitivity;
  const d = market.crossPriceSensitivity;
  const su = side(us, sailingsUs);
  const sr = side(rival, sailingsRival);
  const scan = (a: number, s: Side, pj: number, base: number) => {
    const hi = Math.min(s.cap, Math.max(s.c + 1, (a + d * pj) / b));
    let best = -Infinity;
    for (let i = 0; i <= gridSteps; i++) {
      const p = s.c + ((hi - s.c) * i) / gridSteps;
      best = Math.max(best, profitAt(a, b, d, s, p, pj).profit);
    }
    return best - base;
  };
  return {
    gainUs: scan(aUs, su, eq.priceRival, eq.profitUs),
    gainRival: scan(aRival, sr, eq.priceUs, eq.profitRival),
  };
}

// ───────────────────────── İki matrisli oyun çözücü ─────────────────────────

function solveLinear(M: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const A = M.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-12) return null;
    [A[col], A[piv]] = [A[piv], A[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = (start: number) => {
    if (cur.length === k) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < n; i++) {
      cur.push(i);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

export interface BimatrixEquilibrium {
  x: number[];
  y: number[];
  payoffRow: number;
  payoffCol: number;
}

/** Saf Nash dengeleri (karşılıklı en iyi tepki hücreleri). */
export function pureNashEquilibria(A: number[][], B: number[][], eps = 1e-9): [number, number][] {
  const m = A.length;
  const n = A[0]?.length ?? 0;
  const out: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      let rowBest = true;
      for (let i2 = 0; i2 < m; i2++) if (A[i2][j] > A[i][j] + eps) rowBest = false;
      let colBest = true;
      for (let j2 = 0; j2 < n; j2++) if (B[i][j2] > B[i][j] + eps) colBest = false;
      if (rowBest && colBest) out.push([i, j]);
    }
  }
  return out;
}

/**
 * Destek sayımı (support enumeration) — dejenere olmayan oyunlarda tüm Nash dengelerini bulur.
 * Eşit boyutlu destek çiftleri için kayıtsızlık denklemleri çözülür; en iyi tepki koşulu doğrulanır.
 */
export function supportEnumeration(A: number[][], B: number[][], eps = 1e-9): BimatrixEquilibrium[] {
  const m = A.length;
  const n = A[0]?.length ?? 0;
  if (m > 8 || n > 8) {
    throw new RangeError(
      pickLocaleText({
        tr: 'Destek sayımı en fazla 8×8 strateji için çalıştırılır',
        en: 'Support enumeration is limited to at most 8x8 strategies',
      })
    );
  }
  const found: BimatrixEquilibrium[] = [];
  const seen = new Set<string>();
  for (let k = 1; k <= Math.min(m, n); k++) {
    const rowSets = combinations(m, k);
    const colSets = combinations(n, k);
    for (const S1 of rowSets) {
      for (const S2 of colSets) {
        // y: satır oyuncusunu S1 üzerinde kayıtsız kılar.  Bilinmeyenler [y_S2..., v]
        const My: number[][] = [];
        const ry: number[] = [];
        for (const i of S1) {
          My.push([...S2.map((j) => A[i][j]), -1]);
          ry.push(0);
        }
        My.push([...S2.map(() => 1), 0]);
        ry.push(1);
        const solY = solveLinear(My, ry);
        if (!solY) continue;
        const Mx: number[][] = [];
        const rx: number[] = [];
        for (const j of S2) {
          Mx.push([...S1.map((i) => B[i][j]), -1]);
          rx.push(0);
        }
        Mx.push([...S1.map(() => 1), 0]);
        rx.push(1);
        const solX = solveLinear(Mx, rx);
        if (!solX) continue;
        const ySup = solY.slice(0, k);
        const v = solY[k];
        const xSup = solX.slice(0, k);
        const u = solX[k];
        if (ySup.some((p) => p <= eps) || xSup.some((p) => p <= eps)) continue;
        const y = new Array<number>(n).fill(0);
        S2.forEach((j, idx) => (y[j] = ySup[idx]));
        const x = new Array<number>(m).fill(0);
        S1.forEach((i, idx) => (x[i] = xSup[idx]));
        let ok = true;
        for (let i = 0; i < m && ok; i++) {
          let ai = 0;
          for (let j = 0; j < n; j++) ai += A[i][j] * y[j];
          if (ai > v + 1e-7 * Math.max(1, Math.abs(v))) ok = false;
        }
        for (let j = 0; j < n && ok; j++) {
          let bj = 0;
          for (let i = 0; i < m; i++) bj += x[i] * B[i][j];
          if (bj > u + 1e-7 * Math.max(1, Math.abs(u))) ok = false;
        }
        if (!ok) continue;
        const key = [...x, ...y].map((p) => p.toFixed(6)).join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ x, y, payoffRow: v, payoffCol: u });
      }
    }
  }
  return found;
}

function range(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

export function solveSlotGame(us: OperatorProfile, rival: OperatorProfile, market: MarketModel): SlotGameResult {
  validateMarket(market);
  for (const op of [us, rival]) {
    if (!(Number.isInteger(op.minSailingsPerDay) && op.minSailingsPerDay >= 1 && op.maxSailingsPerDay >= op.minSailingsPerDay)) {
      throw new RangeError(
        pickLocaleText({
          tr: `${op.name}: 1 ≤ minSailingsPerDay ≤ maxSailingsPerDay tam sayı olmalı`,
          en: `${op.name}: 1 <= minSailingsPerDay <= maxSailingsPerDay integers required`,
        })
      );
    }
  }
  const nu = range(us.minSailingsPerDay, us.maxSailingsPerDay);
  const nr = range(rival.minSailingsPerDay, rival.maxSailingsPerDay);
  const eqGrid: PriceEquilibrium[][] = nu.map((a) => nr.map((b) => solvePriceEquilibrium(us, rival, market, a, b)));
  const A = eqGrid.map((row) => row.map((e) => e.profitUs));
  const B = eqGrid.map((row) => row.map((e) => e.profitRival));
  const pure = pureNashEquilibria(A, B).map(([i, j]) => ({ sailingsUs: nu[i], sailingsRival: nr[j], equilibrium: eqGrid[i][j] }));

  let mixed: MixedStrategyEquilibrium[] = [];
  if (nu.length <= 8 && nr.length <= 8) {
    mixed = supportEnumeration(A, B)
      .filter((e) => e.x.filter((p) => p > 1e-9).length > 1 || e.y.filter((p) => p > 1e-9).length > 1)
      .map((e) => ({
        us: e.x.map((p, i) => ({ sailings: nu[i], probability: p })).filter((s) => s.probability > 1e-9),
        rival: e.y.map((p, j) => ({ sailings: nr[j], probability: p })).filter((s) => s.probability > 1e-9),
        expectedProfitUs: e.payoffRow,
        expectedProfitRival: e.payoffCol,
      }));
  }

  let recommended: SlotGameResult['recommended'] = null;
  if (pure.length > 0) {
    const ranked = [...pure].sort((x, y) => {
      const jx = x.equilibrium.profitUs + x.equilibrium.profitRival;
      const jy = y.equilibrium.profitUs + y.equilibrium.profitRival;
      if (Math.abs(jy - jx) > 1e-6) return jy - jx;
      return x.sailingsUs + x.sailingsRival - (y.sailingsUs + y.sailingsRival);
    });
    const best = ranked[0];
    recommended = {
      ...best,
      rationaleTr:
        pure.length === 1
          ? pickLocaleText({
              tr: `Tek saf Nash dengesi: biz ${best.sailingsUs} sefer, rakip ${best.sailingsRival} sefer; fiyatlar ${roundTo(best.equilibrium.priceUs, 2)} € / ${roundTo(best.equilibrium.priceRival, 2)} €.`,
              en: `Unique pure Nash equilibrium: us ${best.sailingsUs} sailing(s), rival ${best.sailingsRival} sailing(s); fares ${roundTo(best.equilibrium.priceUs, 2)} EUR / ${roundTo(best.equilibrium.priceRival, 2)} EUR.`,
            })
          : pickLocaleText({
              tr: `${pure.length} saf denge arasından ortak kârı en yüksek (getiri baskın) denge seçildi: biz ${best.sailingsUs}, rakip ${best.sailingsRival} sefer.`,
              en: `Selected highest joint-profit (payoff-dominant) equilibrium among ${pure.length} pure equilibria: us ${best.sailingsUs}, rival ${best.sailingsRival} sailing(s).`,
            }),
    };
  }

  return { sailingsUs: nu, sailingsRival: nr, payoffUs: A, payoffRival: B, pureEquilibria: pure, mixedEquilibria: mixed, recommended };
}

export interface PriceCutResponse {
  rivalPriceEur: number;
  /** Rakibin taahhüt ettiği fiyata karşı bizim optimal (kapasite kısıtlı) fiyatımız. */
  bestResponsePriceEur: number;
  bestResponseProfitEur: number;
  holdPriceProfitEur: number;
  matchPriceProfitEur: number;
  nashBefore: PriceEquilibrium;
  /** Rakibin indirimli fiyattaki kârı vs. kendi en iyi tepkisindeki kârı (inandırıcılık). */
  rivalProfitAtCutEur: number;
  rivalProfitAtOwnBestResponseEur: number;
  cutIsCredible: boolean;
  actionTr: 'Hold Price' | 'Partial Match' | 'Full Match' | 'Fiyatı Koru' | 'Kısmi Eşle' | 'Tam Eşle';
}

export function respondToPriceCut(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel,
  sailingsUs: number,
  sailingsRival: number,
  rivalNewPriceEur: number
): PriceCutResponse {
  const nashBefore = solvePriceEquilibrium(us, rival, market, sailingsUs, sailingsRival);
  const { aUs, aRival } = frequencyIntercepts(market, sailingsUs, sailingsRival);
  const b = market.ownPriceSensitivity;
  const d = market.crossPriceSensitivity;
  const su = side(us, sailingsUs);
  const sr = side(rival, sailingsRival);
  const br = bestResponsePrice(aUs, b, d, su, rivalNewPriceEur);
  const brProfit = profitAt(aUs, b, d, su, br, rivalNewPriceEur).profit;
  const hold = profitAt(aUs, b, d, su, nashBefore.priceUs, rivalNewPriceEur).profit;
  const matchP = Math.max(su.c, rivalNewPriceEur);
  const match = profitAt(aUs, b, d, su, matchP, rivalNewPriceEur).profit;
  const rivalAtCut = profitAt(aRival, b, d, sr, rivalNewPriceEur, br).profit;
  const rivalBr = bestResponsePrice(aRival, b, d, sr, br);
  const rivalAtBr = profitAt(aRival, b, d, sr, rivalBr, br).profit;
  const tol = 1e-6 * Math.max(1, Math.abs(rivalAtBr));
  const moved = nashBefore.priceUs - br;
  const totalCut = nashBefore.priceUs - matchP;
  let actionTr: PriceCutResponse['actionTr'] = pickLocaleText({ tr: 'Kısmi Eşle', en: 'Partial Match' });
  if (Math.abs(moved) < 0.01) actionTr = pickLocaleText({ tr: 'Fiyatı Koru', en: 'Hold Price' });
  else if (totalCut > 0 && moved >= totalCut - 0.01) actionTr = pickLocaleText({ tr: 'Tam Eşle', en: 'Full Match' });
  return {
    rivalPriceEur: rivalNewPriceEur,
    bestResponsePriceEur: br,
    bestResponseProfitEur: brProfit,
    holdPriceProfitEur: hold,
    matchPriceProfitEur: match,
    nashBefore,
    rivalProfitAtCutEur: rivalAtCut,
    rivalProfitAtOwnBestResponseEur: rivalAtBr,
    cutIsCredible: rivalAtCut >= rivalAtBr - tol,
    actionTr,
  };
}

export interface ExtraSailingResponse {
  rivalSailings: number;
  bestSailingsUs: number;
  equilibrium: PriceEquilibrium;
  profitBySailingsUs: { sailings: number; profitEur: number }[];
}

export function respondToExtraSailing(
  us: OperatorProfile,
  rival: OperatorProfile,
  market: MarketModel,
  rivalNewSailings: number
): ExtraSailingResponse {
  const options = range(us.minSailingsPerDay, us.maxSailingsPerDay).map((n) => ({
    sailings: n,
    eq: solvePriceEquilibrium(us, rival, market, n, rivalNewSailings),
  }));
  const best = options.reduce((x, y) => (y.eq.profitUs > x.eq.profitUs + 1e-9 ? y : x));
  return {
    rivalSailings: rivalNewSailings,
    bestSailingsUs: best.sailings,
    equilibrium: best.eq,
    profitBySailingsUs: options.map((o) => ({ sailings: o.sailings, profitEur: o.eq.profitUs })),
  };
}

installWorkerRpc({
  SOLVE_SLOT_GAME: (p: { us: OperatorProfile; rival: OperatorProfile; market: MarketModel }) => solveSlotGame(p.us, p.rival, p.market),
  PRICE_CUT_RESPONSE: (p: { us: OperatorProfile; rival: OperatorProfile; market: MarketModel; sailingsUs: number; sailingsRival: number; rivalNewPriceEur: number }) =>
    respondToPriceCut(p.us, p.rival, p.market, p.sailingsUs, p.sailingsRival, p.rivalNewPriceEur),
  EXTRA_SAILING_RESPONSE: (p: { us: OperatorProfile; rival: OperatorProfile; market: MarketModel; rivalNewSailings: number }) =>
    respondToExtraSailing(p.us, p.rival, p.market, p.rivalNewSailings),
});
