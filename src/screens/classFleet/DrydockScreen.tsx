import React, { useEffect, useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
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
} from '../../ui/primitives';
import { useFinding } from '../finding';
import { CLASS_FINDINGS } from './findings';
import {
  DRYDOCK_ASSUMPTIONS,
  DRYDOCK_SCENARIO_ORDER,
  evaluateDrydockScenario,
  type DrydockResult,
  type DrydockScenarioId,
  type YearRow,
} from '../../engines/classFleet/drydock';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  localizeClassSociety,
  localizeDrydockAdjustment,
  localizeDrydockDockDaysFormula,
  localizeDrydockLine,
  localizeDrydockRiskNotes,
  localizeDrydockScenario,
} from '../screenLocale';

const SOCIETY_ORDER: readonly ClassificationSocietyId[] = [
  'TURK_LOYDU',
  'DNV',
  'BUREAU_VERITAS',
  'LLOYDS_REGISTER',
  'RINA',
];

export function scenarioEvidence(
  r: DrydockResult,
  escPct: number,
  locale?: CaelusLocale
): CalcEvidence {
  const scenLabel = localizeDrydockScenario(r.scenario, locale);
  const dayUnit = pickLocaleText({ tr: 'gün', en: 'days', el: 'ημ.', fr: 'j' }, locale);
  return {
    titleTr: pickLocaleText(
      { tr: `${scenLabel} — 5 yıllık toplam`, en: `${scenLabel} — 5-year total` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: '5 yıl toplam = Σ yıllık bakım × (1 + artış)^(yıl−1) + ek kalem + 5 × (havuz günü × günlük net marj)',
        en: '5-year total = Σ annual maint. × (1 + esc)^(year−1) + adjustment + 5 × (dock days × daily net margin)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText(
          { tr: 'Yıllık bakım (motor sonucu)', en: 'Annual maintenance (model output)' },
          locale
        ),
        value: fmtLocaleEur(r.annual.totalAnnualMaintenanceEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yıllık maliyet artışı', en: 'Annual cost escalation' }, locale),
        value: fmtLocaleNum(escPct, 1, locale),
        unit: '%',
      },
      {
        labelTr: pickLocaleText({ tr: 'Ek kalem (yıl 1)', en: 'Adjustment (Year 1)' }, locale),
        value: fmtLocaleEur(r.adjustment?.eur ?? 0, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Havuz süresi', en: 'Drydock duration' }, locale),
        value: r.dockDays,
        unit: dayUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }, locale),
        value: fmtLocaleEur(r.dailyMarginEur, locale),
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText(
          { tr: 'Bakım + ek kalem (5 yıl)', en: 'Maintenance + adjustment (5 yr)' },
          locale
        ),
        expression: pickLocaleText({ tr: 'Σ yıl', en: 'Σ years' }, locale),
        value: fmtLocaleEur(r.maintenance5yEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gelir kaybı (5 yıl)', en: 'Revenue loss (5 yr)' }, locale),
        expression: `5 × ${r.dockDays} ${dayUnit} × ${fmtLocaleEur(r.dailyMarginEur, locale)}`,
        value: fmtLocaleEur(r.revenueLoss5yEur, locale),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: '5 yıllık toplam', en: '5-year total' }, locale),
    resultValue: fmtLocaleEur(r.cumulative5yEur, locale),
    basisTr: pickLocaleText(
      {
        tr: 'Bakım kalemleri mevcut klas ve bakım hesabından gelir; ek kalem ve süre varsayımları CAELUS varsayımıdır, gerçek tersane teklifiyle değiştirin.',
        en: 'Maintenance lines come from the class & maintenance model; adjustment and duration are CAELUS assumptions — replace with actual shipyard quotes.',
      },
      locale
    ),
  };
}

