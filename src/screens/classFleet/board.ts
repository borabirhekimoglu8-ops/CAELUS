import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, BriefingItem, CalcEvidence, Provenance } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { resolveOpsVessel } from '../../engines/operations/vessel';
import { VERIFIED_MARITIME_PORTS } from '../../data/portsRegistry';
import {
  CERT_BUCKETS,
  bucketCounts,
  evaluateAllCertificates,
  excelSerial,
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
  buildFitMatrix,
  defaultRequiredUkc,
  fitCounts,
  type FitRow,
} from '../../engines/classFleet/fit';
import {
  fmtIsoDateLocale,
  localizeCertBucket,
  localizeCertDef,
  localizeCertSampleLabel,
  localizeDrydockScenario,
  localizeFitReason,
  localizeFitVerdict,
} from '../screenLocale';
import { unknownWord } from '../../domain/ports/portLimits';

const nf = (n: number, d = 0) =>
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

/** Returns selected vessel or zero-fake unassigned vessel envelope. */
export function boardVessel(ctx: BaseContext) {
  return resolveOpsVessel(ctx.vessel).vessel;
}

/** Excel formula mapping days remaining to bucket label (matches engine boundaries). */
export const BUCKET_FORMULA = (cell: string) => {
  const lExp = localizeCertBucket('expired');
  const l30 = localizeCertBucket('d30');
  const l60 = localizeCertBucket('d60');
  const l90 = localizeCertBucket('d90');
  const lLater = localizeCertBucket('later');
  return `IF(${cell}<0,"${lExp}",IF(${cell}<=30,"${l30}",IF(${cell}<=60,"${l60}",IF(${cell}<=90,"${l90}","${lLater}"))))`;
};

