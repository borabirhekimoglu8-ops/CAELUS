import {
  FIVE_CLASS_SOCIETIES,
  evaluateClassAndMaintenanceCosts,
  type AnnualMaintenanceBreakdown,
  type MaintenanceScenarioId,
} from '../../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId, VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';

/**
 * Havuzlama ve bakım bütçesi (saf TypeScript, deterministik).
 *
 * İlk üç senaryo (İyimser, Baz, Ağır Bakım) doğrudan mevcut `evaluateClassAndMaintenanceCosts` sonucunu kullanır;
 * "Havuzlamayı Ertele" ve "Erken Havuzla" Baz senaryonun üzerine, aşağıdaki AÇIK CAELUS varsayımlarıyla
 * ek kalem ekler. Bu varsayımlar tersane teklifi değildir; gerçek teklifle değiştirilmelidir.
 */

export type DrydockScenarioId = MaintenanceScenarioId | 'defer' | 'early';

export const DRYDOCK_SCENARIO_ORDER: readonly DrydockScenarioId[] = [
  'optimistic',
  'baseline',
  'conservative_overhaul',
  'defer',
  'early',
];

export const DRYDOCK_SCENARIO_LABEL_TR: Record<DrydockScenarioId, string> = {
  get optimistic() {
    return pickLocaleText({ tr: 'İyimser', en: 'Optimistic', el: 'Αισιόδοξο', fr: 'Optimiste' });
  },
  get baseline() {
    return pickLocaleText({ tr: 'Baz', en: 'Baseline', el: 'Βασικό', fr: 'Référence' });
  },
  get conservative_overhaul() {
    return pickLocaleText({ tr: 'Ağır Bakım', en: 'Heavy Overhaul', el: 'Βαριά Συντήρηση', fr: 'Révision Majeure' });
  },
  get defer() {
    return pickLocaleText({ tr: 'Havuzlamayı Ertele', en: 'Defer Dry-Dock', el: 'Αναβολή Δεξαμενισμού', fr: 'Reporter le Carénage' });
  },
  get early() {
    return pickLocaleText({ tr: 'Erken Havuzla', en: 'Early Dry-Dock', el: 'Πρόωρος Δεξαμενισμός', fr: 'Carénage Anticipé' });
  },
};

/** Motorla aynı senaryo çarpanları (salesAndClassMaintenance.ts). */
export const ENGINE_SCENARIO_MULTIPLIER: Record<MaintenanceScenarioId, number> = {
  optimistic: 0.86,
  baseline: 1.0,
  conservative_overhaul: 1.32,
};

export const DRYDOCK_ASSUMPTIONS = {
  /** Baz senaryoda yıllık havuz süresi (gün). CAELUS varsayımı: hızlı katamaranda tipik 7–14 gün. */
  baseDockDays: 10,
  /** Erteleme risk primi: aylık, (karina + su jeti + ana makine ayrılan payı) üzerinden. CAELUS varsayımı. */
  deferRiskPctPerMonth: 2,
  /** Yıllık sörvey penceresi ±ay (SOLAS/IACS). */
  windowMonths: 3,
  /** Varsayılan yıllık maliyet artışı (%). CAELUS varsayımı. */
  escalationPct: 3,
  horizonYears: 5,
  defaultDeferMonths: 6,
  defaultEarlyMonths: 3,
} as const;

export interface DrydockInput {
  vessel: VerifiedImoVessel | null;
  societyId: ClassificationSocietyId;
  scenario: DrydockScenarioId;
  /** ctx.evalBundle.optimization.dailyNetOperatingMarginEur */
  dailyMarginEur: number;
  /** Kullanıcı havuz süresini elle belirlediyse (gün). */
  dockDaysOverride?: number | null;
  deferMonths?: number;
  earlyMonths?: number;
  escalationPct?: number;
  horizonYears?: number;
}

export interface CostLine {
  id: 'class_survey' | 'dry_dock' | 'engine_reserve' | 'waterjet' | 'solas_cert';
  labelTr: string;
  eur: number;
  formulaTr: string;
}

export interface Adjustment {
  id: 'defer_risk' | 'early_cost';
  labelTr: string;
  eur: number;
  formulaTr: string;
  basisTr: string;
}

export interface YearRow {
  year: number;
  maintenanceEur: number;
  adjustmentEur: number;
  revenueLossEur: number;
  totalEur: number;
  cumulativeEur: number;
  escalationFactor: number;
}

