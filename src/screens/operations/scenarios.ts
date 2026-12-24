import {
  getActiveIntlLocale,
  pickLocaleText,
  type ActiveLocaleCode,
} from '../../i18n/activeLocale';
import type { BaseContext, CalcEvidence } from '../../platform/types';
import {
  computeTurnaround,
  defaultQueueInput,
  DEFAULT_QUEUE_ASSUMPTIONS,
  DEFAULT_TURNAROUND_ASSUMPTIONS,
  type TurnaroundResult,
} from '../../engines/operations/turnaround';
import type { StationResult } from '../../engines/operations/queueing';
import {
  computeProforma,
  defaultChargeCoefficients,
  type ChargeCoefficients,
  type Proforma,
} from '../../engines/operations/portCharges';
import { resolveOpsVessel, type OpsVessel } from '../../engines/operations/vessel';
import {
  fmtLocalePct,
  localizeParallelWinner,
  localizeQueueStation,
} from '../screenLocale';

/**
 * Shared pure scenario runners for Operations screens and Board Pack (single source of truth).
 */

const unboundedText = (locale?: ActiveLocaleCode) =>
  pickLocaleText({ tr: 'sınırsız', en: 'unbounded', el: 'απεριόριστο', fr: 'illimité' }, locale);

export const n1 = (x: number, locale?: ActiveLocaleCode): string =>
  Number.isFinite(x)
    ? x.toLocaleString(getActiveIntlLocale(locale), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : unboundedText(locale);
export const n2 = (x: number, locale?: ActiveLocaleCode): string =>
  Number.isFinite(x)
    ? x.toLocaleString(getActiveIntlLocale(locale), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : unboundedText(locale);
export const n0 = (x: number, locale?: ActiveLocaleCode): string =>
  Number.isFinite(x) ? Math.round(x).toLocaleString(getActiveIntlLocale(locale)) : unboundedText(locale);

/* -------------------------------------------------------------------------- */
/*  Turnaround + Queue                                                        */
/* -------------------------------------------------------------------------- */

export interface TurnaroundParams {
  loadFactorPct: number;
  schengenGate: boolean;
  passportDesks: number;
  visaDesks: number;
  passportServiceSec: number;
  visaSharePct: number;
  targetWaitMin: number;
  plannedSlotMin: number;
}

export function defaultTurnaroundParams(ctx: BaseContext): TurnaroundParams {
  const optTurn = ctx.evalBundle?.optimization?.turnaroundMinutes ?? 0;
  return {
    loadFactorPct: ctx.params.expectedLoadFactorPct,
    schengenGate: ctx.destinationPort?.schengenGate ?? false,
    passportDesks: DEFAULT_QUEUE_ASSUMPTIONS.passportDesks,
    visaDesks: DEFAULT_QUEUE_ASSUMPTIONS.visaDesks,
    passportServiceSec: DEFAULT_QUEUE_ASSUMPTIONS.passportServiceSec,
    visaSharePct: DEFAULT_QUEUE_ASSUMPTIONS.visaSharePct,
    targetWaitMin: DEFAULT_QUEUE_ASSUMPTIONS.targetWaitMin,
    plannedSlotMin: optTurn > 0 ? optTurn : 35,
  };
}

export interface TurnaroundRun {
  vessel: OpsVessel;
  params: TurnaroundParams;
  paxDisembarking: number;
  carCount: number;
  result: TurnaroundResult;
}

export function runTurnaround(ctx: BaseContext, p: TurnaroundParams): TurnaroundRun {
  const vessel = resolveOpsVessel(ctx.vessel);
  const lf = Math.max(0, Math.min(100, p.loadFactorPct));
  const base = defaultQueueInput({
    paxCapacity: vessel.vessel.paxCapacity,
    loadFactorPct: lf,
    schengenGate: p.schengenGate,
  });
  const carCount = Math.round((vessel.vessel.carCapacity * lf) / 100);
  const result = computeTurnaround({
    assumptions: DEFAULT_TURNAROUND_ASSUMPTIONS,
    carCount,
    plannedSlotMin: p.plannedSlotMin,
    queue: {
      ...base,
      passportDesks: Math.max(1, Math.floor(p.passportDesks)),
      visaDesks: Math.max(1, Math.floor(p.visaDesks)),
      passportServiceSec: p.passportServiceSec,
      visaSharePct: p.visaSharePct,
      targetWaitMin: p.targetWaitMin,
    },
  });
  return { vessel, params: p, paxDisembarking: base.paxDisembarking, carCount, result };
}

export function stationEvidence(
  s: StationResult,
  targetWaitMin: number,
  locale?: ActiveLocaleCode
): CalcEvidence {
  const q = s.mmc;
  const stationName = localizeQueueStation(s.idKey, locale);
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const secUnit = pickLocaleText({ tr: 'sn', en: 's', el: 'δ', fr: 's' }, locale);
  const paxPerMinUnit = pickLocaleText({ tr: 'kişi/dk', en: 'pax/min' }, locale);
  const boothUnit = pickLocaleText({ tr: 'gişe', en: 'booths' }, locale);
  return {
    titleTr: pickLocaleText(
      { tr: `${stationName} — kuyruk hesabı`, en: `${stationName} — queue calculation` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'a = λ/μ · ρ = a/c · C = Erlang C(c, a) · Ortalama bekleme Wq = C / (c·μ − λ) · P(bekleme > hedef) = C · e^(−(c·μ − λ)·hedef)',
        en: 'a = λ/μ · ρ = a/c · C = Erlang C(c, a) · Avg wait Wq = C / (c·μ − λ) · P(wait > target) = C · e^(−(c·μ − λ)·target)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Varış hızı λ', en: 'Arrival rate λ' }, locale),
        value: Number(q.lambdaPerMin.toFixed(3)),
        unit: paxPerMinUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Hizmet süresi', en: 'Service time' }, locale),
        value: s.serviceSec,
        unit: secUnit,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Hizmet hızı μ (gişe başına)', en: 'Service rate μ (per booth)' },
          locale
        ),
        value: Number(q.muPerMin.toFixed(3)),
        unit: paxPerMinUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Gişe sayısı c', en: 'Booths c' }, locale),
        value: q.servers,
      },
      {
        labelTr: pickLocaleText({ tr: 'Hedef bekleme', en: 'Target wait' }, locale),
        value: targetWaitMin,
        unit: minUnit,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Sunulan yük a', en: 'Offered load a' }, locale),
        expression: 'λ / μ',
        value: n2(q.offeredLoad, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kullanım oranı ρ', en: 'Utilization ρ' }, locale),
        expression: 'a / c',
        value: n2(q.rho, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Bekleme olasılığı C', en: 'Wait probability C' }, locale),
        expression: 'Erlang C(c, a)',
        value: q.stable
          ? fmtLocalePct(q.pWait * 100, 1, locale)
          : pickLocaleText({ tr: '%100 (kuyruk kararsız)', en: '100% (unstable queue)' }, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Ortalama bekleme Wq', en: 'Average wait Wq' }, locale),
        expression: 'C / (c·μ − λ)',
        value: q.stable
          ? `${n1(q.wqMin, locale)} ${minUnit}`
          : pickLocaleText({ tr: 'sınırsız (ρ ≥ 1)', en: 'unbounded (ρ ≥ 1)' }, locale),
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Hedefi aşma olasılığı', en: 'Probability of exceeding target' },
          locale
        ),
        expression: pickLocaleText(
          { tr: `P(bekleme > ${targetWaitMin} dk)`, en: `P(wait > ${targetWaitMin} min)` },
          locale
        ),
        value: fmtLocalePct(s.pExceedTarget * 100, 1, locale),
      },
      ...(q.stable
        ? []
        : [
            {
              labelTr: pickLocaleText(
                { tr: 'Pencere sonunda birikme', en: 'End-of-window backlog' },
                locale
              ),
              expression: pickLocaleText(
                { tr: '(λ − c·μ) × pencere', en: '(λ − c·μ) × window' },
                locale
              ),
              value: pickLocaleText(
                {
                  tr: `${n0(s.backlogPersons, 'tr')} kişi · boşalma ${n1(s.clearAfterWindowMin, 'tr')} dk`,
                  en: `${n0(s.backlogPersons, 'en')} pax · clears in ${n1(s.clearAfterWindowMin, 'en')} min`,
                },
                locale
              ),
            },
          ]),
    ],
    resultLabelTr: pickLocaleText(
      { tr: 'Önerilen gişe sayısı', en: 'Recommended booths' },
      locale
    ),
    resultValue: `${s.recommendedDesks} ${boothUnit}`,
    basisTr: pickLocaleText(
      {
        tr: 'M/M/c kuyruk modeli (Erlang C); varışlar indirme penceresine eşit dağıtılmıştır (varsayım). ρ ≥ 1 ise ortalama bekleme tanımsızdır, birikme tahmini gösterilir.',
        en: 'M/M/c queue model (Erlang C) assuming uniform arrivals across disembarkation window. For ρ ≥ 1, steady-state wait is unbounded and fluid backlog is reported.',
      },
      locale
    ),
  };
}

export function turnaroundEvidence(
  run: TurnaroundRun,
  locale?: ActiveLocaleCode
): CalcEvidence {
  const r = run.result;
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const paxUnit = pickLocaleText({ tr: 'kişi', en: 'pax' }, locale);
  const vehUnit = pickLocaleText({ tr: 'adet', en: 'vehicles' }, locale);
  const winner = localizeParallelWinner(r, locale);
  return {
    titleTr: pickLocaleText({ tr: 'Dönüş süresi hesabı', en: 'Turnaround calculation' }, locale),
    formulaTr: pickLocaleText(
      {
        tr: 'Dönüş = en büyük(kritik yol ; asgari güvenli süre) · Kritik yol = Yanaşma + en büyük(yolcu yolu ; araç yolu ; ikmal yolu) + Güvenlik + Kalkış hazırlığı',
        en: 'Turnaround = max(critical path, minimum safe time) · Critical path = Berthing + max(passenger, vehicle, supply path) + Security + Departure prep',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'İnen yolcu', en: 'Disembarking pax' }, locale),
        value: run.paxDisembarking,
        unit: paxUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'İnen araç', en: 'Disembarking vehicles' }, locale),
        value: run.carCount,
        unit: vehUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Asgari güvenli süre', en: 'Minimum safe time' }, locale),
        value: r.minSafeMin,
        unit: minUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Planlanan slot', en: 'Planned berth slot' }, locale),
        value: r.plannedSlotMin,
        unit: minUnit,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Yolcu yolu', en: 'Passenger path' }, locale),
        expression: pickLocaleText(
          { tr: 'indirme + bindirme + kuyruk', en: 'disembark + board + queue' },
          locale
        ),
        value: `${n1(r.passengerPathMin, locale)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Araç yolu', en: 'Vehicle path' }, locale),
        expression: pickLocaleText({ tr: 'araç × dk/araç', en: 'vehicles × min/vehicle' }, locale),
        value: `${n1(r.vehiclePathMin, locale)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'İkmal / atık yolu', en: 'Supply / waste path' }, locale),
        expression: pickLocaleText({ tr: 'sabit', en: 'fixed' }, locale),
        value: `${n1(r.supplyPathMin, locale)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Kritik yol', en: 'Critical path' }, locale),
        expression: pickLocaleText(
          { tr: `${winner} belirleyici`, en: `governed by ${winner}` },
          locale
        ),
        value: `${n1(r.criticalPathMin, locale)} ${minUnit}`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Dönüş süresi', en: 'Turnaround duration' }, locale),
    resultValue: `${n1(r.turnaroundMin, locale)} ${minUnit}`,
    basisTr: pickLocaleText(
      {
        tr: 'Aşama süreleri düzenlenebilir varsayımlardır; gerçek ölçümlerinizle değiştirin.',
        en: 'Stage durations are editable assumptions; replace with observed terminal timings.',
      },
      locale
    ),
  };
}

/* -------------------------------------------------------------------------- */
/*  PDA                                                                       */
/* -------------------------------------------------------------------------- */

export interface PdaParams {
  /** Reference tariff scale factor (%). 100 = baseline reference. */
  tariffScalePct: number;
  loadFactorPct: number;
  stayMin: number;
}

export function scaleCoefficients(
  c: readonly ChargeCoefficients[],
  pct: number
): ChargeCoefficients[] {
  const k = Math.max(0, pct) / 100;
  return c.map((x) => ({
    ...x,
    fixedEur: x.fixedEur * k,
    perGtEur: x.perGtEur * k,
    perUnitEur: x.perUnitEur * k,
  }));
}

export interface PdaRun {
  vessel: OpsVessel;
  paxOnBoard: number;
  coefficients: ChargeCoefficients[];
  proforma: Proforma;
}

export function defaultPdaParams(ctx: BaseContext): PdaParams {
  const t = runTurnaround(ctx, defaultTurnaroundParams(ctx));
  return {
    tariffScalePct: 100,
    loadFactorPct: ctx.params.expectedLoadFactorPct,
    stayMin: Math.round(t.result.turnaroundMin),
  };
}

export function runPda(ctx: BaseContext, p: PdaParams): PdaRun {
  const vessel = resolveOpsVessel(ctx.vessel);
  const paxOnBoard = Math.round((vessel.vessel.paxCapacity * Math.max(0, p.loadFactorPct)) / 100);
  const coefficients = scaleCoefficients(
    defaultChargeCoefficients({
      grossTonnage: vessel.vessel.grossTonnage,
      paxOnBoard,
      stayMin: p.stayMin,
    }),
    p.tariffScalePct
  );
  return {
    vessel,
    paxOnBoard,
    coefficients,
    proforma: computeProforma(vessel.vessel.grossTonnage, coefficients),
  };
}
