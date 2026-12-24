import React, { useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useFinding } from '../finding';
import { ROUTE_FINDINGS } from '../routeFindings';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
} from '../../ui/primitives';
import {
  SCENARIO_PRESETS,
  compareScenarios,
  computeWhatIf,
  type CompareRow,
  type ScenarioPreset,
  type WhatIfResult,
} from '../../engines/commercial/whatif';
import {
  fmtLocaleEur,
  fmtLocaleNum,
  fmtLocalePct,
  fmtLocaleSignedEur,
  localizeCompareRow,
  localizeWhatIfPreset,
} from '../screenLocale';
import { calcProv, whatIfBaseFrom, whatIfInputFrom } from './shared';

const fmtVal = (row: CompareRow, v: number, locale?: CaelusLocale): string => {
  const unit = localizeCompareRow(row, locale).unit;
  return row.key === 'dailyNetMarginEur'
    ? fmtLocaleSignedEur(v, locale)
    : row.key === 'breakevenLoadFactorPct'
      ? fmtLocalePct(v, 1, locale)
      : `${fmtLocaleNum(v, 0, locale)} ${unit}`;
};

const fmtDelta = (row: CompareRow, locale?: CaelusLocale): string => {
  const sign = row.delta > 0 ? '+' : row.delta < 0 ? '−' : '';
  const abs = Math.abs(row.delta);
  const unit = localizeCompareRow(row, locale).unit;
  const ptsUnit = pickLocaleText({ tr: 'puan', en: 'pts', el: 'μον.', fr: 'pts' }, locale);
  const body =
    row.key === 'dailyNetMarginEur'
      ? `${fmtLocaleNum(abs, 0, locale)} €`
      : row.key === 'breakevenLoadFactorPct'
        ? `${fmtLocaleNum(abs, 1, locale)} ${ptsUnit}`
        : `${fmtLocaleNum(abs, 0, locale)} ${unit}`;
  return `${sign}${body}`;
};

export function scenarioInputText(r: WhatIfResult, locale?: CaelusLocale): string {
  return pickLocaleText(
    {
      tr: `yakıt ${fmtLocaleNum(r.input.fuelPriceEurPerTon, 0, 'tr')} €/ton · doluluk ${fmtLocalePct(r.input.loadFactorPct, 0, 'tr')} · hız ${fmtLocaleNum(r.input.speedKnots, 1, 'tr')} kn · rüzgâr ${fmtLocaleNum(r.input.windKnots, 0, 'tr')} kn`,
      en: `fuel ${fmtLocaleNum(r.input.fuelPriceEurPerTon, 0, 'en')} €/t · load ${fmtLocalePct(r.input.loadFactorPct, 0, 'en')} · speed ${fmtLocaleNum(r.input.speedKnots, 1, 'en')} kn · wind ${fmtLocaleNum(r.input.windKnots, 0, 'en')} kn`,
    },
    locale
  );
}

