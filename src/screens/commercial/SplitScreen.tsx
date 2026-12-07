import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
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
  fmtEur,
  fmtNum,
  fmtSignedEur,
} from '../../ui/primitives';
import {
  SCENARIO_PRESETS,
  compareScenarios,
  computeWhatIf,
  type CompareRow,
  type ScenarioPreset,
  type WhatIfResult,
} from '../../engines/commercial/whatif';
import { calcProv, whatIfBaseFrom, whatIfInputFrom } from './shared';

const fmtVal = (row: CompareRow, v: number): string =>
  row.key === 'dailyNetMarginEur'
    ? fmtSignedEur(v)
    : row.key === 'breakevenLoadFactorPct'
      ? `%${fmtNum(v, 1)}`
      : `${fmtNum(v, 0)} ${row.unitTr}`;

const fmtDelta = (row: CompareRow): string => {
  const sign = row.delta > 0 ? '+' : row.delta < 0 ? '−' : '';
  const abs = Math.abs(row.delta);
  const body =
    row.key === 'dailyNetMarginEur'
      ? `${fmtNum(abs, 0)} €`
      : row.key === 'breakevenLoadFactorPct'
        ? `${fmtNum(abs, 1)} puan`
        : `${fmtNum(abs, 0)} ${row.unitTr}`;
  return `${sign}${body}`;
};

export function scenarioInputText(r: WhatIfResult): string {
  return `yakıt ${fmtNum(r.input.fuelPriceEurPerTon, 0)} €/ton · doluluk %${fmtNum(r.input.loadFactorPct, 0)} · hız ${fmtNum(r.input.speedKnots, 1)} kn · rüzgâr ${fmtNum(r.input.windKnots, 0)} kn`;
}

export const SplitScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const base = useMemo(() => whatIfBaseFrom(ctx), [ctx]);
  const cur = whatIfInputFrom(ctx);
  const [aId, setA] = useState<ScenarioPreset['id']>('base');
  const [bId, setB] = useState<ScenarioPreset['id']>('harsh_meltem');
  const presetA = SCENARIO_PRESETS.find((p) => p.id === aId) ?? SCENARIO_PRESETS[0];
  const presetB = SCENARIO_PRESETS.find((p) => p.id === bId) ?? SCENARIO_PRESETS[0];

  const { ra, rb, cmp } = useMemo(() => {
    const a = computeWhatIf(base, presetA.apply(cur));
    const b = computeWhatIf(base, presetB.apply(cur));
    return { ra: a, rb: b, cmp: compareScenarios(a, b) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, presetA, presetB, cur.fuelPriceEurPerTon, cur.loadFactorPct, cur.speedKnots, cur.windKnots]);

  const prov = calcProv(ctx, 'CAELUS senaryo kıyaslaması (A/B)');
  const options = SCENARIO_PRESETS.map((p) => ({ value: p.id, labelTr: p.nameTr }));
  const evidenceFor = (row: CompareRow): CalcEvidence => ({
    titleTr: `${row.labelTr} — A/B kıyası`,
    formulaTr: 'Δ = B senaryosu − A senaryosu · Daha iyi olan, ölçütün yönüne göre belirlenir',
    inputs: [
      { labelTr: `A (${presetA.nameTr})`, value: scenarioInputText(ra) },
      { labelTr: `B (${presetB.nameTr})`, value: scenarioInputText(rb) },
      { labelTr: 'A değeri', value: fmtVal(row, row.a) },
      { labelTr: 'B değeri', value: fmtVal(row, row.b) },
    ],
    resultLabelTr: 'Fark (B − A)',
    resultValue: fmtDelta(row),
    basisTr: row.higherIsBetter ? 'Bu ölçütte yüksek değer iyidir.' : 'Bu ölçütte düşük değer iyidir.',
  });

  const bestText =
    cmp.best === 'tie'
      ? 'İki senaryo günlük net marjda aynı.'
      : `${cmp.best === 'A' ? 'A' : 'B'} senaryosu günlük ${fmtEur(Math.abs(cmp.marginDeltaEur))} daha kârlı.`;

  return (
    <ScreenRoot testId="screen-split">
      <Section title={t('screens.split.title')} subtitle="Mevcut kaydırıcı değerlerinden türeyen hazır senaryoları yan yana koyun.">
        <div className="cm-grid2">
          <div className="cm-split-col">
            <h4>{t('screens.split.scenarioA')}</h4>
            <SelectField label="A senaryosu" value={aId} options={options} onChange={(v) => setA(v as ScenarioPreset['id'])} />
            <span className="cx-note">{presetA.descriptionTr}</span>
          </div>
          <div className="cm-split-col">
            <h4>{t('screens.split.scenarioB')}</h4>
            <SelectField label="B senaryosu" value={bId} options={options} onChange={(v) => setB(v as ScenarioPreset['id'])} />
            <span className="cx-note">{presetB.descriptionTr}</span>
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
            { key: 'l', headerTr: 'Ölçüt', widthPct: 28, render: (r) => r.labelTr },
            { key: 'a', headerTr: 'A', numeric: true, widthPct: 24, render: (r) => fmtVal(r, r.a) },
            { key: 'b', headerTr: 'B', numeric: true, widthPct: 24, render: (r) => fmtVal(r, r.b) },
            {
              key: 'd',
              headerTr: 'Δ (B−A)',
              numeric: true,
              widthPct: 24,
              render: (r) => (
                <>
                  {fmtDelta(r)}
                  <span className="cm-sub-line">{r.better === 'tie' ? 'Eşit' : `${r.better} daha iyi`}</span>
                </>
              ),
            },
          ]}
        />
        <div className="cx-row">
          <Pill tone="info">{t('screens.split.prefixA')} {presetA.nameTr}</Pill>
          <Pill tone="info">{t('screens.split.prefixB')} {presetB.nameTr}</Pill>
        </div>
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: 'Kıyaslama özeti',
            formulaTr: 'Günlük net marj farkı = B − A',
            inputs: [
              { labelTr: 'A günlük net marj', value: fmtSignedEur(ra.dailyNetMarginEur) },
              { labelTr: 'B günlük net marj', value: fmtSignedEur(rb.dailyNetMarginEur) },
            ],
            resultLabelTr: 'Fark',
            resultValue: fmtSignedEur(cmp.marginDeltaEur),
            basisTr: 'Her iki senaryo aynı gemi, rota ve bilet varsayımlarıyla hesaplanır.',
          }}
        />
      </div>
      <Note>{t('screens.split.baseFootnote')}</Note>
    </ScreenRoot>
  );
};
