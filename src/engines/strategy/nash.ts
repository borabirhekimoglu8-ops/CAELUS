/**
 * 2 oyunculu Normal-Form Oyun ve Nash Dengesi motoru (saf TypeScript, deterministik).
 * - Saf strateji Nash dengeleri (en iyi tepki kesişimi)
 * - 2×2 oyunlar için karışık strateji Nash dengesi (kapalı form)
 * - Rakip fiyat/slot stratejisine göre günlük net marj getiri matrisi üretici
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export interface PayoffCell {
  /** Bizim getirimiz (ör. günlük net katkı, €) */
  rowPayoff: number;
  /** Rakip getirisi */
  colPayoff: number;
}

export interface NormalFormGame {
  rowLabelsTr: readonly string[];
  colLabelsTr: readonly string[];
  /** cells[r][c] */
  cells: readonly (readonly PayoffCell[])[];
}

export interface MixedNash2x2 {
  /** Bizim 0. stratejiyi oynama olasılığımız p ∈ (0, 1) */
  pRow0: number;
  /** Rakibin 0. stratejiyi oynama olasılığı q ∈ (0, 1) */
  qCol0: number;
  expectedRowPayoff: number;
  expectedColPayoff: number;
}

export interface NashAnalysis {
  pureEquilibria: { row: number; col: number }[];
  bestRowForCol: number[][]; // her sütun c için en iyi satır indisleri
  bestColForRow: number[][]; // her satır r için en iyi sütun indisleri
  mixed2x2: MixedNash2x2 | null;
}

const EPS = 1e-9;

export function solveNashGame(game: NormalFormGame): NashAnalysis {
  const R = game.cells.length;
  const C = R > 0 ? game.cells[0].length : 0;

  const bestRowForCol: number[][] = [];
  for (let c = 0; c < C; c++) {
    let maxVal = -Infinity;
    for (let r = 0; r < R; r++) {
      if (game.cells[r][c].rowPayoff > maxVal) maxVal = game.cells[r][c].rowPayoff;
    }
    const winners: number[] = [];
    for (let r = 0; r < R; r++) {
      if (game.cells[r][c].rowPayoff >= maxVal - EPS) winners.push(r);
    }
    bestRowForCol.push(winners);
  }

  const bestColForRow: number[][] = [];
  for (let r = 0; r < R; r++) {
    let maxVal = -Infinity;
    for (let c = 0; c < C; c++) {
      if (game.cells[r][c].colPayoff > maxVal) maxVal = game.cells[r][c].colPayoff;
    }
    const winners: number[] = [];
    for (let c = 0; c < C; c++) {
      if (game.cells[r][c].colPayoff >= maxVal - EPS) winners.push(c);
    }
    bestColForRow.push(winners);
  }

  const pureEquilibria: { row: number; col: number }[] = [];
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      if (bestRowForCol[c].includes(r) && bestColForRow[r].includes(c)) {
        pureEquilibria.push({ row: r, col: c });
      }
    }
  }

  // Saf strateji dengesi yoksa ve oyun 2×2 ise karışık strateji Nash dengesini çöz
  let mixed2x2: MixedNash2x2 | null = null;
  if (R === 2 && C === 2) {
    const a00 = game.cells[0][0].rowPayoff;
    const a01 = game.cells[0][1].rowPayoff;
    const a10 = game.cells[1][0].rowPayoff;
    const a11 = game.cells[1][1].rowPayoff;
    const b00 = game.cells[0][0].colPayoff;
    const b01 = game.cells[0][1].colPayoff;
    const b10 = game.cells[1][0].colPayoff;
    const b11 = game.cells[1][1].colPayoff;

    // Rakibin q olasılığı bizim satırlarımızı farksız kılar:
    // a00*q + a01*(1-q) = a10*q + a11*(1-q) => q = (a11 - a01) / (a00 - a01 - a10 + a11)
    const denomQ = a00 - a01 - a10 + a11;
    // Bizim p olasılığımız rakibin sütunlarını farksız kılar:
    // b00*p + b10*(1-p) = b01*p + b11*(1-p) => p = (b11 - b10) / (b00 - b01 - b10 + b11)
    const denomP = b00 - b01 - b10 + b11;
    if (Math.abs(denomQ) > EPS && Math.abs(denomP) > EPS) {
      const q = (a11 - a01) / denomQ;
      const p = (b11 - b10) / denomP;
      if (p > EPS && p < 1 - EPS && q > EPS && q < 1 - EPS) {
        mixed2x2 = {
          pRow0: Number(p.toFixed(4)),
          qCol0: Number(q.toFixed(4)),
          expectedRowPayoff: Number((a00 * q + a01 * (1 - q)).toFixed(2)),
          expectedColPayoff: Number((b00 * p + b10 * (1 - p)).toFixed(2)),
        };
      }
    }
  }

  return { pureEquilibria, bestRowForCol, bestColForRow, mixed2x2 };
}

/* -------------------------------------------------------------------------- */
/*  Denizcilik fiyat / slot rekabet matrisi üreticisi                         */
/* -------------------------------------------------------------------------- */