export function certBoardSection(ctx: BaseContext): BoardSection {
  const now = ctx.now();
  const evals = evaluateAllCertificates(now);
  const counts = bucketCounts(evals);
  const dated = evals.filter(
    (e): e is CertEvaluation & { expiryIso: string; daysRemaining: number } =>
      e.expiryIso !== null && e.daysRemaining !== null
  );
  const todaySerial = excelSerial(todayIstanbulIso(now));
  const sampleLabel = localizeCertSampleLabel();
  return {
    id: 'class-fleet-certs',
    titleTr: pickLocaleText({
      tr: 'Sertifika durumu (90/60/30)',
      en: 'Certificate status (90/60/30)',
      el: 'Κατάσταση πιστοποιητικών (90/60/30)',
      fr: 'Statut des certificats (90/60/30)',
    }),
    summaryTr: pickLocaleText({
      tr: `${counts.expired} sertifika süresi dolmuş, ${counts.d30} tanesi 30 gün içinde bitiyor (${sampleLabel.split(' — ')[0].toLowerCase()}).`,
      en: `${counts.expired} certificate(s) expired, ${counts.d30} expiring within 30 days (${sampleLabel.split(' — ')[0].toLowerCase()}).`,
    }),
    kpis: CERT_BUCKETS.map((b) => ({
      labelTr: localizeCertBucket(b.id),
      valueText: String(counts[b.id]),
    })),
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Sertifika', en: 'Certificate', el: 'Πιστοποιητικό', fr: 'Certificat' }),
        pickLocaleText({ tr: 'Bitiş tarihi', en: 'Expiry date', el: 'Ημ. λήξης', fr: 'Date d’expiration' }),
        pickLocaleText({ tr: 'Bugün', en: 'Today', el: 'Σήμερα', fr: 'Aujourd’hui' }),
        pickLocaleText({ tr: 'Kalan gün', en: 'Days left', el: 'Υπόλοιπο (ημ.)', fr: 'Jours restants' }),
        pickLocaleText({ tr: 'Durum', en: 'Status', el: 'Κατάσταση', fr: 'Statut' }),
      ],
      rows: dated.map((e, i) => {
        const r = i + 2;
        return [
          localizeCertDef(e.def).title,
          excelSerial(e.expiryIso),
          todaySerial,
          { formula: `B${r}-C${r}`, result: excelSerial(e.expiryIso) - todaySerial },
          { formula: BUCKET_FORMULA(`D${r}`), result: localizeCertBucket(e.bucket) },
        ];
      }),
      numericColumns: [1, 2, 3],
      columnFormats: { 1: 'dd.mm.yyyy', 2: 'dd.mm.yyyy', 3: '0' },
    },
    provenance: modelProvenance(sampleLabel, now, 40),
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
      societyId: resolved.classificationSociety ?? ctx.maintenance?.society?.id ?? 'TURK_LOYDU',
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
  const dayUnit = pickLocaleText({ tr: 'gün', en: 'days', el: 'ημ.', fr: 'j' });
  return {
    id: 'class-fleet-drydock',
    titleTr: pickLocaleText({
      tr: 'Havuzlama ve bakım bütçesi',
      en: 'Drydock & maintenance budget',
      el: 'Προϋπολογισμός δεξαμενισμού & συντήρησης',
      fr: 'Budget carénage & maintenance',
    }),
    summaryTr: hasRealVessel
      ? pickLocaleText({
          tr: `Baz senaryoda ilk yıl toplamı ${nf(base.year1TotalEur)} € (${vessel.name}${
            marginKnown ? '' : '; rota seçilmediği için gelir kaybı hariç'
          }).`,
          en: `Baseline Year 1 total ${nf(base.year1TotalEur)} € (${vessel.name}${
            marginKnown ? '' : '; revenue loss excluded until a route is selected'
          }).`,
        })
      : pickLocaleText({
          tr: 'Gemi seçilmedi — havuzlama ve bakım bütçesi 0 € (gemi seçildiğinde hesaplanır).',
          en: 'No vessel selected — drydock & maintenance budget is 0 € (computed once a vessel is selected).',
        }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Baz yıllık bakım', en: 'Baseline annual maint.' }),
        valueText: `${nf(base.annual.totalAnnualMaintenanceEur)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Baz havuz süresi', en: 'Baseline dock duration' }),
        valueText: `${base.dockDays} ${dayUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Baz 5 yıllık toplam', en: 'Baseline 5-year total' }),
        valueText: `${nf(base.cumulative5yEur)} €`,
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Senaryo', en: 'Scenario', el: 'Σενάριο', fr: 'Scénario' }),
        pickLocaleText({ tr: 'Yıllık bakım + ek kalem (€)', en: 'Annual maint. + adjustment (€)' }),
        pickLocaleText({ tr: 'Havuz gelir kaybı (€)', en: 'Drydock revenue loss (€)' }),
        pickLocaleText({ tr: 'İlk yıl toplamı (€)', en: 'Year 1 total (€)' }),
      ],
      rows: results.map((r, i) => {
        const rowNo = i + 2;
        const b = r.annual.totalAnnualMaintenanceEur + (r.adjustment?.eur ?? 0);
        const c = r.revenueLossPerDockEur;
        return [
          localizeDrydockScenario(r.scenario),
          b,
          c,
          { formula: `B${rowNo}+C${rowNo}`, result: b + c },
        ];
      }),
      numericColumns: [1, 2, 3],
      columnFormats: { 1: '#,##0', 2: '#,##0', 3: '#,##0' },
    },
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'CAELUS havuz ve bakım hesabı',
        en: 'CAELUS drydock & maintenance model',
      }),
      ctx.now(),
      70
    ),
  };
}

export function fitBoardRows(
  ctx: BaseContext
): { rows: FitRow[]; ship: { loaMeters: number; draftMeters: number; requiredUkcMeters: number } } {
  const vessel = boardVessel(ctx);
  const ship = {
    loaMeters: vessel.loaMeters,
    draftMeters: vessel.draftMeters,
    requiredUkcMeters: defaultRequiredUkc(vessel.hullType),
  };
  return {
    ship,
    rows: buildFitMatrix(ship, VERIFIED_MARITIME_PORTS, [
      ctx.originPort?.unlocode,
      ctx.destinationPort?.unlocode,
    ]),
  };
}

