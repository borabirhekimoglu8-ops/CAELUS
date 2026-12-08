/**
 * Sefer Sonrası Kâr-Zarar Otopsisi (Post-Voyage Variance Waterfall).
 * Kuruşu kuruşuna tam uzlaşım (tamsayı sent hesabı):
 *   planProfitCents + Σ(bileşenler) === actualProfitCents  (hata = 0 sent).
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export const AUTOPSY_SAMPLE_NOTE_TR =
  'Planned figures are sourced from the active voyage model; enter your actual post-voyage figures for variance reconciliation.';

export interface VoyageFinancialSnapshot {
  /** Yolcu sayısı */
  passengers: number;
  /** Ortalama net bilet geliri (€/yolcu) */
  netFareEur: number;
  /** Yakıt tüketimi (ton) */
  fuelTons: number;
  /** Yakıt birim fiyatı (€/ton) */
  fuelPriceEurPerTon: number;
  /** Gecikme / sürastarya / rıhtım bekleme maliyeti (€) */
  delayCostEur: number;
  /** Hava kaynaklı rota sapması / iptal maliyeti (€) */
  weatherCostEur: number;
  /** Kur farkı maliyeti (€ — pozitif = kur zararı) */
  fxCostEur: number;
  /** Diğer sabit sefer masrafları (liman, karbon, mürettebat, €) */
  otherCostEur: number;
}

export type VarianceDriverId =
  | 'load_volume'
  | 'fare_mix'
  | 'fuel_price'
  | 'fuel_volume'
  | 'delay'
  | 'weather'
  | 'fx'
  | 'other';

export interface VarianceStep {
  id: VarianceDriverId;
  labelTr: string;
  /** € cinsinden etki (pozitif = kârı artırır, negatif = kârı azaltır). */
  deltaEur: number;
  /** Tamsayı sent cinsinden kesin değer. */
  deltaCents: number;
  /** Şelale başlangıç kümülatifi (€) */
  startEur: number;
  /** Şelale bitiş kümülatifi (€) */
  endEur: number;
  formulaTr: string;
}

export interface PostVoyageAutopsyResult {
  planRevenueEur: number;
  actualRevenueEur: number;
  planCostEur: number;
  actualCostEur: number;
  planProfitEur: number;
  actualProfitEur: number;
  totalVarianceEur: number;
  planProfitCents: number;
  actualProfitCents: number;
  totalVarianceCents: number;
  steps: VarianceStep[];
  /** Doğrulama: Σ(steps.deltaCents) − (actualProfitCents − planProfitCents) === 0 */
  reconciliationDiffCents: number;
}

const toCents = (eur: number) => Math.round(eur * 100);
const fromCents = (c: number) => Number((c / 100).toFixed(2));

function profitCents(s: VoyageFinancialSnapshot): { rev: number; cost: number; profit: number } {
  const rev = toCents(s.passengers * s.netFareEur);
  const fuel = toCents(s.fuelTons * s.fuelPriceEurPerTon);
  const cost =
    fuel +
    toCents(s.delayCostEur) +
    toCents(s.weatherCostEur) +
    toCents(s.fxCostEur) +
    toCents(s.otherCostEur);
  return { rev, cost, profit: rev - cost };
}

/**
 * Standart muhasebe varyans ayrıştırması (Laspeyres / Paasche kimliği):
 *  Gelir farkı = (Q_a − Q_p) × P_p  [Doluluk / hacim]
 *              + Q_a × (P_a − P_p)  [Fiyat / karışım]
 *  Yakıt maliyet farkı (kâr etkisi = −Δmaliyet):
 *              − (F_a − F_p) × Pf_p [Yakıt miktarı (hız/hava)]
 *              − F_a × (Pf_a − Pf_p)[Yakıt birim fiyatı]
 *  Diğer kalemler: −(Gecikme_a − Gecikme_p), −(Hava_a − Hava_p), −(Kur_a − Kur_p), −(Diğer_a − Diğer_p).
 *
 * Kuruşa yuvarlama kaynaklı ±1 sent artığı (varsa) mutlak olarak en büyük kaleme eklenerek
 * tam sent eşitliği garanti edilir.
 */