export interface MaritimeGameInput {
  /** Baz bilet fiyatı (€) */
  baseFareEur: number;
  /** Rakibin referans fiyatı (€) */
  competitorFareEur: number;
  /** Günlük toplam hat pazarı talebi (yolcu, iki yön toplam) */
  dailyMarketDemandPax: number;
  /** Bizim günlük kapasitemiz (koltuk) */
  ourDailyCapacity: number;
  /** Günlük sabit işletme gideri (€) */
  ourDailyFixedCostEur: number;
  /** Yolcu başı değişken maliyet (€ — komisyon, liman vergisi) */
  variableCostPerPaxEur: number;
  /** Fiyat kırımı oranı (%) — ör. %15 */
  undercutPct: number;
  /** Fiyat duyarlılığı (çapraz geçiş katsayısı) */
  priceSensitivity?: number;
  /** Altın slot tercih primi (talep payı katkısı, puan) */
  goldenSlotBonusPct?: number;
}

export interface MaritimeNashScenario {
  game: NormalFormGame;
  analysis: NashAnalysis;
  /** Rakip fiyat kırarsa bizim en iyi yanıtımız */
  undercutResponse: {
    competitorColIndex: number;
    bestRowIndex: number;
    bestStrategyTr: string;
    ourPayoffEur: number;
    vsMatchDiffEur: number;
  };
}

export const NASH_ASSUMPTION_NOTE_TR =
  'Market share switching model (logit-like price sensitivity and golden-slot preference bonus) is a CAELUS competitive assumption; competitor cost structures are not public.';

export function buildMaritimePricingGame(input: MaritimeGameInput): MaritimeNashScenario {
  const base = Math.max(5, input.baseFareEur);
  const compBase = Math.max(5, input.competitorFareEur);
  const cut = Math.max(5, Math.min(35, input.undercutPct)) / 100;
  const sens = Math.max(0.02, input.priceSensitivity ?? 0.08);
  const slotBonus = Math.max(0, input.goldenSlotBonusPct ?? 8) / 100;

  const upPct = Math.round(cut * 70);
  const cutPct = Math.round(cut * 100);
  const ourPrices = [
    {
      label: pickLocaleText({
        tr: `Yüksek (+%${upPct}) · Altın Slot`,
        en: `Premium (+${upPct}%) · Golden Slot`,
      }),
      price: Number((base * (1 + cut * 0.7)).toFixed(1)),
      slot: slotBonus,
    },
    {
      label: pickLocaleText({
        tr: 'Baz Tarife · Altın Slot',
        en: 'Base Fare · Golden Slot',
      }),
      price: Number(base.toFixed(1)),
      slot: slotBonus,
    },
    {
      label: pickLocaleText({
        tr: `Fiyat Kır (−%${cutPct}) · Standart`,
        en: `Undercut (−${cutPct}%) · Standard`,
      }),
      price: Number((base * (1 - cut)).toFixed(1)),
      slot: 0,
    },
  ];

  const compPrices = [
    {
      label: pickLocaleText({ tr: `Yüksek (+%${upPct})`, en: `Premium (+${upPct}%)` }),
      price: Number((compBase * (1 + cut * 0.7)).toFixed(1)),
      slot: slotBonus,
    },
    {
      label: pickLocaleText({ tr: 'Baz Tarife', en: 'Base Fare' }),
      price: Number(compBase.toFixed(1)),
      slot: slotBonus * 0.6,
    },
    {
      label: pickLocaleText({ tr: `Fiyat Kır (−%${cutPct})`, en: `Undercut (−${cutPct}%)` }),
      price: Number((compBase * (1 - cut)).toFixed(1)),
      slot: 0,
    },
  ];

  const cells: PayoffCell[][] = ourPrices.map((ours) =>
    compPrices.map((comp) => {
      // Fiyat farkı ve slot avantajına göre pazar payı (0.15..0.85 arası sınırlı)
      const priceDiff = comp.price - ours.price; // pozitifse biz ucuzuz
      const rawShare = 0.5 + sens * (priceDiff / Math.max(1, base)) * 4 + (ours.slot - comp.slot);
      const ourShare = Math.max(0.15, Math.min(0.85, rawShare));
      // Ortalama piyasa fiyatı düştükçe toplam pazar hafifçe genişler (esneklik 0.45)
      const avgMarketPrice = (ours.price + comp.price) / 2;
      const marketScale = Math.pow(Math.max(0.5, base / Math.max(1, avgMarketPrice)), 0.45);
      const totalDemand = input.dailyMarketDemandPax * marketScale;

      const ourPax = Math.min(input.ourDailyCapacity, Math.round(totalDemand * ourShare));
      const compPax = Math.min(input.ourDailyCapacity, Math.round(totalDemand * (1 - ourShare)));

      const ourMargin = Math.round(
        ourPax * (ours.price - input.variableCostPerPaxEur) - input.ourDailyFixedCostEur
      );
      const compMargin = Math.round(
        compPax * (comp.price - input.variableCostPerPaxEur) - input.ourDailyFixedCostEur * 0.98
      );
      return { rowPayoff: ourMargin, colPayoff: compMargin };
    })
  );

  const game: NormalFormGame = {
    rowLabelsTr: ourPrices.map((o) => o.label),
    colLabelsTr: compPrices.map((c) => c.label),
    cells,
  };
  const analysis = solveNashGame(game);

  const undercutCol = 2;
  const bestRow = analysis.bestRowForCol[undercutCol][0] ?? 1;
  const bestPayoff = cells[bestRow][undercutCol].rowPayoff;
  const matchPayoff = cells[2][undercutCol].rowPayoff;

  return {
    game,
    analysis,
    undercutResponse: {
      competitorColIndex: undercutCol,
      bestRowIndex: bestRow,
      bestStrategyTr: game.rowLabelsTr[bestRow],
      ourPayoffEur: bestPayoff,
      vsMatchDiffEur: bestPayoff - matchPayoff,
    },
  };
}