export interface DrydockResult {
  scenario: DrydockScenarioId;
  labelTr: string;
  /** Motorun döndürdüğü yıllık bakım dökümü (Ertele/Erken için Baz). */
  annual: AnnualMaintenanceBreakdown;
  lines: CostLine[];
  dockDays: number;
  dockDaysFormulaTr: string;
  dailyMarginEur: number;
  /** Yıllık havuz gelir kaybı = gün × günlük net marj. */
  revenueLossPerDockEur: number;
  adjustment: Adjustment | null;
  /** Yıl-1 toplam = yıllık bakım + ek kalem + gelir kaybı. */
  year1TotalEur: number;
  years: YearRow[];
  maintenance5yEur: number;
  revenueLoss5yEur: number;
  cumulative5yEur: number;
  /** Erteleme/erken havuz ±3 ay sörvey penceresinin dışında mı? */
  windowExceeded: boolean;
  riskNotesTr: string[];
}

const engineScenarioOf = (s: DrydockScenarioId): MaintenanceScenarioId =>
  s === 'defer' || s === 'early' ? 'baseline' : s;

/** Motordaki ölçekleri aynen yeniden üretir (kanıt metni için; gemi yoksa sıfır ölçek döner). */
export function drydockScales(vessel: VerifiedImoVessel | null) {
  if (!vessel || !vessel.hasVerifiedParticulars || vessel.loaMeters <= 0) {
    return {
      loa: 0,
      kw: 0,
      sizeScale: 0,
      powerScale: 0,
      isCatamaran: false,
      unassigned: true,
    };
  }
  const loa = vessel.loaMeters;
  const kw = vessel.mainEngineKw;
  return {
    loa,
    kw,
    sizeScale: Math.max(0.85, loa / 38.8),
    powerScale: Math.max(0.8, kw / 3960),
    isCatamaran: vessel.hullType === 'catamaran_hsc',
    unassigned: false,
  };
}