export function fitBoardSection(ctx: BaseContext): BoardSection {
  const { rows, ship } = fitBoardRows(ctx);
  const counts = fitCounts(rows);
  const vessel = boardVessel(ctx);
  const shipMissing = ship.loaMeters <= 0 || ship.draftMeters <= 0;
  return {
    id: 'class-fleet-fit',
    titleTr: pickLocaleText({
      tr: 'Gemi–liman uyumu',
      en: 'Vessel–port compatibility',
      el: 'Συμβατότητα πλοίου–λιμένα',
      fr: 'Compatibilité navire–port',
    }),
    summaryTr: shipMissing
      ? pickLocaleText({
          tr: 'Gemi seçilmedi — Gemi Özellikleri Eksik / Değerlendirilemez.',
          en: 'No vessel selected — Vessel Particulars Missing / Unverifiable.',
        })
      : pickLocaleText({
          tr: `${vessel.name}: ${counts.ok} liman uyumlu, ${counts.marginal} sınırda, ${counts.incompatible} uyumsuz.`,
          en: `${vessel.name}: ${counts.ok} compatible, ${counts.marginal} marginal, ${counts.incompatible} incompatible ports.`,
        }),
    kpis: [
      { labelTr: localizeFitVerdict('ok'), valueText: String(counts.ok) },
      { labelTr: localizeFitVerdict('marginal'), valueText: String(counts.marginal) },
      { labelTr: localizeFitVerdict('incompatible'), valueText: String(counts.incompatible) },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Liman', en: 'Port', el: 'Λιμένας', fr: 'Port' }),
        pickLocaleText({ tr: 'Liman azami boyu (m)', en: 'Port max LOA (m)' }),
        pickLocaleText({ tr: 'Gemi boyu (m)', en: 'Vessel LOA (m)' }),
        pickLocaleText({ tr: 'LOA marjı (m)', en: 'LOA margin (m)' }),
        pickLocaleText({ tr: 'Derinlik marjı (m)', en: 'Depth margin (m)' }),
        pickLocaleText({ tr: 'Sonuç', en: 'Verdict', el: 'Αποτέλεσμα', fr: 'Verdict' }),
      ],
      rows: shipMissing
        ? []
        : rows.map((r, i) => {
            const n = i + 2;
            return [
              r.port.name,
              r.port.maxLoaMeters ?? unknownWord(),
              ship.loaMeters,
              r.verdict === 'unverified' ? '—' : { formula: `ROUND(B${n}-C${n},2)`, result: r.loaMarginMeters },
              r.verdict === 'unverified' ? '—' : r.depthMarginMeters,
              localizeFitVerdict(r.verdict),
            ];
          }),
      numericColumns: [1, 2, 3, 4],
      columnFormats: { 1: '0.0', 2: '0.0', 3: '0.00', 4: '0.00' },
    },
    provenance: {
      kind: 'cache',
      sourceTr: pickLocaleText({
        tr: 'Liman sicili + gemi kaydı; marjlar CAELUS hesabı',
        en: 'Port registry + vessel record; margins computed by CAELUS',
      }),
      asOfIso: '2026-11-01T00:00:00Z',
      reliability: 70,
    },
  };
}

export function classFleetBoardSections(ctx: BaseContext): BoardSection[] {
  return [certBoardSection(ctx), drydockBoardSection(ctx), fitBoardSection(ctx)];
}

/* ------------------------------- Morning briefing ------------------------------- */