export const SplitScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const base = useMemo(() => whatIfBaseFrom(ctx), [ctx]);
  const cur = whatIfInputFrom(ctx);
  const [aId, setA] = useState<ScenarioPreset['id']>('base');
  const [bId, setB] = useState<ScenarioPreset['id']>('harsh_meltem');
  const presetA = SCENARIO_PRESETS.find((p) => p.id === aId) ?? SCENARIO_PRESETS[0];
  const presetB = SCENARIO_PRESETS.find((p) => p.id === bId) ?? SCENARIO_PRESETS[0];
  const locA = localizeWhatIfPreset(presetA.id, locale);
  const locB = localizeWhatIfPreset(presetB.id, locale);

  const { ra, rb, cmp } = useMemo(() => {
    const a = computeWhatIf(base, presetA.apply(cur));
    const b = computeWhatIf(base, presetB.apply(cur));
    return { ra: a, rb: b, cmp: compareScenarios(a, b) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, presetA, presetB, cur.fuelPriceEurPerTon, cur.loadFactorPct, cur.speedKnots, cur.windKnots]);

  const prov = calcProv(
    ctx,
    pickLocaleText(
      { tr: 'CAELUS senaryo kıyaslaması (A/B)', en: 'CAELUS scenario comparison (A/B)' },
      locale
    )
  );
  const options = SCENARIO_PRESETS.map((p) => ({
    value: p.id,
    labelTr: localizeWhatIfPreset(p.id, locale).name,
  }));
  const evidenceFor = (row: CompareRow): CalcEvidence => {
    const rowLabel = localizeCompareRow(row, locale).label;
    return {
      titleTr: pickLocaleText(
        { tr: `${rowLabel} — A/B kıyası`, en: `${rowLabel} — A/B comparison` },
        locale
      ),
      formulaTr: pickLocaleText(
        {
          tr: 'Δ = B senaryosu − A senaryosu · Daha iyi olan, ölçütün yönüne göre belirlenir',
          en: 'Δ = Scenario B − Scenario A · Winner determined by metric optimization direction',
        },
        locale
      ),
      inputs: [
        { labelTr: `A (${locA.name})`, value: scenarioInputText(ra, locale) },
        { labelTr: `B (${locB.name})`, value: scenarioInputText(rb, locale) },
        { labelTr: pickLocaleText({ tr: 'A değeri', en: 'Value A' }, locale), value: fmtVal(row, row.a, locale) },
        { labelTr: pickLocaleText({ tr: 'B değeri', en: 'Value B' }, locale), value: fmtVal(row, row.b, locale) },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Fark (B − A)', en: 'Delta (B − A)' }, locale),
      resultValue: fmtDelta(row, locale),
      basisTr: row.higherIsBetter
        ? pickLocaleText(
            { tr: 'Bu ölçütte yüksek değer iyidir.', en: 'Higher values are better for this metric.' },
            locale
          )
        : pickLocaleText(
            { tr: 'Bu ölçütte düşük değer iyidir.', en: 'Lower values are better for this metric.' },
            locale
          ),
    };
  };

  const say = ROUTE_FINDINGS[locale].split;
  useFinding(
    cmp.best === 'tie'
      ? { title: say.same, lead: `${locA.name}, ${locB.name}` }
      : { title: say.better(cmp.best === 'A' ? locA.name : locB.name), lead: say.by(fmtLocaleEur(Math.abs(cmp.marginDeltaEur), locale)) }
  );
  const bestText =
    cmp.best === 'tie'
      ? pickLocaleText(
          {
            tr: 'İki senaryo günlük net marjda aynı.',
            en: 'Both scenarios produce the same daily net margin.',
          },
          locale
        )
      : pickLocaleText(
          {
            tr: `${cmp.best === 'A' ? 'A' : 'B'} senaryosu günlük ${fmtLocaleEur(Math.abs(cmp.marginDeltaEur), 'tr')} daha kârlı.`,
            en: `Scenario ${cmp.best === 'A' ? 'A' : 'B'} outperforms by ${fmtLocaleEur(Math.abs(cmp.marginDeltaEur), 'en')} per day.`,
          },
          locale
        );

  return (
    <ScreenRoot testId="screen-split">
      <Section
        title={t('screens.split.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Mevcut kaydırıcı değerlerinden türeyen hazır senaryoları yan yana koyun.',
            en: 'Compare preset stress scenarios side by side from current slider baselines.',
          },
          locale
        )}
      >
        <div className="cm-grid2">
          <div className="cm-split-col">
            <h4>{t('screens.split.scenarioA')}</h4>
            <SelectField
              label={pickLocaleText({ tr: 'A senaryosu', en: 'Scenario A' }, locale)}
              value={aId}
              options={options}
              onChange={(v) => setA(v as ScenarioPreset['id'])}
            />
            <span className="cx-note">{locA.description}</span>
          </div>
          <div className="cm-split-col">
            <h4>{t('screens.split.scenarioB')}</h4>
            <SelectField
              label={pickLocaleText({ tr: 'B senaryosu', en: 'Scenario B' }, locale)}
              value={bId}
              options={options}
              onChange={(v) => setB(v as ScenarioPreset['id'])}
            />
            <span className="cx-note">{locB.description}</span>
          </div>
        </div>
      </Section>

      <div aria-live="polite" data-testid="split-result" className="cx-stack-sm">
        <div className={`cm-alert ${cmp.best === 'tie' ? 'info' : 'ok'}`}>
          <strong>{t('screens.split.outcomeTitle')}</strong> {bestText}
        </div>
        <DataTable
          testId="split-table"
          rows={cmp.rows}
          rowKey={(r) => r.key}
          rowProvenance={() => prov}
          rowEvidence={evidenceFor}
          columns={[
            {
              key: 'l',
              headerTr: pickLocaleText({ tr: 'Ölçüt', en: 'Metric' }, locale),
              widthPct: 28,
              render: (r) => localizeCompareRow(r, locale).label,
            },
            {
              key: 'a',
              headerTr: 'A',
              numeric: true,
              widthPct: 24,
              render: (r) => fmtVal(r, r.a, locale),
            },
            {
              key: 'b',
              headerTr: 'B',
              numeric: true,
              widthPct: 24,
              render: (r) => fmtVal(r, r.b, locale),
            },
            {
              key: 'd',
              headerTr: 'Δ (B−A)',
              numeric: true,
              widthPct: 24,
              render: (r) => (
                <>
                  {fmtDelta(r, locale)}
                  <span className="cm-sub-line">
                    {r.better === 'tie'
                      ? pickLocaleText({ tr: 'Eşit', en: 'Tie' }, locale)
                      : pickLocaleText(
                          { tr: `${r.better} daha iyi`, en: `${r.better} better` },
                          locale
                        )}
                  </span>
                </>
              ),
            },
          ]}
        />
        <div className="cx-row">
          <Pill tone="info">{`${t('screens.split.prefixA')} ${locA.name}`}</Pill>
          <Pill tone="info">{`${t('screens.split.prefixB')} ${locB.name}`}</Pill>
        </div>
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: pickLocaleText({ tr: 'Kıyaslama özeti', en: 'Comparison summary' }, locale),
            formulaTr: pickLocaleText(
              { tr: 'Günlük net marj farkı = B − A', en: 'Daily net margin delta = B − A' },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'A günlük net marj', en: 'A daily net margin' }, locale),
                value: fmtLocaleSignedEur(ra.dailyNetMarginEur, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'B günlük net marj', en: 'B daily net margin' }, locale),
                value: fmtLocaleSignedEur(rb.dailyNetMarginEur, locale),
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Fark', en: 'Delta' }, locale),
            resultValue: fmtLocaleSignedEur(cmp.marginDeltaEur, locale),
            basisTr: pickLocaleText(
              {
                tr: 'Her iki senaryo aynı gemi, rota ve bilet varsayımlarıyla hesaplanır.',
                en: 'Both scenarios are evaluated under identical vessel, route, and fare assumptions.',
              },
              locale
            ),
          }}
        />
      </div>
      <Note>{t('screens.split.baseFootnote')}</Note>
    </ScreenRoot>
  );
};
