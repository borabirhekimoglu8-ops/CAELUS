import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  fmtEur,
  fmtNum,
  fmtSignedEur,
} from '../primitives';
import {
  AUTOPSY_SAMPLE_NOTE_TR,
  computePostVoyageAutopsy,
  type VarianceStep,
  type VoyageFinancialSnapshot,
} from '../../engines/finance/variance';
import { useI18n } from '../../i18n';

export const PostVoyageAutopsy: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const opt = ctx.evalBundle.optimization;
  const paxCap = ctx.vessel?.paxCapacity ?? 449;
  const planPax = Math.round(paxCap * 2 * (ctx.params.expectedLoadFactorPct / 100));
  const planFuelTons = Number((opt.fuelPerRoundTripKg / 1000).toFixed(2));
  const planOther = Math.round(
    (opt.dailyPortDuesEur + opt.dailyEtsCarbonCostEur) / Math.max(1, opt.recommendedDailyRoundTrips)
  );

  const plan: VoyageFinancialSnapshot = useMemo(
    () => ({
      passengers: planPax,
      netFareEur: ctx.commercial.weightedNetTicketYieldEur,
      fuelTons: planFuelTons,
      fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
      delayCostEur: 0,
      weatherCostEur: 0,
      fxCostEur: 0,
      otherCostEur: planOther,
    }),
    [planPax, ctx.commercial.weightedNetTicketYieldEur, planFuelTons, ctx.params.fuelPriceEurPerTon, planOther]
  );

  // Örnek gerçekleşen girdileri (kullanıcı düzenler)
  const [actualPax, setActualPax] = useState<number>(Math.max(10, Math.round(planPax * 0.94)));
  const [actualFare, setActualFare] = useState<number>(
    Number((ctx.commercial.weightedNetTicketYieldEur * 1.03).toFixed(2))
  );
  const [actualFuelTons, setActualFuelTons] = useState<number>(Number((planFuelTons * 1.08).toFixed(2)));
  const [actualFuelPrice, setActualFuelPrice] = useState<number>(ctx.params.fuelPriceEurPerTon + 45);
  const [delayCost, setDelayCost] = useState<number>(420);
  const [weatherCost, setWeatherCost] = useState<number>(280);
  const [fxCost, setFxCost] = useState<number>(165);

  const actual: VoyageFinancialSnapshot = useMemo(
    () => ({
      passengers: actualPax,
      netFareEur: actualFare,
      fuelTons: actualFuelTons,
      fuelPriceEurPerTon: actualFuelPrice,
      delayCostEur: delayCost,
      weatherCostEur: weatherCost,
      fxCostEur: fxCost,
      otherCostEur: planOther,
    }),
    [actualPax, actualFare, actualFuelTons, actualFuelPrice, delayCost, weatherCost, fxCost, planOther]
  );

  const result = useMemo(() => computePostVoyageAutopsy(plan, actual), [plan, actual]);
  const prov = modelProvenance('Sefer Sonrası Kâr-Zarar Otopsisi', now, 78);

  const summaryEvidence: CalcEvidence = {
    titleTr: 'Kuruşu kuruşuna varyans uzlaşımı',
    formulaTr: 'Plan kâr + Σ(8 varyans sürücüsü) = Gerçekleşen kâr (sapma = 0,00 €)',
    inputs: [
      { labelTr: 'Planlanan sefer kârı', value: `${fmtNum(result.planProfitEur, 2)} €` },
      { labelTr: 'Gerçekleşen sefer kârı', value: `${fmtNum(result.actualProfitEur, 2)} €` },
      { labelTr: 'Toplam varyans', value: `${result.totalVarianceEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(result.totalVarianceEur), 2)} €` },
      { labelTr: 'Uzlaşım farkı (sent)', value: result.reconciliationDiffCents },
    ],
    resultLabelTr: 'Doğrulama',
    resultValue: result.reconciliationDiffCents === 0 ? 'Tam uzlaşım (0 sent)' : 'Sapma var',
    basisTr: AUTOPSY_SAMPLE_NOTE_TR,
  };

  // Basit şelale SVG (Plan → 8 sürücü → Gerçekleşen)
  const bars = [
    { label: 'Plan', lo: 0, hi: result.planProfitEur, val: result.planProfitEur, kind: 'total' as const },
    ...result.steps.map((s) => ({
      label: s.labelTr.split(' ')[0],
      lo: Math.min(s.startEur, s.endEur),
      hi: Math.max(s.startEur, s.endEur),
      val: s.deltaEur,
      kind: s.deltaEur >= 0 ? ('pos' as const) : ('neg' as const),
    })),
    { label: 'Gerç.', lo: 0, hi: result.actualProfitEur, val: result.actualProfitEur, kind: 'total' as const },
  ];
  const minVal = Math.min(0, ...bars.map((b) => b.lo));
  const maxVal = Math.max(1, ...bars.map((b) => b.hi));
  const W = 360;
  const H = 132;
  const toY = (v: number) => H - 22 - ((v - minVal) / Math.max(1, maxVal - minVal)) * (H - 34);
  const bw = (W - 20) / bars.length;

  return (
    <ScreenRoot testId="screen-autopsy">
      <Section
        title={t('ui.postVoyageAutopsyTitle')}
        subtitle="Bütçe ile gerçekleşen arasındaki her kuruşu sürücülerine ayırır"
        right={
          <Pill tone={result.reconciliationDiffCents === 0 ? 'ok' : 'risk'}>
            {result.reconciliationDiffCents === 0 ? '0 sent sapma' : 'Fark var'}
          </Pill>
        }
      >
        <Note>{AUTOPSY_SAMPLE_NOTE_TR}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="Gerçekleşen yolcu (gidiş-dönüş)" value={actualPax} min={0} onChange={setActualPax} />
          <NumberField label="Gerçekleşen net bilet (€)" value={actualFare} min={0} step={0.5} onChange={setActualFare} />
          <NumberField label="Gerçekleşen yakıt (ton)" value={actualFuelTons} min={0} step={0.05} onChange={setActualFuelTons} />
          <NumberField label="Gerçekleşen yakıt fiyatı (€/t)" value={actualFuelPrice} min={0} step={10} onChange={setActualFuelPrice} />
          <NumberField label="Gecikme / bekleme (€)" value={delayCost} min={0} step={20} onChange={setDelayCost} />
          <NumberField label="Hava / iptal maliyeti (€)" value={weatherCost} min={0} step={20} onChange={setWeatherCost} />
          <NumberField label="Kur farkı maliyeti (€)" value={fxCost} step={10} onChange={setFxCost} />
        </div>
      </Section>

      <Section title={t('ui.varianceWaterfallTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Planlanan sefer kârı', value: `${fmtNum(result.planProfitEur, 2)} €` },
              { labelTr: 'Gerçekleşen sefer kârı', value: `${fmtNum(result.actualProfitEur, 2)} €` },
              {
                labelTr: 'Net sapma (Δ)',
                value: `${result.totalVarianceEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(result.totalVarianceEur), 2)} €`,
              },
              { labelTr: 'Gelir gerçekleşmesi', value: fmtEur(result.actualRevenueEur), sub: `Plan: ${fmtEur(result.planRevenueEur)}` },
            ]}
          />
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="cx-chart"
            role="img"
            aria-label={t('ui.varianceChartAria')}
            style={{ background: 'var(--cx-panel)', border: '1px solid var(--cx-line)', borderRadius: 8 }}
          >
            <line x1="10" y1={toY(0)} x2={W - 10} y2={toY(0)} stroke="rgba(180,153,111,0.35)" />
            {bars.map((b, i) => {
              const x = 10 + i * bw + 3;
              const yTop = toY(b.hi);
              const h = Math.max(2, toY(b.lo) - yTop);
              const fill = b.kind === 'total' ? '#0c539b' : b.kind === 'pos' ? '#4f9d7a' : '#c4533d';
              return (
                <g key={i}>
                  <rect x={x} y={yTop} width={Math.max(6, bw - 6)} height={h} fill={fill} rx="2" />
                  <text x={x + (bw - 6) / 2} y={H - 6} textAnchor="middle" fontSize="7.2" fill="#a9b0b5">
                    {b.label.slice(0, 6)}
                  </text>
                </g>
              );
            })}
          </svg>
          <FreshnessBadge provenance={prov} evidence={summaryEvidence} />
        </div>
      </Section>

      <Section title={t('ui.lineVarianceBreakdown')}>
        <DataTable<VarianceStep>
          testId="autopsy-steps-table"
          columns={[
            { key: 'lbl', headerTr: 'Sürücü', widthPct: 44, render: (s) => s.labelTr },
            {
              key: 'd',
              headerTr: 'Etki (€)',
              numeric: true,
              widthPct: 28,
              render: (s) => (
                <span style={{ color: s.deltaEur >= 0 ? 'var(--cx-ok)' : 'var(--cx-risk)', fontWeight: 600 }}>
                  {s.deltaEur >= 0 ? '+' : '−'}
                  {fmtNum(Math.abs(s.deltaEur), 2)} €
                </span>
              ),
            },
            { key: 'end', headerTr: 'Kümülatif', numeric: true, widthPct: 28, render: (s) => fmtSignedEur(s.endEur) },
          ]}
          rows={result.steps}
          rowKey={(s) => s.id}
          rowProvenance={() => prov}
          rowEvidence={(s) => ({
            titleTr: `${s.labelTr} — sapma hesabı`,
            formulaTr: s.formulaTr,
            inputs: [
              { labelTr: 'Başlangıç kârı', value: `${fmtNum(s.startEur, 2)} €` },
              { labelTr: 'Etki', value: `${s.deltaEur >= 0 ? '+' : '−'}${fmtNum(Math.abs(s.deltaEur), 2)} €` },
            ],
            resultLabelTr: 'Adım sonrası kümülatif',
            resultValue: `${fmtNum(s.endEur, 2)} €`,
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
