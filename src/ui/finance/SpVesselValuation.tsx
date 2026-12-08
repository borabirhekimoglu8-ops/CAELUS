import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SliderField,
  fmtEur,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../primitives';
import { SP_VALUATION_NOTE_TR, evaluateSpValuation } from '../../engines/finance/spValuation';
import { useI18n } from '../../i18n';

export const SpVesselValuation: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const v = ctx.vessel;
  const currentYear = now.getFullYear();
  const initialAge = v ? Math.max(0, currentYear - v.yearBuilt) : 18;

  const [newbuildEqEur, setNewbuildEqEur] = useState<number>(11800000);
  const [vesselAge, setVesselAge] = useState<number>(Math.min(40, initialAge));
  const [economicLife, setEconomicLife] = useState<number>(40);
  const [ldtTons, setLdtTons] = useState<number>(v ? Math.max(120, Math.round(v.grossTonnage * 0.65)) : 280);
  const [scrapEurPerLdt, setScrapEurPerLdt] = useState<number>(480);
  const [marketCycle, setMarketCycle] = useState<number>(1.0);
  const [remCharterYears, setRemCharterYears] = useState<number>(3);
  const [contractDailyEur, setContractDailyEur] = useState<number>(5800);
  const [marketDailyEur, setMarketDailyEur] = useState<number>(5000);
  const [discountRatePct, setDiscountRatePct] = useState<number>(9.5);

  const result = useMemo(
    () =>
      evaluateSpValuation({
        newbuildEquivalentEur: newbuildEqEur,
        vesselAgeYears: vesselAge,
        economicLifeYears: economicLife,
        ldtTons,
        scrapEurPerLdt,
        marketCycleFactor: marketCycle,
        remainingCharterYears: remCharterYears,
        contractDailyCharterEur: contractDailyEur,
        marketDailyCharterEur: marketDailyEur,
        charterDaysPerYear: ctx.commercial.operatingDaysPerYear,
        discountRatePct,
      }),
    [
      newbuildEqEur,
      vesselAge,
      economicLife,
      ldtTons,
      scrapEurPerLdt,
      marketCycle,
      remCharterYears,
      contractDailyEur,
      marketDailyEur,
      ctx.commercial.operatingDaysPerYear,
      discountRatePct,
    ]
  );

  const prov = modelProvenance('S&P İkinci El Değerleme Modeli', now, 58);

  const valEvidence: CalcEvidence = {
    titleTr: 'Charter-Free vs Charter-Attached S&P değerlemesi',
    formulaTr: 'Charter-Attached = Charter-Free + Σ [(Sözleşme − Piyasa) × Gün] / (1 + r)^t',
    inputs: [
      { labelTr: 'Gemi', value: v ? `${v.name} (İnşa ${v.yearBuilt})` : 'Gemi seçilmedi (varsayım yaş)' },
      { labelTr: 'Yeni inşa eşdeğeri', value: fmtEur(newbuildEqEur) },
      { labelTr: 'Yaş / Ekonomik ömür', value: `${vesselAge} / ${economicLife} yıl (faktör ${fmtNum(result.ageDepreciationFactor, 3)})` },
      { labelTr: 'Hurda tabanı (LDT × €/LDT)', value: fmtEur(result.scrapValueEur) },
      { labelTr: 'Günlük charter farkı', value: fmtSignedEur(contractDailyEur - marketDailyEur) },
    ],
    resultLabelTr: 'Charter-Attached değer',
    resultValue: `${fmtEur(result.charterAttachedValueEur)} (${result.premiumPct >= 0 ? '+' : ''}${fmtPct(result.premiumPct, 1)})`,
    basisTr: SP_VALUATION_NOTE_TR,
  };

  return (
    <ScreenRoot testId="screen-valuation">
      <Section
        title={t('ui.spVesselValuationTitle')}
        subtitle="Charter-Free (boş) ve Charter-Attached (sözleşmeli) piyasa değeri kıyaslaması"
        right={
          <Pill tone={result.charterPremiumPvEur >= 0 ? 'ok' : 'warn'}>
            {t('ui.charterLabel')} {result.charterPremiumPvEur >= 0 ? 'primi' : 'iskontosu'} {fmtPct(Math.abs(result.premiumPct), 1)}
          </Pill>
        }
      >
        <Note>{SP_VALUATION_NOTE_TR}</Note>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="Yeni inşa eşdeğeri (€)" value={newbuildEqEur} min={500000} step={250000} onChange={setNewbuildEqEur} />
          <NumberField label="Gemi yaşı (yıl)" value={vesselAge} min={0} max={50} onChange={setVesselAge} />
          <NumberField label="Ekonomik ömür (yıl)" value={economicLife} min={15} max={50} onChange={setEconomicLife} />
          <NumberField label="Hafif gemi (LDT)" value={ldtTons} min={50} step={10} onChange={setLdtTons} />
          <NumberField label="Hurda (€/LDT)" value={scrapEurPerLdt} min={100} step={20} onChange={setScrapEurPerLdt} />
          <NumberField label="İskonto oranı (%)" value={discountRatePct} min={2} max={25} step={0.5} onChange={setDiscountRatePct} />
        </div>
        <SliderField
          label="Piyasa döngüsü çarpanı"
          value={marketCycle}
          min={0.75}
          max={1.25}
          step={0.05}
          format={(x) => `${fmtNum(x, 2)}×`}
          onChange={setMarketCycle}
        />
        <SliderField
          label="Kalan charter süresi"
          value={remCharterYears}
          min={0}
          max={10}
          step={0.5}
          unit="yıl"
          onChange={setRemCharterYears}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField label="Sözleşme günlük (€/gün)" value={contractDailyEur} min={0} step={200} onChange={setContractDailyEur} />
          <NumberField label="Piyasa günlük (€/gün)" value={marketDailyEur} min={0} step={200} onChange={setMarketDailyEur} />
        </div>
      </Section>

      <Section title={t('ui.valuationOutputTitle')}>
        <div aria-live="polite" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Charter-Free (boş değer)', value: fmtEur(result.charterFreeValueEur) },
              {
                labelTr: 'Charter-Attached (sözleşmeli)',
                value: fmtEur(result.charterAttachedValueEur),
                sub: `Fark: ${fmtSignedEur(result.charterPremiumPvEur)}`,
              },
              { labelTr: 'Hurda (demolition) tabanı', value: fmtEur(result.scrapValueEur) },
              {
                labelTr: 'Charter sonu tahmini boş değer',
                value: fmtEur(result.charterFreeAtExpiryEur),
                sub: `${remCharterYears} yıl sonra`,
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={valEvidence} />
        </div>
      </Section>
    </ScreenRoot>
  );
};
