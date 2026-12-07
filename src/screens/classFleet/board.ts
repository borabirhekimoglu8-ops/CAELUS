import type { BaseContext, BoardSection, BriefingItem, CalcEvidence, Provenance } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { resolveOpsVessel } from '../../engines/operations/vessel';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import {
  BUCKET_LABEL_TR,
  CERT_BUCKETS,
  SAMPLE_LABEL_TR,
  bucketCounts,
  evaluateAllCertificates,
  excelSerial,
  formatDateTr,
  isoToDay,
  todayIstanbulIso,
  type CertEvaluation,
} from '../../engines/classFleet/certificates';
import {
  DRYDOCK_SCENARIO_ORDER,
  evaluateDrydockScenario,
  type DrydockResult,
} from '../../engines/classFleet/drydock';
import {
  FIT_VERDICT_LABEL_TR,
  buildFitMatrix,
  defaultRequiredUkc,
  fitCounts,
  type FitRow,
} from '../../engines/classFleet/fit';

const nf = (n: number, d = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Seçili gemi varsa onu, yoksa sıfır-sahtelik atanmamış zarfı döndürür. */
export function boardVessel(ctx: BaseContext) {
  return resolveOpsVessel(ctx.vessel).vessel;
}

/** Excel'de kalan günden kova etiketine: motorla aynı sınırlar (0 dahil, 30/60/90 kapsayıcı). */
export const BUCKET_FORMULA = (cell: string) =>
  `IF(${cell}<0,"Süresi doldu",IF(${cell}<=30,"≤30 gün",IF(${cell}<=60,"≤60 gün",IF(${cell}<=90,"≤90 gün",">90 gün"))))`;

export function certBoardSection(ctx: BaseContext): BoardSection {
  const now = ctx.now();
  const evals = evaluateAllCertificates(now);
  const counts = bucketCounts(evals);
  const dated = evals.filter((e): e is CertEvaluation & { expiryIso: string; daysRemaining: number } =>
    e.expiryIso !== null && e.daysRemaining !== null
  );
  const todaySerial = excelSerial(todayIstanbulIso(now));
  return {
    id: 'class-fleet-certs',
    titleTr: 'Sertifika durumu (90/60/30)',
    summaryTr: `${counts.expired} sertifika süresi dolmuş, ${counts.d30} tanesi 30 gün içinde bitiyor (${SAMPLE_LABEL_TR.split(' — ')[0].toLowerCase()}).`,
    kpis: CERT_BUCKETS.map((b) => ({ labelTr: b.labelTr, valueText: String(counts[b.id]) })),
    table: {
      headersTr: ['Sertifika', 'Bitiş tarihi', 'Bugün', 'Kalan gün', 'Durum'],
      rows: dated.map((e, i) => {
        const r = i + 2;
        return [
          e.def.titleTr,
          excelSerial(e.expiryIso),
          todaySerial,
          { formula: `B${r}-C${r}`, result: excelSerial(e.expiryIso) - todaySerial },
          { formula: BUCKET_FORMULA(`D${r}`), result: BUCKET_LABEL_TR[e.bucket] },
        ];
      }),
      numericColumns: [1, 2, 3],
      columnFormats: { 1: 'dd.mm.yyyy', 2: 'dd.mm.yyyy', 3: '0' },
    },
    provenance: modelProvenance(SAMPLE_LABEL_TR, now, 40),
  };
}

export interface DrydockBoardData {
  results: DrydockResult[];
  marginKnown: boolean;
}

export function drydockBoardData(ctx: BaseContext): DrydockBoardData {
  const resolved = boardVessel(ctx);
  const hasRealVessel = Boolean(
    ctx.vessel && ctx.vessel.hasVerifiedParticulars && ctx.vessel.loaMeters > 0
  );
  const margin = ctx.evalBundle?.optimization.dailyNetOperatingMarginEur;
  const results = DRYDOCK_SCENARIO_ORDER.map((scenario) =>
    evaluateDrydockScenario({
      vessel: hasRealVessel ? ctx.vessel : null,
      societyId: resolved.classificationSociety,
      scenario,
      dailyMarginEur: hasRealVessel ? (margin ?? 0) : 0,
    })
  );
  return { results, marginKnown: hasRealVessel && margin !== undefined };
}

export function drydockBoardSection(ctx: BaseContext): BoardSection {
  const { results, marginKnown } = drydockBoardData(ctx);
  const base = results.find((r) => r.scenario === 'baseline') ?? results[0];
  const hasRealVessel = Boolean(
    ctx.vessel && ctx.vessel.hasVerifiedParticulars && ctx.vessel.loaMeters > 0
  );
  const vessel = boardVessel(ctx);
  return {
    id: 'class-fleet-drydock',
    titleTr: 'Havuzlama ve bakım bütçesi',
    summaryTr: hasRealVessel
      ? `Baz senaryoda ilk yıl toplamı ${nf(base.year1TotalEur)} € (${vessel.name}${
          marginKnown ? '' : '; rota seçilmediği için gelir kaybı hariç'
        }).`
      : 'Gemi seçilmedi — havuzlama ve bakım bütçesi 0 € (gemi seçildiğinde hesaplanır).',
    kpis: [
      { labelTr: 'Baz yıllık bakım', valueText: `${nf(base.annual.totalAnnualMaintenanceEur)} €` },
      { labelTr: 'Baz havuz süresi', valueText: `${base.dockDays} gün` },
      { labelTr: 'Baz 5 yıllık toplam', valueText: `${nf(base.cumulative5yEur)} €` },
    ],
    table: {
      headersTr: ['Senaryo', 'Yıllık bakım + ek kalem (€)', 'Havuz gelir kaybı (€)', 'İlk yıl toplamı (€)'],
      rows: results.map((r, i) => {
        const rowNo = i + 2;
        const b = r.annual.totalAnnualMaintenanceEur + (r.adjustment?.eur ?? 0);
        const c = r.revenueLossPerDockEur;
        return [
          r.labelTr,
          b,
          c,
          { formula: `B${rowNo}+C${rowNo}`, result: b + c },
        ];
      }),
      numericColumns: [1, 2, 3],
      columnFormats: { 1: '#,##0', 2: '#,##0', 3: '#,##0' },
    },
    provenance: modelProvenance('CAELUS havuz ve bakım hesabı', ctx.now(), 70),
  };
}

export function fitBoardRows(ctx: BaseContext): { rows: FitRow[]; ship: { loaMeters: number; draftMeters: number; requiredUkcMeters: number } } {
  const vessel = boardVessel(ctx);
  const ship = {
    loaMeters: vessel.loaMeters,
    draftMeters: vessel.draftMeters,
    requiredUkcMeters: defaultRequiredUkc(vessel.hullType),
  };
  return {
    ship,
    rows: buildFitMatrix(ship, VERIFIED_MARITIME_PORTS, [ctx.originPort?.unlocode, ctx.destinationPort?.unlocode]),
  };
}

export function fitBoardSection(ctx: BaseContext): BoardSection {
  const { rows, ship } = fitBoardRows(ctx);
  const counts = fitCounts(rows);
  const vessel = boardVessel(ctx);
  const shipMissing = ship.loaMeters <= 0 || ship.draftMeters <= 0;
  return {
    id: 'class-fleet-fit',
    titleTr: 'Gemi–liman uyumu',
    summaryTr: shipMissing
      ? 'Gemi seçilmedi — Gemi Özellikleri Eksik / Değerlendirilemez.'
      : `${vessel.name}: ${counts.ok} liman uyumlu, ${counts.marginal} sınırda, ${counts.incompatible} uyumsuz.`,
    kpis: [
      { labelTr: FIT_VERDICT_LABEL_TR.ok, valueText: String(counts.ok) },
      { labelTr: FIT_VERDICT_LABEL_TR.marginal, valueText: String(counts.marginal) },
      { labelTr: FIT_VERDICT_LABEL_TR.incompatible, valueText: String(counts.incompatible) },
    ],
    table: {
      headersTr: ['Liman', 'Liman azami boyu (m)', 'Gemi boyu (m)', 'LOA marjı (m)', 'Derinlik marjı (m)', 'Sonuç'],
      rows: shipMissing
        ? []
        : rows.map((r, i) => {
            const n = i + 2;
            return [
              r.port.name,
              r.port.maxLoaMeters,
              ship.loaMeters,
              { formula: `ROUND(B${n}-C${n},2)`, result: r.loaMarginMeters },
              r.depthMarginMeters,
              FIT_VERDICT_LABEL_TR[r.verdict],
            ];
          }),
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '0.0', 3: '0.00', 4: '0.00' },
    },
    provenance: {
      kind: 'cache',
      sourceTr: 'Liman sicili + gemi kaydı; marjlar CAELUS hesabı',
      asOfIso: '2026-11-01T00:00:00Z',
      reliability: 70,
    },
  };
}

