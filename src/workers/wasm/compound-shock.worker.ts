/**
 * CAELUS OS · Dalga 2 · Modül 3 — Bileşik Şok Stres Testi (Compound Shock Engine)
 *
 * Eşzamanlı krizleri (boğaz kapanması, yakıt fiyat sıçraması, fırtına, gemi havuzda)
 * gün gün deterministik nakit akışı simülasyonuyla birleştirir ve filonun nakit dayanma
 * gününü (runway) hesaplar. Her şok tek başına ve birlikte koşulur; doğrusal olmayan
 * etkileşim payı = bileşik etki − Σ tekil etkiler.
 *
 * Kurallar:
 *   • Fırtına: sürekli rüzgâr ≥ geminin azami işletme rüzgârı ⇒ gemi seferden çekilir
 *     (gelir 0, seyir yakıtı 0 × idleFuelFraction, sabit opex sürer).
 *   • Boğaz kapanması: etkilenen hat payı s = (etkilenen hat / geminin hatları);
 *     gelir × (1 − kayıpOranı·s), yakıt × (1 + (sapmaÇarpanı − 1)·s).
 *   • Yakıt sıçraması: çakışan şoklarda çarpanlar çarpılır.
 *   • Havuz: gemi geliri ve yakıtı 0, opex sürer, havuz maliyeti başlangıç gününde ödenir.
 *   • Nakit iflası: nakit + kredi limiti < 0 olduğu ilk gün.
 */
import { roundTo } from '../../domain/math/stats';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import {
  runCompoundShockMonteCarlo,
  type CompoundShockInput as FinanceCompoundShockInput,
} from '../../engines/finance/compoundShock';
import { installWorkerRpc } from './worker-rpc';

export interface ShockVessel {
  id: string;
  name: string;
  dailyRevenueEur: number;
  dailyOpexEur: number;
  fuelTonsPerDay: number;
  routeIds: string[];
  maxOperatingWindKnots: number;
}

export interface FleetFinancials {
  cashEur: number;
  creditLineEur: number;
  fuelPriceEurPerTon: number;
  dailyOverheadEur: number;
  /** Fırtınada limanda bekleyen geminin seyir yakıtına oranla tüketimi (varsayılan 0). */
  idleFuelFraction?: number;
}

export type CompoundShock =
  | { kind: 'strait_closure'; label?: string; startDay: number; durationDays: number; affectedRouteIds: string[]; detourDistanceFactor: number; revenueLossFraction: number }
  | { kind: 'fuel_spike'; label?: string; startDay: number; durationDays: number; priceMultiplier: number }
  | { kind: 'storm'; label?: string; startDay: number; durationDays: number; sustainedWindKnots: number }
  | { kind: 'drydock'; label?: string; startDay: number; durationDays: number; vesselId: string; costEur: number };

export interface CompoundShockInput {
  vessels: ShockVessel[];
  financials: FleetFinancials;
  shocks: CompoundShock[];
  horizonDays?: number;
}

export interface RunwayTrace {
  survivalDays: number | null;
  survivesHorizon: boolean;
  minimumCashEur: number;
  dayOfMinimum: number;
  endingCashEur: number;
  peakDailyBurnEur: number;
  dailyCash: number[];
}

export interface CompoundShockResult {
  horizonDays: number;
  baseline: RunwayTrace;
  compound: RunwayTrace;
  perShock: { label: string; kind: CompoundShock['kind']; cumulativeImpactEur: number; survivalDays: number | null }[];
  compoundImpactEur: number;
  sumOfIndividualImpactsEur: number;
  /** Negatif = şoklar birbirini büyütür (süper-toplamsal kayıp). */
  interactionEur: number;
  verdictTr: 'Resilient' | 'Warning' | 'Critical' | 'Dayanıklı' | 'Uyarı' | 'Kritik';
  summaryTr: string;
}

function active(s: CompoundShock, day: number): boolean {
  return day >= s.startDay && day < s.startDay + s.durationDays;
}

