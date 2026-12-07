import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence } from '../../platform/types';
import { FIVE_CLASS_SOCIETIES } from '../../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../../data/imoVesselsRegistry';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
} from '../../ui/primitives';
import {
  DRYDOCK_ASSUMPTIONS,
  DRYDOCK_SCENARIO_LABEL_TR,
  DRYDOCK_SCENARIO_ORDER,
  evaluateDrydockScenario,
  type DrydockResult,
  type DrydockScenarioId,
  type YearRow,
} from '../../engines/classFleet/drydock';

const SOCIETY_ORDER: readonly ClassificationSocietyId[] = [
  'TURK_LOYDU',
  'DNV',
  'BUREAU_VERITAS',
  'LLOYDS_REGISTER',
  'RINA',
];

export function scenarioEvidence(r: DrydockResult, escPct: number): CalcEvidence {
  return {
    titleTr: `${r.labelTr} — 5 yıllık toplam`,
    formulaTr:
      '5 yıl toplam = Σ yıllık bakım × (1 + artış)^(yıl−1) + ek kalem + 5 × (havuz günü × günlük net marj)',
    inputs: [
      { labelTr: 'Yıllık bakım (motor sonucu)', value: fmtEur(r.annual.totalAnnualMaintenanceEur) },
      { labelTr: 'Yıllık maliyet artışı', value: fmtNum(escPct, 1), unit: '%' },
      { labelTr: 'Ek kalem (yıl 1)', value: fmtEur(r.adjustment?.eur ?? 0) },
      { labelTr: 'Havuz süresi', value: r.dockDays, unit: 'gün' },
      { labelTr: 'Günlük net marj', value: fmtEur(r.dailyMarginEur) },
    ],
    steps: [
      { labelTr: 'Bakım + ek kalem (5 yıl)', expression: 'Σ yıl', value: fmtEur(r.maintenance5yEur) },
      {
        labelTr: 'Gelir kaybı (5 yıl)',
        expression: `5 × ${r.dockDays} gün × ${fmtEur(r.dailyMarginEur)}`,
        value: fmtEur(r.revenueLoss5yEur),
      },
    ],
    resultLabelTr: '5 yıllık toplam',
    resultValue: fmtEur(r.cumulative5yEur),
    basisTr:
      'Bakım kalemleri mevcut klas ve bakım hesabından gelir; ek kalem ve süre varsayımları CAELUS varsayımıdır, gerçek tersane teklifiyle değiştirin.',
  };
}

export function yearEvidence(y: YearRow, r: DrydockResult, escPct: number): CalcEvidence {
  return {
    titleTr: `${y.year}. yıl bütçesi`,
    formulaTr: 'Yıl toplamı = Yıllık bakım × (1 + artış)^(yıl−1) + ek kalem + havuz günü × günlük net marj',
    inputs: [
      { labelTr: 'Yıllık bakım', value: fmtEur(r.annual.totalAnnualMaintenanceEur) },
      { labelTr: 'Artış çarpanı', value: fmtNum(y.escalationFactor, 3), unit: `(%${fmtNum(escPct, 1)})` },
      { labelTr: 'Ek kalem', value: fmtEur(y.adjustmentEur) },
      { labelTr: 'Gelir kaybı', value: fmtEur(y.revenueLossEur) },
    ],
    resultLabelTr: 'Yıl toplamı / kümülatif',
    resultValue: `${fmtEur(y.totalEur)} / ${fmtEur(y.cumulativeEur)}`,
  };
}

