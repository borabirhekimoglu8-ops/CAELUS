import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ProofTooltip,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import {
  EXISTING_MODEL_ANCILLARY_PER_PAX_EUR,
  ONBOARD_ASSUMPTION_LABEL_TR,
  ONBOARD_ASSUMPTION_NOTE_TR,
  ONBOARD_ITEMS,
  computeOnboard,
  defaultOnboardAssumptions,
  onboardBySegment,
  optimizeOnboard,
  type OnboardAssumptions,
  type OnboardItemId,
  type OnboardItemRow,
  type OnboardSegmentRow,
  type OptimizedItem,
} from '../../engines/commercial/onboard';
import { computeSegments, defaultSegmentWeights } from '../../engines/commercial/segments';
import { REL_REFERENCE, calcProv } from '../../screens/commercial/shared';
import { useI18n } from '../../i18n';

const BINDING_LABEL_TR: Record<OptimizedItem['binding'], string> = {
  none: 'Serbest optimum',
  satisfaction: 'Memnuniyet tavanı',
  space: 'Alan / kapasite sınırı',
  lower_bound: 'Alt indirim sınırı',
};

export const OnboardRevPax: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const [assumptions, setAssumptions] = useState<OnboardAssumptions>(() => defaultOnboardAssumptions());
  const [maxPriceRisePct, setMaxPriceRisePct] = useState<number>(12);

  const passengers = ctx.commercial.totalAnnualPassengers;
  const prov = calcProv(ctx, ONBOARD_ASSUMPTION_LABEL_TR, REL_REFERENCE);

  const result = useMemo(
    () => computeOnboard({ passengers, assumptions }),
    [passengers, assumptions]
  );

  const optimization = useMemo(
    () => optimizeOnboard({ assumptions, maxPriceRisePct, passengers }),
    [assumptions, maxPriceRisePct, passengers]
  );

  const segments = useMemo(() => {
    const segRes = computeSegments({
      totalAnnualPassengers: passengers,
      avgFareEur: ctx.params.avgTicketFareEur,
      weights: defaultSegmentWeights(),
    });
    return onboardBySegment(result.revPaxEur, segRes.rows);
  }, [passengers, ctx.params.avgTicketFareEur, result.revPaxEur]);

  const updateItem = (
    id: OnboardItemId,
    field: 'penetrationPct' | 'basketEur' | 'grossMarginPct',
    value: number
  ) => {
    setAssumptions((prev) => ({
      ...prev,
      [id]: { ...prev[id], [field]: Number.isFinite(value) ? value : 0 },
    }));
  };

  const revPaxEvidence: CalcEvidence = {
    titleTr: 'Yolcu başı net yan gelir (RevPAX)',
    formulaTr: 'RevPAX = Σ (Penetrasyon × Sepet × Brüt marj)',
    inputs: result.rows.map((r) => ({
      labelTr: r.nameTr,
      value: `${fmtPct(r.penetrationPct, 0)} × ${fmtNum(r.basketEur, 1)} € × ${fmtPct(r.grossMarginPct, 0)} = ${fmtNum(r.netPerPaxEur, 2)} €`,
    })),
    resultLabelTr: 'Toplam RevPAX',
    resultValue: `${fmtNum(result.revPaxEur, 2)} € / yolcu`,
    basisTr: ONBOARD_ASSUMPTION_NOTE_TR,
  };

  const rowEvidence = (r: OnboardItemRow): CalcEvidence => ({
    titleTr: `${r.nameTr} — net yan gelir`,
    formulaTr: 'Net = Yolcu × Penetrasyon × Sepet × Brüt marj',
    inputs: [
      { labelTr: 'Yıllık yolcu', value: fmtInt(passengers) },
      { labelTr: 'Penetrasyon', value: fmtPct(r.penetrationPct, 1) },
      { labelTr: 'Ortalama sepet', value: `${fmtNum(r.basketEur, 2)} €` },
      { labelTr: 'Brüt marj', value: fmtPct(r.grossMarginPct, 1) },
    ],
    steps: [
      { labelTr: 'Alıcı yolcu', expression: 'Yolcu × Penetrasyon', value: fmtInt(r.buyers) },
      { labelTr: 'Yolcu başı net', expression: 'Pen × Sepet × Marj', value: `${fmtNum(r.netPerPaxEur, 2)} €` },
    ],
    resultLabelTr: 'Yıllık net yan gelir',
    resultValue: fmtEur(r.netTotalEur),
    basisTr: ONBOARD_ASSUMPTION_NOTE_TR,
  });

  const optEvidence = (o: OptimizedItem): CalcEvidence => ({
    titleTr: `${o.nameTr} — fiyat optimizasyonu`,
    formulaTr: "Pen' = min(Pen × (1 + x)^(−ε), Alan sınırı); Net' = Pen' × (Sepet × (1 + x) − Birim maliyet)",
    inputs: [
      { labelTr: 'Esneklik (ε)', value: fmtNum(o.elasticity, 2) },
      { labelTr: 'Alan penetrasyon tavanı', value: fmtPct(o.maxPenetrationPct, 0) },
      { labelTr: 'Birim maliyet', value: `${fmtNum(o.unitCostEur, 2)} €` },
      { labelTr: 'Memnuniyet artış tavanı', value: fmtPct(maxPriceRisePct, 0) },
      { labelTr: 'Önerilen fiyat değişimi (x)', value: `${o.priceChangePct >= 0 ? '+' : ''}${o.priceChangePct}%` },
    ],
    resultLabelTr: 'Önerilen yolcu başı net',
    resultValue: `${fmtNum(o.newNetPerPaxEur, 2)} € (${o.upliftPerPaxEur >= 0 ? '+' : ''}${fmtNum(o.upliftPerPaxEur, 2)} €)`,
    basisTr: `Belirleyici kısıt: ${BINDING_LABEL_TR[o.binding]}.`,
  });

  return (
    <ScreenRoot testId="screen-onboard">
      <Section
        title={t('ui.onboardRevPaxTitle')}
        subtitle={`${fmtInt(passengers)} yıllık yolcu · 6 kanallı model varsayımı ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/yolcu`}
        right={<Pill tone="warn">{t('ui.assumptionTag')}</Pill>}
      >
        <Note>{ONBOARD_ASSUMPTION_NOTE_TR}</Note>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Yolcu başı net (RevPAX)', value: `${fmtNum(result.revPaxEur, 2)} €` },
              { labelTr: 'Yıllık net yan gelir', value: fmtEur(result.netTotalEur) },
              {
                labelTr: '6 kanal modeline göre fark',
                value: fmtSignedEur(result.deltaVsExistingEur),
                sub: `Baz: ${fmtNum(EXISTING_MODEL_ANCILLARY_PER_PAX_EUR, 2)} €/yolcu`,
              },
              {
                labelTr: 'Optimum ek kazanç',
                value: fmtSignedEur(optimization.upliftTotalEur),
                sub: `${fmtNum(optimization.optimizedRevPaxEur, 2)} €/yolcu`,
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={revPaxEvidence} />
        </div>
      </Section>

      <Section title={t('ui.itemAssumptionsTitle')} subtitle="Her kalem için penetrasyon, sepet ve brüt marjı düzenleyin">
        <div className="cx-stack-sm">
          {ONBOARD_ITEMS.map((spec) => {
            const cur = assumptions[spec.id];
            return (
              <div
                key={spec.id}
                style={{
                  border: '1px solid var(--cx-line)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
                className="cx-stack-sm"
              >
                <div className="cx-between">
                  <strong style={{ fontSize: 12 }}>{spec.nameTr}</strong>
                  <span className="cx-note">
                    {t('ui.spaceCapLabel')} {fmtPct(spec.maxPenetrationPct, 0)} {t('ui.elasticityPrefix')}{fmtNum(spec.elasticity, 1)}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                  <NumberField
                    label="Penetrasyon (%)"
                    value={cur.penetrationPct}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'penetrationPct', v)}
                  />
                  <NumberField
                    label="Sepet (€)"
                    value={cur.basketEur}
                    min={0}
                    max={250}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'basketEur', v)}
                  />
                  <NumberField
                    label="Brüt marj (%)"
                    value={cur.grossMarginPct}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(v) => updateItem(spec.id, 'grossMarginPct', v)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title={t('ui.itemRevenuesTitle')} subtitle="Yolcu başına net katkı ve yıllık toplam">
        <DataTable<OnboardItemRow>
          testId="onboard-items-table"
          columns={[
            { key: 'name', headerTr: 'Kalem', widthPct: 40, render: (r) => r.nameTr },
            { key: 'rev', headerTr: 'RevPAX', numeric: true, widthPct: 20, render: (r) => `${fmtNum(r.netPerPaxEur, 2)} €` },
            { key: 'net', headerTr: 'Yıllık net', numeric: true, widthPct: 24, render: (r) => fmtEur(r.netTotalEur) },
            { key: 'sh', headerTr: 'Pay', numeric: true, widthPct: 16, render: (r) => fmtPct(r.sharePct, 0) },
          ]}
          rows={result.rows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={rowEvidence}
        />
      </Section>

      <Section
        title={t('ui.marginMaxSuggestTitle')}
        subtitle="Müşteri memnuniyeti (azami fiyat artışı) ve alan kapasitesi kısıtı altında"
      >
        <SliderField
          label="Memnuniyet kısıtı — azami fiyat artışı"
          value={maxPriceRisePct}
          min={0}
          max={30}
          step={1}
          unit="%"
          onChange={setMaxPriceRisePct}
        />
        <DataTable<OptimizedItem>
          testId="onboard-opt-table"
          columns={[
            { key: 'name', headerTr: 'Kalem', widthPct: 36, render: (o) => o.nameTr },
            {
              key: 'chg',
              headerTr: 'Fiyat',
              numeric: true,
              widthPct: 16,
              render: (o) => `${o.priceChangePct >= 0 ? '+' : ''}${o.priceChangePct}%`,
            },
            {
              key: 'newNet',
              headerTr: 'Yeni RevPAX',
              numeric: true,
              widthPct: 22,
              render: (o) => `${fmtNum(o.newNetPerPaxEur, 2)} €`,
            },
            {
              key: 'bind',
              headerTr: 'Kısıt',
              widthPct: 26,
              render: (o) => (
                <Pill tone={o.upliftPerPaxEur > 0.01 ? 'ok' : 'neutral'}>{BINDING_LABEL_TR[o.binding]}</Pill>
              ),
            },
          ]}
          rows={optimization.items}
          rowKey={(o) => o.id}
          rowProvenance={() => prov}
          rowEvidence={optEvidence}
        />
      </Section>

      <Section title={t('ui.segmentRevBreakdownTitle')} subtitle="Harcama katsayıları ortalama RevPAX'ı koruyacak biçimde normalize edilir">
        <DataTable<OnboardSegmentRow>
          testId="onboard-segments-table"
          columns={[
            { key: 'seg', headerTr: 'Segment', widthPct: 40, render: (s) => s.nameTr },
            { key: 'fac', headerTr: 'Katsayı', numeric: true, widthPct: 16, render: (s) => `${fmtNum(s.spendFactor, 2)}×` },
            { key: 'rp', headerTr: 'RevPAX', numeric: true, widthPct: 20, render: (s) => `${fmtNum(s.revPaxEur, 2)} €` },
            { key: 'tot', headerTr: 'Yıllık net', numeric: true, widthPct: 24, render: (s) => fmtEur(s.netTotalEur) },
          ]}
          rows={segments}
          rowKey={(s) => s.id}
          rowProvenance={() => prov}
          rowEvidence={(s) => ({
            titleTr: `${s.nameTr} — segment yan geliri`,
            formulaTr: 'Segment RevPAX = Ortalama RevPAX × Normalize katsayı',
            inputs: [
              { labelTr: 'Yıllık yolcu', value: fmtInt(s.passengers) },
              { labelTr: 'Normalize katsayı', value: `${fmtNum(s.spendFactor, 2)}×` },
            ],
            resultLabelTr: 'Segment net yan geliri',
            resultValue: fmtEur(s.netTotalEur),
          })}
        />
        <Note>
          {t('ui.totalAncillaryContrib')}{' '}
          <ProofTooltip evidence={revPaxEvidence}>{fmtEur(result.netTotalEur)}</ProofTooltip>
        </Note>
      </Section>
    </ScreenRoot>
  );
};