export function computePostVoyageAutopsy(
  plan: VoyageFinancialSnapshot,
  actual: VoyageFinancialSnapshot
): PostVoyageAutopsyResult {
  const p = profitCents(plan);
  const a = profitCents(actual);
  const totalVarCents = a.profit - p.profit;

  const tonUnit = pickLocaleText({ tr: 'ton', en: 't' });
  const raw: { id: VarianceDriverId; labelTr: string; cents: number; formulaTr: string }[] = [
    {
      id: 'load_volume',
      labelTr: pickLocaleText({ tr: 'Doluluk (yolcu hacmi)', en: 'Load factor (passenger volume)' }),
      cents: toCents((actual.passengers - plan.passengers) * plan.netFareEur),
      formulaTr: `(${actual.passengers} − ${plan.passengers}) × ${plan.netFareEur.toFixed(2)} €`,
    },
    {
      id: 'fare_mix',
      labelTr: pickLocaleText({ tr: 'Bilet fiyatı / karışım', en: 'Ticket fare / mix' }),
      cents: toCents(actual.passengers * (actual.netFareEur - plan.netFareEur)),
      formulaTr: `${actual.passengers} × (${actual.netFareEur.toFixed(2)} − ${plan.netFareEur.toFixed(2)}) €`,
    },
    {
      id: 'fuel_volume',
      labelTr: pickLocaleText({ tr: 'Yakıt miktarı (hız/deniz)', en: 'Fuel consumption (speed/sea state)' }),
      cents: -toCents((actual.fuelTons - plan.fuelTons) * plan.fuelPriceEurPerTon),
      formulaTr: `−(${actual.fuelTons.toFixed(2)} − ${plan.fuelTons.toFixed(2)}) ${tonUnit} × ${plan.fuelPriceEurPerTon} €`,
    },
    {
      id: 'fuel_price',
      labelTr: pickLocaleText({ tr: 'Yakıt birim fiyatı', en: 'Fuel unit price' }),
      cents: -toCents(actual.fuelTons * (actual.fuelPriceEurPerTon - plan.fuelPriceEurPerTon)),
      formulaTr: `−${actual.fuelTons.toFixed(2)} ${tonUnit} × (${actual.fuelPriceEurPerTon} − ${plan.fuelPriceEurPerTon}) €`,
    },
    {
      id: 'delay',
      labelTr: pickLocaleText({ tr: 'Gecikme / bekleme', en: 'Delay / waiting time' }),
      cents: -(toCents(actual.delayCostEur) - toCents(plan.delayCostEur)),
      formulaTr: `−(${actual.delayCostEur.toFixed(2)} − ${plan.delayCostEur.toFixed(2)}) €`,
    },
    {
      id: 'weather',
      labelTr: pickLocaleText({ tr: 'Hava / iptal maliyeti', en: 'Weather / cancellation cost' }),
      cents: -(toCents(actual.weatherCostEur) - toCents(plan.weatherCostEur)),
      formulaTr: `−(${actual.weatherCostEur.toFixed(2)} − ${plan.weatherCostEur.toFixed(2)}) €`,
    },
    {
      id: 'fx',
      labelTr: pickLocaleText({ tr: 'Kur farkı', en: 'FX variance' }),
      cents: -(toCents(actual.fxCostEur) - toCents(plan.fxCostEur)),
      formulaTr: `−(${actual.fxCostEur.toFixed(2)} − ${plan.fxCostEur.toFixed(2)}) €`,
    },
    {
      id: 'other',
      labelTr: pickLocaleText({ tr: 'Diğer sefer giderleri', en: 'Other voyage expenses' }),
      cents: -(toCents(actual.otherCostEur) - toCents(plan.otherCostEur)),
      formulaTr: `−(${actual.otherCostEur.toFixed(2)} − ${plan.otherCostEur.toFixed(2)}) €`,
    },
  ];

  // Yuvarlama artığını (genellikle 0 veya ±1 sent) mutlak en büyük sürücüye yansıt → 0 sent sapma
  const rawSum = raw.reduce((s, r) => s + r.cents, 0);
  const residual = totalVarCents - rawSum;
  if (residual !== 0) {
    let idx = 0;
    for (let i = 1; i < raw.length; i++) {
      if (Math.abs(raw[i].cents) > Math.abs(raw[idx].cents)) idx = i;
    }
    raw[idx].cents += residual;
  }

  let running = p.profit;
  const steps: VarianceStep[] = raw.map((r) => {
    const start = running;
    running += r.cents;
    return {
      id: r.id,
      labelTr: r.labelTr,
      deltaCents: r.cents,
      deltaEur: fromCents(r.cents),
      startEur: fromCents(start),
      endEur: fromCents(running),
      formulaTr: r.formulaTr,
    };
  });

  const sumCents = steps.reduce((s, x) => s + x.deltaCents, 0);

  return {
    planRevenueEur: fromCents(p.rev),
    actualRevenueEur: fromCents(a.rev),
    planCostEur: fromCents(p.cost),
    actualCostEur: fromCents(a.cost),
    planProfitEur: fromCents(p.profit),
    actualProfitEur: fromCents(a.profit),
    totalVarianceEur: fromCents(totalVarCents),
    planProfitCents: p.profit,
    actualProfitCents: a.profit,
    totalVarianceCents: totalVarCents,
    steps,
    reconciliationDiffCents: sumCents - totalVarCents,
  };
}