function validate(input: CompoundShockInput): void {
  if (!input.vessels.length) {
    throw new RangeError(pickLocaleText({ tr: 'En az bir gemi gerekli', en: 'At least one vessel is required' }));
  }
  const ids = new Set(input.vessels.map((v) => v.id));
  if (ids.size !== input.vessels.length) {
    throw new RangeError(pickLocaleText({ tr: 'Gemi kimlikleri benzersiz olmalı', en: 'Vessel IDs must be unique' }));
  }
  for (const s of input.shocks) {
    if (!(s.durationDays >= 0 && s.startDay >= 0)) {
      throw new RangeError(pickLocaleText({ tr: 'Şok başlangıç/süre ≥ 0 olmalı', en: 'Shock startDay/durationDays must be >= 0' }));
    }
    if (s.kind === 'drydock' && !ids.has(s.vesselId)) {
      throw new RangeError(pickLocaleText({ tr: `Havuz şoku bilinmeyen gemi: ${s.vesselId}`, en: `Drydock shock references unknown vessel: ${s.vesselId}` }));
    }
    if (s.kind === 'fuel_spike' && !(s.priceMultiplier > 0)) {
      throw new RangeError(pickLocaleText({ tr: 'priceMultiplier > 0 olmalı', en: 'priceMultiplier must be > 0' }));
    }
    if (s.kind === 'strait_closure' && !(s.revenueLossFraction >= 0 && s.revenueLossFraction <= 1 && s.detourDistanceFactor >= 1)) {
      throw new RangeError(
        pickLocaleText({
          tr: 'Boğaz kapanması: 0 ≤ revenueLossFraction ≤ 1 ve detourDistanceFactor ≥ 1 olmalı',
          en: 'Strait closure requires 0 <= revenueLossFraction <= 1 and detourDistanceFactor >= 1',
        })
      );
    }
  }
}

export function simulateRunway(input: CompoundShockInput, shocks: CompoundShock[]): RunwayTrace {
  const horizon = input.horizonDays ?? 365;
  const f = input.financials;
  const idleFrac = f.idleFuelFraction ?? 0;
  let cash = f.cashEur;
  let survivalDays: number | null = null;
  let minCash = cash;
  let dayOfMin = 0;
  let peakBurn = 0;
  const dailyCash: number[] = [];

  for (let day = 0; day < horizon; day++) {
    const act = shocks.filter((s) => active(s, day));
    let priceMult = 1;
    for (const s of act) if (s.kind === 'fuel_spike') priceMult *= s.priceMultiplier;
    const fuelPrice = f.fuelPriceEurPerTon * priceMult;
    let flow = -f.dailyOverheadEur;

    for (const v of input.vessels) {
      let revenue = v.dailyRevenueEur;
      let fuelTons = v.fuelTonsPerDay;
      let operating = true;
      for (const s of act) {
        if (s.kind === 'drydock' && s.vesselId === v.id) {
          operating = false;
          fuelTons = 0;
          if (day === s.startDay) flow -= s.costEur;
        }
      }
      if (operating) {
        for (const s of act) {
          if (s.kind === 'storm' && s.sustainedWindKnots >= v.maxOperatingWindKnots) {
            operating = false;
            fuelTons = v.fuelTonsPerDay * idleFrac;
          }
        }
      }
      if (!operating) revenue = 0;
      if (operating && v.routeIds.length) {
        for (const s of act) {
          if (s.kind !== 'strait_closure') continue;
          const hit = v.routeIds.filter((r) => s.affectedRouteIds.includes(r)).length;
          const share = hit / v.routeIds.length;
          revenue *= 1 - s.revenueLossFraction * share;
          fuelTons *= 1 + (s.detourDistanceFactor - 1) * share;
        }
      }
      flow += revenue - v.dailyOpexEur - fuelTons * fuelPrice;
    }

    cash += flow;
    if (-flow > peakBurn) peakBurn = -flow;
    if (cash < minCash) {
      minCash = cash;
      dayOfMin = day + 1;
    }
    dailyCash.push(roundTo(cash, 2));
    if (survivalDays === null && cash + f.creditLineEur < 0) survivalDays = day;
  }

  return {
    survivalDays,
    survivesHorizon: survivalDays === null,
    minimumCashEur: roundTo(minCash, 2),
    dayOfMinimum: dayOfMin,
    endingCashEur: roundTo(cash, 2),
    peakDailyBurnEur: roundTo(peakBurn, 2),
    dailyCash,
  };
}