export function yearEvidence(
  y: YearRow,
  r: DrydockResult,
  escPct: number,
  locale?: CaelusLocale
): CalcEvidence {
  return {
    titleTr: pickLocaleText(
      { tr: `${y.year}. yıl bütçesi`, en: `Year ${y.year} budget` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Yıl toplamı = Yıllık bakım × (1 + artış)^(yıl−1) + ek kalem + havuz günü × günlük net marj',
        en: 'Year total = Annual maint. × (1 + esc)^(year−1) + adjustment + dock days × daily net margin',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Yıllık bakım', en: 'Annual maintenance' }, locale),
        value: fmtLocaleEur(r.annual.totalAnnualMaintenanceEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Artış çarpanı', en: 'Escalation factor' }, locale),
        value: fmtLocaleNum(y.escalationFactor, 3, locale),
        unit: `(${fmtLocalePct(escPct, 1, locale)})`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Ek kalem', en: 'Adjustment' }, locale),
        value: fmtLocaleEur(y.adjustmentEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gelir kaybı', en: 'Revenue loss' }, locale),
        value: fmtLocaleEur(y.revenueLossEur, locale),
      },
    ],
    resultLabelTr: pickLocaleText(
      { tr: 'Yıl toplamı / kümülatif', en: 'Annual total / cumulative' },
      locale
    ),
    resultValue: `${fmtLocaleEur(y.totalEur, locale)} / ${fmtLocaleEur(y.cumulativeEur, locale)}`,
  };
}

function CumulativeChart({
  selected,
  baseline,
  t,
  locale,
}: {
  selected: DrydockResult;
  baseline: DrydockResult;
  t: (key: string, vars?: Record<string, string | number>) => string;
  locale: CaelusLocale;
}) {
  const W = 360;
  const H = 150;
  const padL = 6;
  const padB = 22;
  const padT = 8;
  const max = Math.max(
    1,
    ...selected.years.map((y) => y.cumulativeEur),
    ...baseline.years.map((y) => y.cumulativeEur)
  );
  const n = selected.years.length;
  const slot = (W - padL * 2) / n;
  const bw = slot * 0.3;
  const hOf = (v: number) => ((H - padB - padT) * v) / max;
  const selLabel = localizeDrydockScenario(selected.scenario, locale);
  const baseLabel = localizeDrydockScenario('baseline', locale);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      role="img"
      data-testid="drydock-chart"
      aria-label={pickLocaleText(
        {
          tr: `5 yıllık kümülatif bütçe. ${selLabel}: ${fmtLocaleEur(selected.cumulative5yEur, locale)}; ${baseLabel}: ${fmtLocaleEur(baseline.cumulative5yEur, locale)}`,
          en: `5-year cumulative budget. ${selLabel}: ${fmtLocaleEur(selected.cumulative5yEur, locale)}; ${baseLabel}: ${fmtLocaleEur(baseline.cumulative5yEur, locale)}`,
        },
        locale
      )}
      style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
    >
      <line x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} stroke="var(--cx-line-strong)" />
      {selected.years.map((y, i) => {
        const x = padL + slot * i + slot * 0.15;
        const b = baseline.years[i];
        return (
          <g key={y.year}>
            <rect
              x={x}
              y={H - padB - hOf(b.cumulativeEur)}
              width={bw}
              height={hOf(b.cumulativeEur)}
              fill="var(--cx-text-3)"
            />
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
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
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
        evaluateDrydockScenario({
          ...base,
          scenario: s,
          dockDaysOverride: s === scenario ? dockOverride : null,
        })
      ),
    [base, scenario, dockOverride]
  );
  const selected = results.find((r) => r.scenario === scenario) ?? results[1];
  const baseline = results.find((r) => r.scenario === 'baseline') ?? results[1];

  const say = CLASS_FINDINGS[locale].drydock;
  const work = fmtLocaleEur(selected.maintenance5yEur, locale);
  useFinding(
    selected.maintenance5yEur > 0
      ? { title: say.total(fmtLocaleEur(selected.cumulative5yEur, locale)), lead: ctx.evalBundle ? say.split(work, fmtLocaleEur(selected.revenueLoss5yEur, locale), selected.dockDays) : say.noRoute(work) }
      : { title: say.noShip, lead: say.noShipLead }
  );

  const changeScenario = (s: DrydockScenarioId) => {
    setScenario(s);
    setDockOverride(null);
  };

  const dayUnit = pickLocaleText({ tr: 'gün', en: 'days', el: 'ημ.', fr: 'j' }, locale);
  const monthUnit = pickLocaleText({ tr: 'ay', en: 'mo', el: 'μήνες', fr: 'mois' }, locale);
  const societyLoc = localizeClassSociety(societyId, locale);
  const selectedLabel = localizeDrydockScenario(selected.scenario, locale);

  const adjLoc = selected.adjustment
    ? localizeDrydockAdjustment(
        selected.adjustment,
        selected.scenario === 'defer' ? deferMonths : earlyMonths,
        locale
      )
    : null;

  const lineRows = [
    ...selected.lines.map((l) => {
      const loc = localizeDrydockLine(l, locale);
      return {
        id: l.id as string,
        labelTr: loc.label,
        eur: l.eur,
        formulaTr: loc.formula,
        basisTr: undefined as string | undefined,
      };
    }),
    ...(selected.adjustment && adjLoc
      ? [
          {
            id: selected.adjustment.id as string,
            labelTr: adjLoc.label,
            eur: selected.adjustment.eur,
            formulaTr: adjLoc.formula,
            basisTr: adjLoc.basis as string | undefined,
          },
        ]
      : []),
  ];
  const annualPlusAdj = selected.annual.totalAnnualMaintenanceEur + (selected.adjustment?.eur ?? 0);
  const riskNotes = localizeDrydockRiskNotes(selected, deferMonths, earlyMonths, locale);
  const factorWord = pickLocaleText({ tr: 'katsayı', en: 'factor' }, locale);
  const drydockProvLabel = pickLocaleText(
    { tr: 'CAELUS havuz ve bakım hesabı', en: 'CAELUS drydock & maintenance model' },
    locale
  );

  return (
    <ScreenRoot testId="screen-drydock">
      <Section
        title={t('screens.drydock.title')}
        subtitle={
          ctx.vessel
            ? `${ctx.vessel.name} · IMO ${ctx.vessel.imo}`
            : pickLocaleText(
                {
                  tr: 'Gemi seçilmedi — bakım maliyeti 0 €',
                  en: 'No vessel selected — maintenance cost 0 €',
                },
                locale
              )
        }
      >
        <SelectField
          label={pickLocaleText({ tr: 'Klas kuruluşu', en: 'Classification society' }, locale)}
          value={societyId}
          options={SOCIETY_ORDER.map((id) => ({
            value: id,
            labelTr: `${localizeClassSociety(id, locale).name} · ${factorWord} ${fmtLocaleNum(
              FIVE_CLASS_SOCIETIES[id].feeFactor,
              2,
              locale
            )}`,
          }))}
          onChange={(v) => setSocietyId(v as ClassificationSocietyId)}
        />
        <SelectField
          label={pickLocaleText({ tr: 'Senaryo', en: 'Scenario' }, locale)}
          value={scenario}
          options={DRYDOCK_SCENARIO_ORDER.map((s) => ({
            value: s,
            labelTr: localizeDrydockScenario(s, locale),
          }))}
          onChange={(v) => changeScenario(v as DrydockScenarioId)}
        />
        {scenario === 'defer' ? (
          <SliderField
            label={pickLocaleText({ tr: 'Erteleme süresi', en: 'Deferral period' }, locale)}
            value={deferMonths}
            min={1}
            max={12}
            unit={monthUnit}
            onChange={setDeferMonths}
          />
        ) : null}
        {scenario === 'early' ? (
          <SliderField
            label={pickLocaleText({ tr: 'Öne çekme süresi', en: 'Advancement period' }, locale)}
            value={earlyMonths}
            min={1}
            max={6}
            unit={monthUnit}
            onChange={setEarlyMonths}
          />
        ) : null}
        <NumberField
          label={
            dockOverride === null
              ? pickLocaleText(
                  {
                    tr: 'Havuz süresi (gün) — otomatik hesap',
                    en: 'Drydock duration (days) — auto-computed',
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: 'Havuz süresi (gün) — elle girildi',
                    en: 'Drydock duration (days) — manual override',
                  },
                  locale
                )
          }
          value={selected.dockDays}
          min={1}
          max={90}
          step={1}
          onChange={(v) => setDockOverride(Number.isFinite(v) && v > 0 ? v : null)}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Yıllık maliyet artışı (varsayım)', en: 'Annual cost escalation (assumption)' },
            locale
          )}
          value={escPct}
          min={0}
          max={10}
          step={0.5}
          unit="%"
          format={(v) => fmtLocaleNum(v, 1, locale)}
          onChange={setEscPct}
        />
      </Section>

      <Section title={t('screens.drydock.selectedResultTitle')} subtitle={selectedLabel}>
        <div aria-live="polite" data-testid="drydock-result">
          <Kpis
            testId="drydock-kpis"
            items={[
              {
                labelTr: pickLocaleText(
                  { tr: 'Yıllık bakım + ek kalem', en: 'Annual maint. + adj.' },
                  locale
                ),
                value: fmtLocaleEur(annualPlusAdj, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Havuz süresi', en: 'Drydock duration' }, locale),
                value: `${fmtLocaleInt(selected.dockDays, locale)} ${dayUnit}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Gelir kaybı', en: 'Revenue loss' }, locale),
                value: fmtLocaleEur(selected.revenueLossPerDockEur, locale),
                sub: `${selected.dockDays} ${dayUnit} × ${fmtLocaleEur(margin, locale)}`,
              },
              {
                labelTr: pickLocaleText({ tr: '5 yıllık toplam', en: '5-year total' }, locale),
                value: fmtLocaleEur(selected.cumulative5yEur, locale),
              },
            ]}
          />
        </div>
        <FreshnessBadge
          provenance={modelProvenance(drydockProvLabel, now, 70)}
          evidence={{
            titleTr: pickLocaleText({ tr: 'Havuz gelir kaybı', en: 'Drydock revenue loss' }, locale),
            formulaTr: pickLocaleText(
              {
                tr: 'Gelir kaybı = Havuz süresi (gün) × Günlük net işletme marjı',
                en: 'Revenue loss = Drydock days × Daily net operating margin',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Havuz süresi', en: 'Drydock duration' }, locale),
                value: selected.dockDays,
                unit: dayUnit,
              },
              {
                labelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }, locale),
                value: fmtLocaleEur(margin, locale),
              },
            ],
            steps: [
              {
                labelTr: pickLocaleText({ tr: 'Süre kaynağı', en: 'Duration basis' }, locale),
                expression: localizeDrydockDockDaysFormula(selected, dockOverride, locale),
                value: `${selected.dockDays} ${dayUnit}`,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Gelir kaybı', en: 'Revenue loss' }, locale),
            resultValue: fmtLocaleEur(selected.revenueLossPerDockEur, locale),
            basisTr: pickLocaleText(
              {
                tr: 'Havuz günlerinin işletme günü olduğu varsayılır (en kötü durum). Günlük net marj, seçili rota hesabından gelir.',
                en: 'Drydock days are treated as lost operating days (conservative worst case). Daily net margin comes from the active route model.',
              },
              locale
            ),
          }}
        />
      </Section>

      <Section
        title={t('screens.drydock.comparisonTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Aynı gemi, klas ve varsayımlarla beş senaryo',
            en: 'Five scenarios under identical vessel, class, and escalation settings',
          },
          locale
        )}
      >
        <DataTable<DrydockResult>
          testId="drydock-scenarios"
          caption={pickLocaleText({ tr: 'Havuz senaryoları', en: 'Drydock scenarios' }, locale)}
          rows={results}
          rowKey={(r) => r.scenario}
          rowProvenance={() => modelProvenance(drydockProvLabel, now, 70)}
          rowEvidence={(r) => scenarioEvidence(r, escPct, locale)}
          columns={[
            {
              key: 'scenario',
              headerTr: pickLocaleText({ tr: 'Senaryo', en: 'Scenario' }, locale),
              widthPct: 34,
              render: (r) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{localizeDrydockScenario(r.scenario, locale)}</strong>
                  {r.scenario === scenario ? (
                    <div>
                      <Pill tone="info">{t('screens.drydock.selectedBadge')}</Pill>
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: 'annual',
              headerTr: pickLocaleText({ tr: 'Yıllık bakım', en: 'Annual maint.' }, locale),
              numeric: true,
              widthPct: 26,
              render: (r) =>
                fmtLocaleEur(
                  r.annual.totalAnnualMaintenanceEur + (r.adjustment?.eur ?? 0),
                  locale
                ),
            },
            {
              key: 'days',
              headerTr: pickLocaleText({ tr: 'Havuz', en: 'Dock' }, locale),
              numeric: true,
              widthPct: 14,
              render: (r) => `${r.dockDays} ${dayUnit}`,
            },
            {
              key: 'total',
              headerTr: pickLocaleText({ tr: '5 yıl', en: '5 yr' }, locale),
              numeric: true,
              widthPct: 26,
              render: (r) => fmtLocaleEur(r.cumulative5yEur, locale),
            },
          ]}
        />
      </Section>

      <Section
        title={t('screens.drydock.breakdownTitle')}
        subtitle={`${selectedLabel} · ${societyLoc.name}`}
      >
        <DataTable
          testId="drydock-lines"
          caption={pickLocaleText({ tr: 'Kalem dökümü', en: 'Cost breakdown' }, locale)}
          rows={lineRows}
          rowKey={(l) => l.id}
          rowProvenance={() =>
            modelProvenance(
              pickLocaleText(
                { tr: 'CAELUS klas ve bakım hesabı', en: 'CAELUS class & maintenance model' },
                locale
              ),
              now,
              75
            )
          }
          rowEvidence={(l) => ({
            titleTr: l.labelTr,
            formulaTr: l.formulaTr,
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel' }, locale),
                value: ctx.vessel
                  ? ctx.vessel.name
                  : pickLocaleText({ tr: 'Gemi seçilmedi', en: 'No vessel selected' }, locale),
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Klas kuruluşu', en: 'Classification society' },
                  locale
                ),
                value: societyLoc.name,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Yıllık tutar', en: 'Annual amount' }, locale),
            resultValue: fmtLocaleEur(l.eur, locale),
            basisTr:
              l.basisTr ??
              pickLocaleText(
                {
                  tr: 'Mevcut klas ve bakım hesabı (motor sonucu).',
                  en: 'Active class & maintenance model output.',
                },
                locale
              ),
          })}
          columns={[
            {
              key: 'label',
              headerTr: pickLocaleText({ tr: 'Kalem', en: 'Line item' }, locale),
              widthPct: 66,
              render: (l) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  {l.labelTr}
                  <div className="cx-note">{l.formulaTr}</div>
                </div>
              ),
            },
            {
              key: 'eur',
              headerTr: pickLocaleText({ tr: 'Tutar', en: 'Amount' }, locale),
              numeric: true,
              widthPct: 34,
              render: (l) => fmtLocaleEur(l.eur, locale),
            },
          ]}
          footer={
            <tr>
              <td>
                <strong>{t('screens.drydock.annualTotal')}</strong>
              </td>
              <td className="num">
                <strong data-testid="drydock-annual-total">
                  {fmtLocaleEur(annualPlusAdj, locale)}
                </strong>
              </td>
            </tr>
          }
        />
      </Section>

      <Section
        title={t('screens.drydock.cumulativeTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Gri: Baz senaryo · Altın: seçili senaryo (bakım + ek kalem + gelir kaybı)',
            en: 'Grey: Baseline · Gold: Selected scenario (maintenance + adjustment + revenue loss)',
          },
          locale
        )}
      >
        <CumulativeChart selected={selected} baseline={baseline} t={t} locale={locale} />
        <DataTable<YearRow>
          testId="drydock-years"
          caption={pickLocaleText({ tr: '5 yıllık bütçe', en: '5-year budget' }, locale)}
          rows={selected.years}
          rowKey={(y) => String(y.year)}
          rowProvenance={() => modelProvenance(drydockProvLabel, now, 70)}
          rowEvidence={(y) => yearEvidence(y, selected, escPct, locale)}
          columns={[
            {
              key: 'year',
              headerTr: pickLocaleText({ tr: 'Yıl', en: 'Year' }, locale),
              widthPct: 14,
              render: (y) => t('screens.drydock.yearOrdinal', { year: y.year }),
            },
            {
              key: 'm',
              headerTr: pickLocaleText({ tr: 'Bakım', en: 'Maint.' }, locale),
              numeric: true,
              widthPct: 28,
              render: (y) => fmtLocaleEur(y.maintenanceEur + y.adjustmentEur, locale),
            },
            {
              key: 'r',
              headerTr: pickLocaleText({ tr: 'Gelir kaybı', en: 'Rev. loss' }, locale),
              numeric: true,
              widthPct: 28,
              render: (y) => fmtLocaleEur(y.revenueLossEur, locale),
            },
            {
              key: 'c',
              headerTr: pickLocaleText({ tr: 'Kümülatif', en: 'Cumulative' }, locale),
              numeric: true,
              widthPct: 30,
              render: (y) => fmtLocaleEur(y.cumulativeEur, locale),
            },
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
          {riskNotes.map((noteText) => (
            <Note key={noteText}>{noteText}</Note>
          ))}
          <FreshnessBadge
            provenance={modelProvenance(
              pickLocaleText(
                { tr: 'CAELUS erteleme riski kuralı', en: 'CAELUS deferral risk rule' },
                locale
              ),
              now,
              60
            )}
            evidence={{
              titleTr: pickLocaleText(
                { tr: 'Erteleme riski gerekçesi', en: 'Deferral risk rationale' },
                locale
              ),
              formulaTr: pickLocaleText(
                {
                  tr: `Pencere = yıllık sörvey yıldönümü ±${DRYDOCK_ASSUMPTIONS.windowMonths} ay; risk payı = ay × %${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth} × (karina + su jeti + makine)`,
                  en: `Window = annual survey anniversary ±${DRYDOCK_ASSUMPTIONS.windowMonths} months; risk allowance = months × ${DRYDOCK_ASSUMPTIONS.deferRiskPctPerMonth}% × (hull + waterjet + engine)`,
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Seçili senaryo', en: 'Selected scenario' }, locale),
                  value: selectedLabel,
                },
                {
                  labelTr: pickLocaleText({ tr: 'Ek kalem', en: 'Adjustment' }, locale),
                  value: fmtLocaleEur(selected.adjustment?.eur ?? 0, locale),
                },
              ],
              resultLabelTr: pickLocaleText(
                { tr: 'Pencere durumu', en: 'Window status' },
                locale
              ),
              resultValue: selected.windowExceeded
                ? pickLocaleText({ tr: 'Aşılıyor', en: 'Exceeded' }, locale)
                : pickLocaleText({ tr: 'İçinde', en: 'Within window' }, locale),
              basisTr: pickLocaleText(
                {
                  tr: 'Yıllık sörvey penceresi ±3 ay: SOLAS ve IACS sörvey sistemi. Aylık %2 risk payı CAELUS varsayımıdır.',
                  en: 'Annual survey window ±3 months per SOLAS and IACS rules. Monthly 2% risk allowance is a CAELUS assumption.',
                },
                locale
              ),
            }}
          />
        </div>
      </Section>
    </ScreenRoot>
  );
};