function CumulativeChart({
  selected,
  baseline,
  t,
}: {
  selected: DrydockResult;
  baseline: DrydockResult;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const W = 360;
  const H = 150;
  const padL = 6;
  const padB = 22;
  const padT = 8;
  const max = Math.max(1, ...selected.years.map((y) => y.cumulativeEur), ...baseline.years.map((y) => y.cumulativeEur));
  const n = selected.years.length;
  const slot = (W - padL * 2) / n;
  const bw = slot * 0.3;
  const hOf = (v: number) => ((H - padB - padT) * v) / max;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      role="img"
      data-testid="drydock-chart"
      aria-label={`5 yıllık kümülatif bütçe. ${selected.labelTr}: ${fmtEur(selected.cumulative5yEur)}; Baz: ${fmtEur(
        baseline.cumulative5yEur
      )}`}
      style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
    >
      <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke="var(--cx-line-strong)" />
      {selected.years.map((y, i) => {
        const x = padL + slot * i + slot * 0.15;
        const b = baseline.years[i];
        return (
          <g key={y.year}>
            <rect x={x} y={H - padB - hOf(b.cumulativeEur)} width={bw} height={hOf(b.cumulativeEur)} fill="var(--cx-text-3)" />
            <rect
              x={x + bw + 3}
              y={H - padB - hOf(y.cumulativeEur)}
              width={bw}
              height={hOf(y.cumulativeEur)}
              fill="var(--cx-brass)"
            />
            <text x={x + bw} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--cx-text-2)">
              {t('screens.drydock.yearOrdinal', { year: y.year })}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export const DrydockScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const margin = ctx.evalBundle?.optimization?.dailyNetOperatingMarginEur ?? 0;

  const [societyId, setSocietyId] = useState<ClassificationSocietyId>(
    ctx.vessel?.classificationSociety ?? ctx.maintenance?.society?.id ?? 'TURK_LOYDU'
  );

  useEffect(() => {
    if (ctx.vessel?.classificationSociety) {
      setSocietyId(ctx.vessel.classificationSociety);
    }
  }, [ctx.vessel?.classificationSociety]);
  const [scenario, setScenario] = useState<DrydockScenarioId>('baseline');
  const [dockOverride, setDockOverride] = useState<number | null>(null);
  const [deferMonths, setDeferMonths] = useState<number>(DRYDOCK_ASSUMPTIONS.defaultDeferMonths);
  const [earlyMonths, setEarlyMonths] = useState<number>(DRYDOCK_ASSUMPTIONS.defaultEarlyMonths);
  const [escPct, setEscPct] = useState<number>(DRYDOCK_ASSUMPTIONS.escalationPct);

  const base = useMemo(
    () => ({
      vessel: ctx.vessel,
      societyId,
      dailyMarginEur: margin,
      deferMonths,
      earlyMonths,
      escalationPct: escPct,
    }),
    [ctx.vessel, societyId, margin, deferMonths, earlyMonths, escPct]
  );

  const results = useMemo(
    () =>
      DRYDOCK_SCENARIO_ORDER.map((s) =>
        evaluateDrydockScenario({ ...base, scenario: s, dockDaysOverride: s === scenario ? dockOverride : null })
      ),
    [base, scenario, dockOverride]
  );
  const selected = results.find((r) => r.scenario === scenario) ?? results[1];
  const baseline = results.find((r) => r.scenario === 'baseline') ?? results[1];

  const changeScenario = (s: DrydockScenarioId) => {
    setScenario(s);
    setDockOverride(null);
  };

  const lineRows = [
    ...selected.lines.map((l) => ({ id: l.id as string, labelTr: l.labelTr, eur: l.eur, formulaTr: l.formulaTr, basisTr: undefined as string | undefined })),
    ...(selected.adjustment
      ? [
          {
            id: selected.adjustment.id as string,
            labelTr: selected.adjustment.labelTr,
            eur: selected.adjustment.eur,
            formulaTr: selected.adjustment.formulaTr,
            basisTr: selected.adjustment.basisTr as string | undefined,
          },
        ]
      : []),
  ];
  const annualPlusAdj = selected.annual.totalAnnualMaintenanceEur + (selected.adjustment?.eur ?? 0);

  return (
    <ScreenRoot testId="screen-drydock">
      <Section
        title={t('screens.drydock.title')}
        subtitle={
          ctx.vessel
            ? `${ctx.vessel.name} · IMO ${ctx.vessel.imo}`
            : 'Gemi seçilmedi — bakım maliyeti 0 €'
        }
      >
        <SelectField
          label="Klas kuruluşu"
          value={societyId}
          options={SOCIETY_ORDER.map((id) => ({
            value: id,
            labelTr: `${FIVE_CLASS_SOCIETIES[id].nameTr} · katsayı ${fmtNum(FIVE_CLASS_SOCIETIES[id].feeFactor, 2)}`,
          }))}
          onChange={(v) => setSocietyId(v as ClassificationSocietyId)}
        />
        <SelectField
          label="Senaryo"
          value={scenario}
          options={DRYDOCK_SCENARIO_ORDER.map((s) => ({ value: s, labelTr: DRYDOCK_SCENARIO_LABEL_TR[s] }))}
          onChange={(v) => changeScenario(v as DrydockScenarioId)}
        />
        {scenario === 'defer' ? (
          <SliderField
            label="Erteleme süresi"
            value={deferMonths}
            min={1}
            max={12}
            unit="ay"
            onChange={setDeferMonths}
          />
        ) : null}
        {scenario === 'early' ? (
          <SliderField
            label="Öne çekme süresi"
            value={earlyMonths}
            min={1}
            max={6}
            unit="ay"
            onChange={setEarlyMonths}
          />
        ) : null}
        <NumberField
          label={dockOverride === null ? 'Havuz süresi (gün) — otomatik hesap' : 'Havuz süresi (gün) — elle girildi'}
          value={selected.dockDays}
          min={1}
          max={90}
          step={1}
          onChange={(v) => setDockOverride(Number.isFinite(v) && v > 0 ? v : null)}
        />
        <SliderField
          label="Yıllık maliyet artışı (varsayım)"
          value={escPct}
          min={0}
          max={10}
          step={0.5}
          unit="%"
          format={(v) => fmtNum(v, 1)}
          onChange={setEscPct}
        />
      </Section>

      <Section title={t('screens.drydock.selectedResultTitle')} subtitle={selected.annual.scenarioLabelTr}>
        <div aria-live="polite" data-testid="drydock-result">
          <Kpis
            testId="drydock-kpis"
            items={[
              { labelTr: 'Yıllık bakım + ek kalem', value: fmtEur(annualPlusAdj) },
              { labelTr: 'Havuz süresi', value: `${fmtInt(selected.dockDays)} gün` },
              {
                labelTr: 'Gelir kaybı',
                value: fmtEur(selected.revenueLossPerDockEur),
                sub: `${selected.dockDays} gün × ${fmtEur(margin)}`,
              },
              { labelTr: '5 yıllık toplam', value: fmtEur(selected.cumulative5yEur) },
            ]}
          />
        </div>
        <FreshnessBadge
          provenance={modelProvenance('CAELUS havuz ve bakım hesabı', now, 70)}
          evidence={{
            titleTr: 'Havuz gelir kaybı',
            formulaTr: 'Gelir kaybı = Havuz süresi (gün) × Günlük net işletme marjı',
            inputs: [
              { labelTr: 'Havuz süresi', value: selected.dockDays, unit: 'gün' },
              { labelTr: 'Günlük net marj', value: fmtEur(margin) },
            ],
            steps: [
              {
                labelTr: 'Süre kaynağı',
                expression: selected.dockDaysFormulaTr,
                value: `${selected.dockDays} gün`,
              },
            ],
            resultLabelTr: 'Gelir kaybı',
            resultValue: fmtEur(selected.revenueLossPerDockEur),
            basisTr:
              'Havuz günlerinin işletme günü olduğu varsayılır (en kötü durum). Günlük net marj, seçili rota hesabından gelir.',
          }}
        />
      </Section>

      <Section title={t('screens.drydock.comparisonTitle')} subtitle="Aynı gemi, klas ve varsayımlarla beş senaryo">
        <DataTable<DrydockResult>
          testId="drydock-scenarios"
          caption="Havuz senaryoları"
          rows={results}
          rowKey={(r) => r.scenario}
          rowProvenance={() => modelProvenance('CAELUS havuz ve bakım hesabı', now, 70)}
          rowEvidence={(r) => scenarioEvidence(r, escPct)}
          columns={[
            {
              key: 'scenario',
              headerTr: 'Senaryo',
              widthPct: 34,
              render: (r) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{r.labelTr}</strong>
                  {r.scenario === scenario ? (
                    <div>
                      <Pill tone="info">{t('screens.drydock.selectedBadge')}</Pill>
                    </div>
                  ) : null}
                </div>
              ),
            },
            { key: 'annual', headerTr: 'Yıllık bakım', numeric: true, widthPct: 26, render: (r) => fmtEur(r.annual.totalAnnualMaintenanceEur + (r.adjustment?.eur ?? 0)) },
            { key: 'days', headerTr: 'Havuz', numeric: true, widthPct: 14, render: (r) => `${r.dockDays} gün` },
            { key: 'total', headerTr: '5 yıl', numeric: true, widthPct: 26, render: (r) => fmtEur(r.cumulative5yEur) },
          ]}
        />
      </Section>

      <Section title={t('screens.drydock.breakdownTitle')} subtitle={`${selected.labelTr} · ${FIVE_CLASS_SOCIETIES[societyId].nameTr}`}>
        <DataTable
          testId="drydock-lines"
          caption="Kalem dökümü"
          rows={lineRows}
          rowKey={(l) => l.id}
          rowProvenance={() => modelProvenance('CAELUS klas ve bakım hesabı', now, 75)}
          rowEvidence={(l) => ({
            titleTr: l.labelTr,
            formulaTr: l.formulaTr,
            inputs: [
              { labelTr: 'Gemi', value: ctx.vessel ? ctx.vessel.name : 'Gemi seçilmedi' },
              { labelTr: 'Klas kuruluşu', value: FIVE_CLASS_SOCIETIES[societyId].nameTr },
            ],
            resultLabelTr: 'Yıllık tutar',
            resultValue: fmtEur(l.eur),
            basisTr: l.basisTr ?? 'Mevcut klas ve bakım hesabı (motor sonucu).',
          })}
          columns={[
            {
              key: 'label',
              headerTr: 'Kalem',
              widthPct: 66,
              render: (l) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  {l.labelTr}
                  <div className="cx-note">{l.formulaTr}</div>
                </div>
              ),
            },
            { key: 'eur', headerTr: 'Tutar', numeric: true, widthPct: 34, render: (l) => fmtEur(l.eur) },
          ]}
          footer={
            <tr>
              <td>
                <strong>{t('screens.drydock.annualTotal')}</strong>
              </td>
              <td className="num">
                <strong data-testid="drydock-annual-total">{fmtEur(annualPlusAdj)}</strong>
              </td>
            </tr>
          }
        />
      </Section>

      <Section title={t('screens.drydock.cumulativeTitle')} subtitle="Gri: Baz senaryo · Altın: seçili senaryo (bakım + ek kalem + gelir kaybı)">
        <CumulativeChart selected={selected} baseline={baseline} t={t} />
        <DataTable<YearRow>
          testId="drydock-years"
          caption="5 yıllık bütçe"
          rows={selected.years}
          rowKey={(y) => String(y.year)}
          rowProvenance={() => modelProvenance('CAELUS havuz ve bakım hesabı', now, 70)}
          rowEvidence={(y) => yearEvidence(y, selected, escPct)}
          columns={[
            { key: 'year', headerTr: 'Yıl', widthPct: 14, render: (y) => `${y.year}. yıl` },
            { key: 'm', headerTr: 'Bakım', numeric: true, widthPct: 28, render: (y) => fmtEur(y.maintenanceEur + y.adjustmentEur) },
            { key: 'r', headerTr: 'Gelir kaybı', numeric: true, widthPct: 28, render: (y) => fmtEur(y.revenueLossEur) },
            { key: 'c', headerTr: 'Kümülatif', numeric: true, widthPct: 30, render: (y) => fmtEur(y.cumulativeEur) },
          ]}
        />
      </Section>

      <Section title={t('screens.drydock.deferralRiskTitle')}>
        <div className="cx-stack-sm" data-testid="drydock-risk">
          {selected.windowExceeded ? (
            <Pill tone="risk">{t('screens.drydock.windowExceeded')}</Pill>
          ) : (
            <Pill tone="ok">{t('screens.drydock.withinWindow')}</Pill>
          )}
          {selected.riskNotesTr.map((noteText) => (
            <Note key={noteText}>{noteText}</Note>
          ))}
          <FreshnessBadge
            provenance={modelProvenance('CAELUS erteleme riski kuralı', now, 60)}
            evidence={{
              titleTr: 'Erteleme riski gerekçesi',
              formulaTr: `Pencere = yıllık sörvey yıldönümü ±${DRYDOCK_ASSUMPTIONS.windowMonths} ay; risk payı = ay × %${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth} × (karina + su jeti + makine)`,
              inputs: [
                { labelTr: 'Seçili senaryo', value: selected.labelTr },
                { labelTr: 'Ek kalem', value: fmtEur(selected.adjustment?.eur ?? 0) },
              ],
              resultLabelTr: 'Pencere durumu',
              resultValue: selected.windowExceeded ? 'Aşılıyor' : 'İçinde',
              basisTr:
                'Yıllık sörvey penceresi ±3 ay: SOLAS ve IACS sörvey sistemi. Aylık %2 risk payı CAELUS varsayımıdır.',
            }}
          />
        </div>
      </Section>
    </ScreenRoot>
  );
};
