import React, { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../../ui/primitives';
import {
  KNOT_TO_MS,
  OPERATING_WINDOW_HOURS,
  computeWhatIf,
  type WhatIfResult,
} from '../../engines/commercial/whatif';
import { calcProv, whatIfBaseFrom, whatIfInputFrom } from './shared';

export function whatIfEvidence(r: WhatIfResult, fareEur: number, paxCapacity: number): CalcEvidence {
  return {
    titleTr: 'Günlük net marj nasıl hesaplandı?',
    formulaTr:
      'Net marj = Gelir − (Yakıt + Karbon + Liman + Sabit gider) · Yakıt/saat = Baz yakıt × (Hız ÷ Servis hızı)³ · Dalga ≈ 0,0246 × (rüzgâr m/sn)² × 0,7',
    inputs: [
      { labelTr: 'Yakıt fiyatı', value: r.input.fuelPriceEurPerTon, unit: '€/ton' },
      { labelTr: 'Doluluk', value: r.input.loadFactorPct, unit: '%' },
      { labelTr: 'Hız', value: r.input.speedKnots, unit: 'kn' },
      { labelTr: 'Rüzgâr', value: r.input.windKnots, unit: 'kn' },
      { labelTr: 'Bilet', value: fareEur, unit: '€' },
      { labelTr: 'Koltuk', value: paxCapacity },
    ],
    steps: [
      { labelTr: 'Dalga yüksekliği', expression: `rüzgâr ${fmtNum(r.input.windKnots * KNOT_TO_MS, 1)} m/sn`, value: `${fmtNum(r.waveHeightMeters, 2)} m (sınır ${fmtNum(r.waveLimitMeters, 1)} m)` },
      { labelTr: 'Hız kaybı', expression: '%10 × (dalga ÷ sınır)²', value: fmtPct(r.speedLossPct) },
      { labelTr: 'Sefer süresi', expression: 'mesafe ÷ etkin hız', value: `${fmtNum(r.oneWayMinutes, 0)} dk` },
      { labelTr: 'Günlük gidiş-dönüş', expression: `${fmtNum(OPERATING_WINDOW_HOURS, 1)} saatlik pencereye sığan`, value: String(r.roundTripsPerDay) },
      { labelTr: 'Yakıt gideri', expression: 'kg ÷ 1000 × fiyat', value: fmtEur(r.dailyFuelCostEur) },
      { labelTr: 'Karbon gideri', expression: 'yakıt × 3,206 × kapsam × 74 €', value: fmtEur(r.dailyEtsCostEur) },
      { labelTr: 'Gelir', expression: 'koltuk × doluluk × bilet', value: fmtEur(r.dailyGrossRevenueEur) },
    ],
    resultLabelTr: 'Günlük net marj',
    resultValue: fmtSignedEur(r.dailyNetMarginEur),
    basisTr: 'Basit kural tabanlı yaklaşım; hava tahmin servisi değildir.',
  };
}

export const WhatIfScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const base = useMemo(() => whatIfBaseFrom(ctx), [ctx]);
  const input = whatIfInputFrom(ctx);
  const r = useMemo(
    () => computeWhatIf(base, input),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, input.fuelPriceEurPerTon, input.loadFactorPct, input.speedKnots, input.windKnots]
  );
  const prov = calcProv(ctx, 'CAELUS what-if hesabı (yakıt, doluluk, hız, rüzgâr)');
  const waveTone = r.waveStatus === 'ok' ? 'ok' : r.waveStatus === 'near' ? 'warn' : 'risk';
  const waveText = r.waveStatus === 'ok' ? 'Deniz uygun' : r.waveStatus === 'near' ? 'Deniz sınıra yakın' : 'Sefer yapılamaz';

  return (
    <ScreenRoot testId="screen-whatif">
      <Section title={t('screens.whatIf.title')} subtitle="Değerler tüm ekranlarla paylaşılır; değiştirince hesap anında güncellenir.">
        <SliderField
          label="Yakıt fiyatı"
          value={ctx.params.fuelPriceEurPerTon}
          min={300}
          max={1600}
          step={10}
          unit="€/ton"
          onChange={(v) => ctx.setParams({ fuelPriceEurPerTon: v })}
        />
        <SliderField
          label="Doluluk"
          value={ctx.params.expectedLoadFactorPct}
          min={0}
          max={100}
          step={1}
          format={(v) => `%${fmtNum(v, 0)}`}
          onChange={(v) => ctx.setParams({ expectedLoadFactorPct: v })}
        />
        <SliderField
          label="Servis hızı"
          value={ctx.params.speedKnots}
          min={10}
          max={Math.max(32, Math.ceil(base.maxSpeedKnots))}
          step={0.5}
          unit="kn"
          format={(v) => fmtNum(v, 1)}
          onChange={(v) => ctx.setParams({ speedKnots: v })}
        />
        <SliderField
          label="Rüzgâr"
          value={ctx.params.windKnots}
          min={0}
          max={45}
          step={1}
          unit="kn"
          onChange={(v) => ctx.setParams({ windKnots: v })}
        />
      </Section>

      <div aria-live="polite" data-testid="whatif-result" className="cx-stack-sm">
        <div className="cx-row">
          <Pill tone={waveTone}>{waveText}</Pill>
          <span className="cx-note">
            {t('screens.whatIf.waveReadout', {
              wave: fmtNum(r.waveHeightMeters, 2),
              limit: fmtNum(r.waveLimitMeters, 1),
            })}
          </span>
        </div>
        {r.cancelled ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.whatIf.cancelledTitle')}</strong>{' '}
            {t('screens.whatIf.cancelledBody', { fixedCost: fmtEur(r.dailyFixedCostEur) })}
          </div>
        ) : r.belowBreakeven ? (
          <div className="cm-alert warn">
            <strong>{t('screens.whatIf.belowBreakevenTitle')}</strong>{' '}
            {r.breakevenReachable
              ? `Doluluk %${fmtNum(r.input.loadFactorPct, 0)}, başa-baş %${fmtNum(r.breakevenRawPct, 1)}.`
              : 'Bu varsayımlarda %100 doluluk bile giderleri karşılamıyor.'}
          </div>
        ) : null}
        <Kpis
          items={[
            { labelTr: 'Günlük net marj', value: fmtSignedEur(r.dailyNetMarginEur), sub: `${r.roundTripsPerDay} gidiş-dönüş` },
            { labelTr: 'Sefer süresi', value: `${fmtInt(r.oneWayMinutes)} dk`, sub: `Etkin hız ${fmtNum(r.effectiveSpeedKnots, 1)} kn` },
            { labelTr: 'Yakıt (sefer başı)', value: `${fmtInt(r.fuelPerTripKg)} kg` },
            {
              labelTr: 'Başa-baş doluluk',
              value: r.breakevenReachable ? fmtPct(r.breakevenLoadFactorPct) : '%100 üstü',
            },
          ]}
        />
        <FreshnessBadge provenance={prov} evidence={whatIfEvidence(r, base.fareEur, base.paxCapacity)} />
      </div>
      <Note>
        {t('screens.whatIf.disclaimer')}
      </Note>
    </ScreenRoot>
  );
};