export function classFleetBoardSections(ctx: BaseContext): BoardSection[] {
  return [certBoardSection(ctx), drydockBoardSection(ctx), fitBoardSection(ctx)];
}

/* ------------------------------- Sabah brifingi ------------------------------- */

export function classFleetBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const items: BriefingItem[] = [];

  const evals = evaluateAllCertificates(now);
  const urgent = evals.filter((e) => e.bucket === 'expired' || e.bucket === 'd30');
  if (urgent.length > 0) {
    const expired = urgent.filter((e) => e.bucket === 'expired');
    const prov: Provenance = modelProvenance(SAMPLE_LABEL_TR, now, 40);
    const names = urgent
      .slice(0, 3)
      .map((e) => `${e.def.titleTr} (${e.daysRemaining! < 0 ? `${-e.daysRemaining!} gün önce doldu` : `${e.daysRemaining} gün`})`)
      .join('; ');
    const evidence: CalcEvidence = {
      titleTr: 'Sertifika kova sayımı',
      formulaTr: 'Kalan gün = Bitiş tarihi − Bugün; < 0 Süresi doldu, 0–30 gün ≤30 gün kovası',
      inputs: [
        { labelTr: 'Bugün (İstanbul)', value: formatDateTr(todayIstanbulIso(now)) },
        { labelTr: 'Süresi dolmuş', value: expired.length },
        { labelTr: '30 gün içinde biten', value: urgent.length - expired.length },
      ],
      resultLabelTr: 'Dikkat gerektiren sertifika',
      resultValue: String(urgent.length),
      basisTr: `${SAMPLE_LABEL_TR}. Gerçek tarihlerle değiştirin.`,
    };
    items.push({
      id: 'class-fleet-certs-urgent',
      severity: expired.length > 0 ? 'critical' : 'attention',
      titleTr:
        expired.length > 0
          ? `${expired.length} sertifikanın süresi dolmuş, ${urgent.length - expired.length} tanesi 30 gün içinde bitiyor`
          : `${urgent.length} sertifika 30 gün içinde bitiyor`,
      detailTr: `${names}. Yerel sertifika kasasındaki (USER_VAULT) bitiş tarihlerinden türetildi.`,
      target: { moduleId: 'class_fleet', screenId: 'certs' },
      roles: ['compliance_class', 'executive'],
      provenance: prov,
      evidence,
    });
  }

  if (
    ctx.vessel &&
    ctx.vessel.hasVerifiedParticulars &&
    ctx.vessel.loaMeters > 0 &&
    ctx.originPort &&
    ctx.destinationPort
  ) {
    const { rows, ship } = fitBoardRows(ctx);
    const vessel = boardVessel(ctx);
    const bad = rows.filter(
      (r) =>
        (r.port.unlocode === ctx.originPort!.unlocode || r.port.unlocode === ctx.destinationPort!.unlocode) &&
        r.verdict === 'incompatible'
    );
    if (bad.length > 0) {
      items.push({
        id: 'class-fleet-fit-route',
        severity: 'critical',
        titleTr: `Rotada uyumsuz liman: ${bad.map((r) => r.port.name).join(', ')}`,
        detailTr: `${vessel.name} için ${bad.map((r) => r.reasonTr).join(' ')}`,
        target: { moduleId: 'class_fleet', screenId: 'fit' },
        roles: ['operations_captain', 'executive'],
        provenance: {
          kind: 'cache',
          sourceTr: 'Liman sicili + gemi kaydı; marjlar CAELUS hesabı',
          asOfIso: '2026-11-01T00:00:00Z',
          reliability: 70,
        },
        evidence: {
          titleTr: 'Gemi–liman uyumu',
          formulaTr: 'LOA marjı = Liman azami boyu − Gemi boyu; Derinlik marjı = Liman derinliği − Çekim − Emniyet payı',
          inputs: [
            { labelTr: 'Gemi boyu', value: nf(ship.loaMeters, 1), unit: 'm' },
            { labelTr: 'Gemi çekimi', value: nf(ship.draftMeters, 2), unit: 'm' },
            { labelTr: 'Emniyet payı', value: nf(ship.requiredUkcMeters, 2), unit: 'm' },
          ],
          steps: bad.map((r) => ({
            labelTr: r.port.name,
            expression: `LOA ${nf(r.loaMarginMeters, 2)} m · derinlik ${nf(r.depthMarginMeters, 2)} m`,
            value: FIT_VERDICT_LABEL_TR[r.verdict],
          })),
          resultLabelTr: 'Uyumsuz liman sayısı',
          resultValue: String(bad.length),
        },
      });
    }
  }
  return items.slice(0, 3);
}

/** isoToDay yeniden dışa aktarımı (testler için tarih doğrulaması). */
export const isIsoDateValid = (s: string): boolean => Number.isFinite(isoToDay(s));
