import React, { useMemo } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useFinding } from '../finding';
import { ROUTE_FINDINGS } from '../routeFindings';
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
} from '../../ui/primitives';
import {
  KNOT_TO_MS,
  OPERATING_WINDOW_HOURS,
  computeWhatIf,
  type WhatIfResult,
} from '../../engines/commercial/whatif';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  fmtLocaleSignedEur,
} from '../screenLocale';
import { calcProv, whatIfBaseFrom, whatIfInputFrom } from './shared';

export function whatIfEvidence(
  r: WhatIfResult,
  fareEur: number,
  paxCapacity: number,
  locale?: CaelusLocale
): CalcEvidence {
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const fuelUnit = pickLocaleText({ tr: '€/ton', en: '€/t', el: '€/τ', fr: '€/t' }, locale);
  return {
    titleTr: pickLocaleText(
      { tr: 'Günlük net marj nasıl hesaplandı?', en: 'How was daily net margin calculated?' },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Net marj = Gelir − (Yakıt + Karbon + Liman + Sabit gider) · Yakıt/saat = Baz yakıt × (Hız ÷ Servis hızı)³ · Dalga ≈ 0,0246 × (rüzgâr m/sn)² × 0,7',
        en: 'Net margin = Revenue − (Fuel + Carbon + Port + Fixed cost) · Fuel/hr = Base × (Speed ÷ Service speed)³ · Wave ≈ 0.0246 × (wind m/s)² × 0.7',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Yakıt fiyatı', en: 'Fuel price' }, locale),
        value: r.input.fuelPriceEurPerTon,
        unit: fuelUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Doluluk', en: 'Load factor' }, locale),
        value: r.input.loadFactorPct,
        unit: '%',
      },
      { labelTr: pickLocaleText({ tr: 'Hız', en: 'Speed' }, locale), value: r.input.speedKnots, unit: 'kn' },
      { labelTr: pickLocaleText({ tr: 'Rüzgâr', en: 'Wind' }, locale), value: r.input.windKnots, unit: 'kn' },
      { labelTr: pickLocaleText({ tr: 'Bilet', en: 'Fare' }, locale), value: fareEur, unit: '€' },
      { labelTr: pickLocaleText({ tr: 'Koltuk', en: 'Seats' }, locale), value: paxCapacity },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Dalga yüksekliği', en: 'Wave height' }, locale),
        expression: pickLocaleText(
          {
            tr: `rüzgâr ${fmtLocaleNum(r.input.windKnots * KNOT_TO_MS, 1, 'tr')} m/sn`,
            en: `wind ${fmtLocaleNum(r.input.windKnots * KNOT_TO_MS, 1, 'en')} m/s`,
          },
          locale
        ),
        value: pickLocaleText(
          {
            tr: `${fmtLocaleNum(r.waveHeightMeters, 2, 'tr')} m (sınır ${fmtLocaleNum(r.waveLimitMeters, 1, 'tr')} m)`,
            en: `${fmtLocaleNum(r.waveHeightMeters, 2, 'en')} m (limit ${fmtLocaleNum(r.waveLimitMeters, 1, 'en')} m)`,
          },
          locale
        ),
      },
      {
        labelTr: pickLocaleText({ tr: 'Hız kaybı', en: 'Speed loss' }, locale),
        expression: pickLocaleText(
          { tr: '%10 × (dalga ÷ sınır)²', en: '10% × (wave ÷ limit)²' },
          locale
        ),
        value: fmtLocalePct(r.speedLossPct, 1, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Sefer süresi', en: 'One-way duration' }, locale),
        expression: pickLocaleText({ tr: 'mesafe ÷ etkin hız', en: 'distance ÷ effective speed' }, locale),
        value: `${fmtLocaleNum(r.oneWayMinutes, 0, locale)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Günlük gidiş-dönüş', en: 'Daily round trips' }, locale),
        expression: pickLocaleText(
          {
            tr: `${fmtLocaleNum(OPERATING_WINDOW_HOURS, 1, 'tr')} saatlik pencereye sığan`,
            en: `within ${fmtLocaleNum(OPERATING_WINDOW_HOURS, 1, 'en')} h operating window`,
          },
          locale
        ),
        value: String(r.roundTripsPerDay),
      },
      {
        labelTr: pickLocaleText({ tr: 'Yakıt gideri', en: 'Fuel cost' }, locale),
        expression: pickLocaleText({ tr: 'kg ÷ 1000 × fiyat', en: 'kg ÷ 1000 × price' }, locale),
        value: fmtLocaleEur(r.dailyFuelCostEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Karbon gideri', en: 'Carbon (ETS) cost' }, locale),
        expression: r.etsPriceKnown
          ? pickLocaleText(
              {
                tr: `yakıt × 3,206 × kapsam × ${fmtLocaleNum(r.etsPriceEurPerTonCo2 ?? 0, 1, 'tr')} €`,
                en: `fuel × 3.206 × scope × ${fmtLocaleNum(r.etsPriceEurPerTonCo2 ?? 0, 1, 'en')} €`,
              },
              locale
            )
          : pickLocaleText(
              {
                tr: 'AB ETS fiyatı girilmedi (sabit fiyat varsayımı yok)',
                en: 'EU ETS price not set (no assumed fixed price)',
              },
              locale
            ),
        value: fmtLocaleEur(r.dailyEtsCostEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Gelir', en: 'Revenue' }, locale),
        expression: pickLocaleText(
          { tr: 'koltuk × doluluk × bilet', en: 'seats × load × fare' },
          locale
        ),
        value: fmtLocaleEur(r.dailyGrossRevenueEur, locale),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }, locale),
    resultValue: fmtLocaleSignedEur(r.dailyNetMarginEur, locale),
    basisTr: pickLocaleText(
      {
        tr: 'Basit kural tabanlı yaklaşım; hava tahmin servisi değildir.',
        en: 'Deterministic rule-based sensitivity model; not a meteorological forecast service.',
      },
      locale
    ),
  };
}

export const WhatIfScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const base = useMemo(() => whatIfBaseFrom(ctx), [ctx]);
  const input = whatIfInputFrom(ctx);
  const r = useMemo(
    () => computeWhatIf(base, input),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, input.fuelPriceEurPerTon, input.loadFactorPct, input.speedKnots, input.windKnots]
  );
  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'CAELUS what-if hesabı (yakıt, doluluk, hız, rüzgâr)',
        en: 'CAELUS what-if sensitivity model (fuel, load, speed, wind)',
      },
      locale
    )
  );
  const say = ROUTE_FINDINGS[locale].day;
  useFinding(
    r.cancelled
      ? { title: say.stays, lead: say.fixed(fmtLocaleEur(r.dailyFixedCostEur, locale)) }
      : {
          title: (r.plannedDailyMarginEur >= 0 ? say.brings : say.loses)(fmtLocaleEur(Math.abs(r.plannedDailyMarginEur), locale)),
          lead: r.breakevenReachable ? say.even(fmtLocalePct(r.breakevenRawPct, 0, locale)) : say.never,
        }
  );
  const waveTone = r.waveStatus === 'ok' ? 'ok' : r.waveStatus === 'near' ? 'warn' : 'risk';
  const waveText =
    r.waveStatus === 'ok'
      ? pickLocaleText({ tr: 'Deniz uygun', en: 'Sea state clear' }, locale)
      : r.waveStatus === 'near'
        ? pickLocaleText({ tr: 'Deniz sınıra yakın', en: 'Near wave limit' }, locale)
        : pickLocaleText({ tr: 'Sefer yapılamaz', en: 'Sailing suspended' }, locale);
  const fuelUnit = pickLocaleText({ tr: '€/ton', en: '€/t', el: '€/τ', fr: '€/t' }, locale);
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);

  return (
    <ScreenRoot testId="screen-whatif">
      <Section
        title={t('screens.whatIf.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Değerler tüm ekranlarla paylaşılır; değiştirince hesap anında güncellenir.',
            en: 'Parameters are shared across all screens and recalculate immediately.',
          },
          locale
        )}
      >
        <SliderField
          label={pickLocaleText({ tr: 'Yakıt fiyatı', en: 'Fuel price' }, locale)}
          value={ctx.params.fuelPriceEurPerTon}
          min={300}
          max={1600}
          step={10}
          unit={fuelUnit}
          onChange={(v) => ctx.setParams({ fuelPriceEurPerTon: v })}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Doluluk', en: 'Load factor' }, locale)}
          value={ctx.params.expectedLoadFactorPct}
          min={0}
          max={100}
          step={1}
          format={(v) => fmtLocalePct(v, 0, locale)}
          onChange={(v) => ctx.setParams({ expectedLoadFactorPct: v })}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Servis hızı', en: 'Service speed' }, locale)}
          value={ctx.params.speedKnots}
          min={10}
          max={Math.max(32, Math.ceil(base.maxSpeedKnots))}
          step={0.5}
          unit="kn"
          format={(v) => fmtLocaleNum(v, 1, locale)}
          onChange={(v) => ctx.setParams({ speedKnots: v })}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Rüzgâr', en: 'Wind speed' }, locale)}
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
              wave: fmtLocaleNum(r.waveHeightMeters, 2, locale),
              limit: fmtLocaleNum(r.waveLimitMeters, 1, locale),
            })}
          </span>
        </div>
        {r.cancelled ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.whatIf.cancelledTitle')}</strong>{' '}
            {t('screens.whatIf.cancelledBody', {
              fixedCost: fmtLocaleEur(r.dailyFixedCostEur, locale),
            })}
          </div>
        ) : r.belowBreakeven ? (
          <div className="cm-alert warn">
            <strong>{t('screens.whatIf.belowBreakevenTitle')}</strong>{' '}
            {r.breakevenReachable
              ? pickLocaleText(
                  {
                    tr: `Doluluk ${fmtLocalePct(r.input.loadFactorPct, 0, 'tr')}, başa-baş ${fmtLocalePct(r.breakevenRawPct, 1, 'tr')}.`,
                    en: `Load factor ${fmtLocalePct(r.input.loadFactorPct, 0, 'en')}, break-even ${fmtLocalePct(r.breakevenRawPct, 1, 'en')}.`,
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: 'Bu varsayımlarda %100 doluluk bile giderleri karşılamıyor.',
                    en: 'Under these assumptions, even 100% occupancy does not cover operating costs.',
                  },
                  locale
                )}
          </div>
        ) : null}
        <Kpis
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Günlük net marj', en: 'Daily net margin' }, locale),
              value: fmtLocaleSignedEur(r.dailyNetMarginEur, locale),
              sub: pickLocaleText(
                {
                  tr: `${r.roundTripsPerDay} gidiş-dönüş`,
                  en: `${r.roundTripsPerDay} round trips`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Sefer süresi', en: 'One-way time' }, locale),
              value: `${fmtLocaleInt(r.oneWayMinutes, locale)} ${minUnit}`,
              sub: pickLocaleText(
                {
                  tr: `Etkin hız ${fmtLocaleNum(r.effectiveSpeedKnots, 1, 'tr')} kn`,
                  en: `Effective speed ${fmtLocaleNum(r.effectiveSpeedKnots, 1, 'en')} kn`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Yakıt (sefer başı)', en: 'Fuel (per sailing)' }, locale),
              value: `${fmtLocaleInt(r.fuelPerTripKg, locale)} kg`,
            },
            {
              labelTr: pickLocaleText({ tr: 'Başa-baş doluluk', en: 'Break-even load' }, locale),
              value: r.breakevenReachable
                ? fmtLocalePct(r.breakevenLoadFactorPct, 1, locale)
                : pickLocaleText({ tr: '%100 üstü', en: '>100%' }, locale),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={whatIfEvidence(r, base.fareEur, base.paxCapacity, locale)}
        />
      </div>
      <Note>{t('screens.whatIf.disclaimer')}</Note>
    </ScreenRoot>
  );
};
