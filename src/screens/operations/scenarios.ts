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

/**
 * Ekran ve kurul paketinin ORTAK senaryo hesapları (React yok): aynı fonksiyon → aynı sayı.
 */

export const n1 = (x: number): string =>
  Number.isFinite(x)
    ? x.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : 'sınırsız';
export const n2 = (x: number): string =>
  Number.isFinite(x)
    ? x.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : 'sınırsız';
export const n0 = (x: number): string =>
  Number.isFinite(x) ? Math.round(x).toLocaleString('tr-TR') : 'sınırsız';

/* -------------------------------------------------------------------------- */
/*  Dönüş + kuyruk                                                            */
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
  return {
    loadFactorPct: ctx.params.expectedLoadFactorPct,
    schengenGate: ctx.destinationPort?.schengenGate ?? false,
    passportDesks: DEFAULT_QUEUE_ASSUMPTIONS.passportDesks,
    visaDesks: DEFAULT_QUEUE_ASSUMPTIONS.visaDesks,
    passportServiceSec: DEFAULT_QUEUE_ASSUMPTIONS.passportServiceSec,
    visaSharePct: DEFAULT_QUEUE_ASSUMPTIONS.visaSharePct,
    targetWaitMin: DEFAULT_QUEUE_ASSUMPTIONS.targetWaitMin,
    plannedSlotMin: ctx.evalBundle?.optimization?.turnaroundMinutes ?? 35,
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

export function stationEvidence(s: StationResult, targetWaitMin: number): CalcEvidence {
  const q = s.mmc;
  return {
    titleTr: `${s.labelTr} — kuyruk hesabı`,
    formulaTr:
      'a = λ/μ · ρ = a/c · C = Erlang C(c, a) · Ortalama bekleme Wq = C / (c·μ − λ) · P(bekleme > hedef) = C · e^(−(c·μ − λ)·hedef)',
    inputs: [
      { labelTr: 'Varış hızı λ', value: Number(q.lambdaPerMin.toFixed(3)), unit: 'kişi/dk' },
      { labelTr: 'Hizmet süresi', value: s.serviceSec, unit: 'sn' },
      { labelTr: 'Hizmet hızı μ (gişe başına)', value: Number(q.muPerMin.toFixed(3)), unit: 'kişi/dk' },
      { labelTr: 'Gişe sayısı c', value: q.servers },
      { labelTr: 'Hedef bekleme', value: targetWaitMin, unit: 'dk' },
    ],
    steps: [
      { labelTr: 'Sunulan yük a', expression: 'λ / μ', value: n2(q.offeredLoad) },
      { labelTr: 'Kullanım oranı ρ', expression: 'a / c', value: n2(q.rho) },
      {
        labelTr: 'Bekleme olasılığı C',
        expression: 'Erlang C(c, a)',
        value: q.stable ? `%${n1(q.pWait * 100)}` : '%100 (kuyruk kararsız)',
      },
      {
        labelTr: 'Ortalama bekleme Wq',
        expression: 'C / (c·μ − λ)',
        value: q.stable ? `${n1(q.wqMin)} dk` : 'sınırsız (ρ ≥ 1)',
      },
      {
        labelTr: 'Hedefi aşma olasılığı',
        expression: `P(bekleme > ${targetWaitMin} dk)`,
        value: `%${n1(s.pExceedTarget * 100)}`,
      },
      ...(q.stable
        ? []
        : [
            {
              labelTr: 'Pencere sonunda birikme',
              expression: '(λ − c·μ) × pencere',
              value: `${n0(s.backlogPersons)} kişi · boşalma ${n1(s.clearAfterWindowMin)} dk`,
            },
          ]),
    ],
    resultLabelTr: 'Önerilen gişe sayısı',
    resultValue: `${s.recommendedDesks} gişe`,
    basisTr:
      'M/M/c kuyruk modeli (Erlang C); varışlar indirme penceresine eşit dağıtılmıştır (varsayım). ρ ≥ 1 ise ortalama bekleme tanımsızdır, birikme tahmini gösterilir.',
  };
}

export function turnaroundEvidence(run: TurnaroundRun): CalcEvidence {
  const r = run.result;
  return {
    titleTr: 'Dönüş süresi hesabı',
    formulaTr:
      'Dönüş = en büyük(kritik yol ; asgari güvenli süre) · Kritik yol = Yanaşma + en büyük(yolcu yolu ; araç yolu ; ikmal yolu) + Güvenlik + Kalkış hazırlığı',
    inputs: [
      { labelTr: 'İnen yolcu', value: run.paxDisembarking, unit: 'kişi' },
      { labelTr: 'İnen araç', value: run.carCount, unit: 'adet' },
      { labelTr: 'Asgari güvenli süre', value: r.minSafeMin, unit: 'dk' },
      { labelTr: 'Planlanan slot', value: r.plannedSlotMin, unit: 'dk' },
    ],
    steps: [
      { labelTr: 'Yolcu yolu', expression: 'indirme + bindirme + kuyruk', value: `${n1(r.passengerPathMin)} dk` },
      { labelTr: 'Araç yolu', expression: 'araç × dk/araç', value: `${n1(r.vehiclePathMin)} dk` },
      { labelTr: 'İkmal / atık yolu', expression: 'sabit', value: `${n1(r.supplyPathMin)} dk` },
      { labelTr: 'Kritik yol', expression: `${r.parallelWinnerTr} belirleyici`, value: `${n1(r.criticalPathMin)} dk` },
    ],
    resultLabelTr: 'Dönüş süresi',
    resultValue: `${n1(r.turnaroundMin)} dk`,
    basisTr: 'Aşama süreleri düzenlenebilir varsayımlardır; gerçek ölçümlerinizle değiştirin.',
  };
}

/* -------------------------------------------------------------------------- */
/*  PDA                                                                       */
/* -------------------------------------------------------------------------- */

export interface PdaParams {
  /** Referans tarifeyi ölçekleme (%). 100 = referans. */
  tariffScalePct: number;
  loadFactorPct: number;
  stayMin: number;
}

export function scaleCoefficients(c: readonly ChargeCoefficients[], pct: number): ChargeCoefficients[] {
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