export function classFleetBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const items: BriefingItem[] = [];

  const evals = evaluateAllCertificates(now);
  const urgent = evals.filter((e) => e.bucket === 'expired' || e.bucket === 'd30');
  if (urgent.length > 0) {
    const expired = urgent.filter((e) => e.bucket === 'expired');
    const sampleLabel = localizeCertSampleLabel();
    const prov: Provenance = modelProvenance(sampleLabel, now, 40);
    const names = urgent
      .slice(0, 3)
      .map((e) => {
        const title = localizeCertDef(e.def).title;
        const delta =
          e.daysRemaining! < 0
            ? pickLocaleText({
                tr: `${-e.daysRemaining!} gün önce doldu`,
                en: `expired ${-e.daysRemaining!}d ago`,
              })
            : pickLocaleText({
                tr: `${e.daysRemaining} gün`,
                en: `${e.daysRemaining}d`,
              });
        return `${title} (${delta})`;
      })
      .join('; ');
    const evidence: CalcEvidence = {
      titleTr: pickLocaleText({ tr: 'Sertifika kova sayımı', en: 'Certificate bucket count' }),
      formulaTr: pickLocaleText({
        tr: 'Kalan gün = Bitiş tarihi − Bugün; < 0 Süresi doldu, 0–30 gün ≤30 gün kovası',
        en: 'Days remaining = Expiry date − Today; < 0 Expired, 0–30 days ≤30 days bucket',
      }),
      inputs: [
        {
          labelTr: pickLocaleText({ tr: 'Bugün (İstanbul)', en: 'Today (UTC+3)' }),
          value: fmtIsoDateLocale(todayIstanbulIso(now)),
        },
        { labelTr: pickLocaleText({ tr: 'Süresi dolmuş', en: 'Expired' }), value: expired.length },
        {
          labelTr: pickLocaleText({ tr: '30 gün içinde biten', en: 'Expiring within 30 days' }),
          value: urgent.length - expired.length,
        },
      ],
      resultLabelTr: pickLocaleText({
        tr: 'Dikkat gerektiren sertifika',
        en: 'Certificates requiring attention',
      }),
      resultValue: String(urgent.length),
      basisTr: pickLocaleText({
        tr: `${sampleLabel}. Gerçek tarihlerle değiştirin.`,
        en: `${sampleLabel}. Replace with verified certificate dates.`,
      }),
    };
    items.push({
      id: 'class-fleet-certs-urgent',
      severity: expired.length > 0 ? 'critical' : 'attention',
      titleTr:
        expired.length > 0
          ? pickLocaleText({
              tr: `${expired.length} sertifikanın süresi dolmuş, ${urgent.length - expired.length} tanesi 30 gün içinde bitiyor`,
              en: `${expired.length} certificate(s) expired, ${urgent.length - expired.length} expiring within 30 days`,
            })
          : pickLocaleText({
              tr: `${urgent.length} sertifika 30 gün içinde bitiyor`,
              en: `${urgent.length} certificate(s) expiring within 30 days`,
            }),
      detailTr: pickLocaleText({
        tr: `${names}. Yerel sertifika kasasındaki (USER_VAULT) bitiş tarihlerinden türetildi.`,
        en: `${names}. Derived from local certificate vault (USER_VAULT) expiry dates.`,
      }),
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
        (r.port.unlocode === ctx.originPort!.unlocode ||
          r.port.unlocode === ctx.destinationPort!.unlocode) &&
        r.verdict === 'incompatible'
    );
    if (bad.length > 0) {
      items.push({
        id: 'class-fleet-fit-route',
        severity: 'critical',
        titleTr: pickLocaleText({
          tr: `Rotada uyumsuz liman: ${bad.map((r) => r.port.name).join(', ')}`,
          en: `Incompatible port on route: ${bad.map((r) => r.port.name).join(', ')}`,
        }),
        detailTr: pickLocaleText({
          tr: `${vessel.name} için ${bad.map((r) => localizeFitReason(r)).join(' ')}`,
          en: `For ${vessel.name}: ${bad.map((r) => localizeFitReason(r)).join(' ')}`,
        }),
        target: { moduleId: 'class_fleet', screenId: 'fit' },
        roles: ['operations_captain', 'executive'],
        provenance: {
          kind: 'cache',
          sourceTr: pickLocaleText({
            tr: 'Liman sicili + gemi kaydı; marjlar CAELUS hesabı',
            en: 'Port registry + vessel record; margins computed by CAELUS',
          }),
          asOfIso: '2026-11-01T00:00:00Z',
          reliability: 70,
        },
        evidence: {
          titleTr: pickLocaleText({ tr: 'Gemi–liman uyumu', en: 'Vessel–port fit' }),
          formulaTr: pickLocaleText({
            tr: 'LOA marjı = Liman azami boyu − Gemi boyu; Derinlik marjı = Liman derinliği − Çekim − Emniyet payı',
            en: 'LOA margin = Port max LOA − Vessel LOA; Depth margin = Port depth − Draft − Required UKC',
          }),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Gemi boyu', en: 'Vessel LOA' }), value: nf(ship.loaMeters, 1), unit: 'm' },
            { labelTr: pickLocaleText({ tr: 'Gemi çekimi', en: 'Vessel draft' }), value: nf(ship.draftMeters, 2), unit: 'm' },
            { labelTr: pickLocaleText({ tr: 'Emniyet payı', en: 'Required UKC' }), value: nf(ship.requiredUkcMeters, 2), unit: 'm' },
          ],
          steps: bad.map((r) => ({
            labelTr: r.port.name,
            expression: pickLocaleText({
              tr: `LOA ${nf(r.loaMarginMeters, 2)} m · derinlik ${nf(r.depthMarginMeters, 2)} m`,
              en: `LOA ${nf(r.loaMarginMeters, 2)} m · depth ${nf(r.depthMarginMeters, 2)} m`,
            }),
            value: localizeFitVerdict(r.verdict),
          })),
          resultLabelTr: pickLocaleText({ tr: 'Uyumsuz liman sayısı', en: 'Incompatible ports' }),
          resultValue: String(bad.length),
        },
      });
    }
  }
  return items.slice(0, 3);
}

/** Re-export isoToDay for date validation tests. */
export const isIsoDateValid = (s: string): boolean => Number.isFinite(isoToDay(s));