const KIND_LABELS: Record<CompoundShock['kind'], { tr: string; en: string }> = {
  strait_closure: { tr: 'Boğaz kapanması', en: 'Strait closure' },
  fuel_spike: { tr: 'Yakıt fiyat şoku', en: 'Fuel price shock' },
  storm: { tr: 'Fırtına', en: 'Storm' },
  drydock: { tr: 'Gemi havuzda', en: 'Vessel in drydock' },
};

export function runCompoundShock(input: CompoundShockInput): CompoundShockResult {
  validate(input);
  const horizon = input.horizonDays ?? 365;
  const baseline = simulateRunway(input, []);
  const compound = simulateRunway(input, input.shocks);
  const perShock = input.shocks.map((s) => {
    const t = simulateRunway(input, [s]);
    return {
      label: s.label ?? pickLocaleText(KIND_LABELS[s.kind]),
      kind: s.kind,
      cumulativeImpactEur: roundTo(t.endingCashEur - baseline.endingCashEur, 2),
      survivalDays: t.survivalDays,
    };
  });
  const compoundImpact = roundTo(compound.endingCashEur - baseline.endingCashEur, 2);
  const sumInd = roundTo(perShock.reduce((a, p) => a + p.cumulativeImpactEur, 0), 2);
  const verdictTr: CompoundShockResult['verdictTr'] = compound.survivesHorizon
    ? pickLocaleText({ tr: 'Dayanıklı', en: 'Resilient' })
    : (compound.survivalDays ?? 0) < 90
      ? pickLocaleText({ tr: 'Kritik', en: 'Critical' })
      : pickLocaleText({ tr: 'Uyarı', en: 'Warning' });
  const intlLocale = getActiveIntlLocale();
  const minCashText = compound.minimumCashEur.toLocaleString(intlLocale);
  const peakBurnText = compound.peakDailyBurnEur.toLocaleString(intlLocale);
  const summaryTr = compound.survivesHorizon
    ? pickLocaleText({
        tr: `Filo ${horizon} günlük ufukta bileşik şoku nakit + kredi limitiyle karşılıyor; en düşük nakit ${minCashText} € (gün ${compound.dayOfMinimum}).`,
        en: `Fleet withstands compound shock across the ${horizon}-day horizon with cash + credit line; minimum cash ${minCashText} EUR (day ${compound.dayOfMinimum}).`,
      })
    : pickLocaleText({
        tr: `Bileşik şokta nakit + kredi limiti ${compound.survivalDays}. günde tükeniyor; tepe günlük yanma ${peakBurnText} €.`,
        en: `Under compound shock, cash + credit line is exhausted on day ${compound.survivalDays}; peak daily burn ${peakBurnText} EUR.`,
      });
  return {
    horizonDays: horizon,
    baseline,
    compound,
    perShock,
    compoundImpactEur: compoundImpact,
    sumOfIndividualImpactsEur: sumInd,
    interactionEur: roundTo(compoundImpact - sumInd, 2),
    verdictTr,
    summaryTr,
  };
}

installWorkerRpc({
  RUN_COMPOUND_SHOCK: (payload: CompoundShockInput) => runCompoundShock(payload),
  RUN_FINANCE_MONTE_CARLO: (payload: FinanceCompoundShockInput) =>
    runCompoundShockMonteCarlo(payload),
});