const fmt = (n: number) => Math.round(n).toLocaleString(getActiveIntlLocale());
const f2 = (n: number) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function evaluateDrydockScenario(input: DrydockInput): DrydockResult {
  const horizon = input.horizonYears ?? DRYDOCK_ASSUMPTIONS.horizonYears;
  const esc = (input.escalationPct ?? DRYDOCK_ASSUMPTIONS.escalationPct) / 100;
  const engSc = engineScenarioOf(input.scenario);
  const annual = evaluateClassAndMaintenanceCosts({
    vessel: input.vessel,
    societyId: input.societyId,
    scenario: engSc,
  });
  const mult = ENGINE_SCENARIO_MULTIPLIER[engSc];
  const sc = drydockScales(input.vessel);
  const fee = FIVE_CLASS_SOCIETIES[input.societyId].feeFactor;
  const opHours = 1850;
  const baseDryDock = sc.isCatamaran ? 44000 : 68000;
  const baseWaterjet = sc.isCatamaran ? 31500 : 22000;
  const hrRate = (24.5).toLocaleString(getActiveIntlLocale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const lines: CostLine[] = [
    {
      id: 'class_survey',
      labelTr: pickLocaleText({ tr: 'Klas sörvey ücreti', en: 'Class survey fee' }),
      eur: annual.annualClassSurveyEur,
      formulaTr: pickLocaleText({
        tr: `${fmt(18500)} € × boyut ölçeği ${f2(sc.sizeScale)} × klas katsayısı ${f2(fee)} × senaryo ${f2(mult)}`,
        en: `${fmt(18500)} € × size scale ${f2(sc.sizeScale)} × class factor ${f2(fee)} × scenario ${f2(mult)}`,
      }),
    },
    {
      id: 'dry_dock',
      labelTr: pickLocaleText({ tr: 'Havuz, karina ve boya', en: 'Dry-dock, hull & coatings' }),
      eur: annual.annualDryDockHullCoatingsEur,
      formulaTr: pickLocaleText({
        tr: `${fmt(baseDryDock)} € × boyut ölçeği ${f2(sc.sizeScale)} × senaryo ${f2(mult)}`,
        en: `${fmt(baseDryDock)} € × size scale ${f2(sc.sizeScale)} × scenario ${f2(mult)}`,
      }),
    },
    {
      id: 'engine_reserve',
      labelTr: pickLocaleText({ tr: 'Ana makine revizyon karşılığı', en: 'Main engine overhaul reserve' }),
      eur: annual.annualMainEngineOverhaulReserveEur,
      formulaTr: pickLocaleText({
        tr: `${fmt(opHours)} saat × ${hrRate} €/saat × güç ölçeği ${f2(sc.powerScale)} × senaryo ${f2(mult)}`,
        en: `${fmt(opHours)} hrs × ${hrRate} €/hr × power scale ${f2(sc.powerScale)} × scenario ${f2(mult)}`,
      }),
    },
    {
      id: 'waterjet',
      labelTr: pickLocaleText({ tr: 'Su jeti tahrik bakımı', en: 'Waterjet propulsion maintenance' }),
      eur: annual.annualWaterjetPropulsionEur,
      formulaTr: pickLocaleText({
        tr: `${fmt(baseWaterjet)} € × güç ölçeği ${f2(sc.powerScale)} × senaryo ${f2(mult)}`,
        en: `${fmt(baseWaterjet)} € × power scale ${f2(sc.powerScale)} × scenario ${f2(mult)}`,
      }),
    },
    {
      id: 'solas_cert',
      labelTr: pickLocaleText({ tr: 'SOLAS güvenlik belgeleri', en: 'SOLAS safety certification' }),
      eur: annual.annualSolasSafetyCertEur,
      formulaTr: pickLocaleText({
        tr: `${fmt(14200)} € × boyut ölçeği ${f2(sc.sizeScale)} × senaryo ${f2(mult)}`,
        en: `${fmt(14200)} € × size scale ${f2(sc.sizeScale)} × scenario ${f2(mult)}`,
      }),
    },
  ];

  const dockDaysAuto = sc.unassigned
    ? 0
    : Math.max(1, Math.round(DRYDOCK_ASSUMPTIONS.baseDockDays * mult));
  const override = input.dockDaysOverride;
  const dockDays =
    override !== undefined && override !== null && Number.isFinite(override) && override > 0
      ? Math.round(override)
      : dockDaysAuto;
  const dockDaysFormulaTr =
    override !== undefined && override !== null && Number.isFinite(override) && override > 0
      ? pickLocaleText({ tr: `Kullanıcı girdisi: ${dockDays} gün`, en: `User input: ${dockDays} days` })
      : sc.unassigned
        ? pickLocaleText({ tr: 'Gemi seçilmedi: 0 gün', en: 'No vessel selected: 0 days' })
        : pickLocaleText({
            tr: `${DRYDOCK_ASSUMPTIONS.baseDockDays} gün × senaryo ${f2(mult)} = ${dockDaysAuto} gün`,
            en: `${DRYDOCK_ASSUMPTIONS.baseDockDays} days × scenario ${f2(mult)} = ${dockDaysAuto} days`,
          });

  const revenueLossPerDockEur = Math.round(dockDays * input.dailyMarginEur);

  let adjustment: Adjustment | null = null;
  let windowExceeded = false;
  const riskNotesTr: string[] = [];
  const win = DRYDOCK_ASSUMPTIONS.windowMonths;

  if (input.scenario === 'defer') {
    const months = Math.max(0, Math.round(input.deferMonths ?? DRYDOCK_ASSUMPTIONS.defaultDeferMonths));
    const exposed =
      annual.annualDryDockHullCoatingsEur +
      annual.annualWaterjetPropulsionEur +
      annual.annualMainEngineOverhaulReserveEur;
    const eur = Math.round((months * DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth * exposed) / 100);
    adjustment = {
      id: 'defer_risk',
      labelTr: pickLocaleText({
        tr: `Erteleme risk payı (${months} ay)`,
        en: `Deferral risk allowance (${months} mo)`,
      }),
      eur,
      formulaTr: pickLocaleText({
        tr: `${months} ay × %${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth} × (karina ${fmt(
          annual.annualDryDockHullCoatingsEur
        )} + su jeti ${fmt(annual.annualWaterjetPropulsionEur)} + makine ${fmt(
          annual.annualMainEngineOverhaulReserveEur
        )}) €`,
        en: `${months} mo × ${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth}% × (hull ${fmt(
          annual.annualDryDockHullCoatingsEur
        )} + waterjet ${fmt(annual.annualWaterjetPropulsionEur)} + engine ${fmt(
          annual.annualMainEngineOverhaulReserveEur
        )}) €`,
      }),
      basisTr: pickLocaleText({
        tr: `CAELUS varsayımı: aylık %${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth} plansız arıza/acil onarım payı; gerçek duruma göre değiştirin.`,
        en: `CAELUS assumption: ${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth}%/month unscheduled failure/repair allowance; adjust to actual condition.`,
      }),
    };
    windowExceeded = months > win;
    riskNotesTr.push(
      pickLocaleText({
        tr: 'Karina kirlenmesi ve su jeti aşınması ertelemeyle artar; plansız arıza hem onarım hem seferden kalma maliyeti doğurur.',
        en: 'Hull fouling and waterjet wear increase with deferral; unplanned failures incur both repair and off-hire losses.',
      })
    );
    riskNotesTr.push(
      windowExceeded
        ? pickLocaleText({
            tr: `${months} ay erteleme, yıllık sörveyin ±${win} ay penceresini aşıyor: klas kuruluşundan yazılı süre uzatımı ya da şartlı izin gerekir; aksi halde klas ve HSC belgesi askıya alınabilir.`,
            en: `Deferral of ${months} months exceeds the ±${win}-month annual survey window: written class extension or condition of class is required, otherwise class and HSC certificates may be suspended.`,
          })
        : pickLocaleText({
            tr: `${months} ay erteleme ±${win} ay sörvey penceresinin içinde kalıyor; yine de klas kuruluşuna önceden bildirin.`,
            en: `Deferral of ${months} months remains within the ±${win}-month survey window; notify the classification society in advance.`,
          })
    );
  } else if (input.scenario === 'early') {
    const months = Math.max(0, Math.round(input.earlyMonths ?? DRYDOCK_ASSUMPTIONS.defaultEarlyMonths));
    const eur = Math.round((annual.annualDryDockHullCoatingsEur * months) / 12);
    adjustment = {
      id: 'early_cost',
      labelTr: pickLocaleText({
        tr: `Erken havuz bedeli (${months} ay)`,
        en: `Early dry-dock cost (${months} mo)`,
      }),
      eur,
      formulaTr: pickLocaleText({
        tr: `Havuz, karina ve boya ${fmt(annual.annualDryDockHullCoatingsEur)} € × ${months} / 12 ay`,
        en: `Dry-dock, hull & coatings ${fmt(annual.annualDryDockHullCoatingsEur)} € × ${months} / 12 mo`,
      }),
      basisTr: pickLocaleText({
        tr: 'CAELUS varsayımı: erken havuzlamayla kullanılmayan bakım aralığı bedeli doğrusal ödenir.',
        en: 'CAELUS assumption: unused maintenance interval from early dry-docking is amortized linearly.',
      }),
    };
    windowExceeded = months > win;
    riskNotesTr.push(
      windowExceeded
        ? pickLocaleText({
            tr: `${months} ay erken havuzlama ±${win} ay sörvey penceresinin dışında: sörvey yıldönümü kaydırılabilir veya ek ziyaret istenebilir.`,
            en: `Early dry-docking by ${months} months falls outside the ±${win}-month survey window: survey anniversary may shift or an additional attendance may be required.`,
          })
        : pickLocaleText({
            tr: `${months} ay erken havuzlama ±${win} ay penceresinin içinde: yıllık sörvey tarihi korunur, düşük sezonda havuzlamak gelir kaybını azaltabilir.`,
            en: `Early dry-docking by ${months} months stays within the ±${win}-month window: annual survey anniversary is preserved and off-season docking can reduce lost revenue.`,
          })
    );
  } else {
    riskNotesTr.push(
      pickLocaleText({
        tr: 'Havuz zamanı sörvey penceresi içinde planlandığı varsayılır (±3 ay).',
        en: 'Dry-dock timing is assumed to fall within the ±3-month survey window.',
      })
    );
  }

  const adjEur = adjustment?.eur ?? 0;
  const years: YearRow[] = [];
  let cum = 0;
  for (let y = 1; y <= horizon; y += 1) {
    const factor = (1 + esc) ** (y - 1);
    const maintenanceEur = Math.round(annual.totalAnnualMaintenanceEur * factor);
    const adjustmentEur = y === 1 ? adjEur : 0;
    const total = maintenanceEur + adjustmentEur + revenueLossPerDockEur;
    cum += total;
    years.push({
      year: y,
      maintenanceEur,
      adjustmentEur,
      revenueLossEur: revenueLossPerDockEur,
      totalEur: total,
      cumulativeEur: cum,
      escalationFactor: factor,
    });
  }

  return {
    scenario: input.scenario,
    labelTr: DRYDOCK_SCENARIO_LABEL_TR[input.scenario],
    annual,
    lines,
    dockDays,
    dockDaysFormulaTr,
    dailyMarginEur: input.dailyMarginEur,
    revenueLossPerDockEur,
    adjustment,
    year1TotalEur: annual.totalAnnualMaintenanceEur + adjEur + revenueLossPerDockEur,
    years,
    maintenance5yEur: years.reduce((s, r) => s + r.maintenanceEur + r.adjustmentEur, 0),
    revenueLoss5yEur: years.reduce((s, r) => s + r.revenueLossEur, 0),
    cumulative5yEur: cum,
    windowExceeded,
    riskNotesTr,
  };
}

export function evaluateAllDrydockScenarios(
  base: Omit<DrydockInput, 'scenario' | 'dockDaysOverride'>
): DrydockResult[] {
  return DRYDOCK_SCENARIO_ORDER.map((scenario) => evaluateDrydockScenario({ ...base, scenario }));
}
