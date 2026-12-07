import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  Kpis,
  Note,
  NumberField,
  ScreenRoot,
  Section,
  SelectField,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../../ui/primitives';
import {
  CAMPAIGN_TYPES,
  getCampaignType,
  simulateCampaign,
  type CampaignResult,
  type CampaignTypeId,
} from '../../engines/commercial/campaign';
import { calcProv, commercialBaseFrom } from './shared';

interface Line {
  key: string;
  labelTr: string;
  pax?: number;
  eur: number;
  evidence: CalcEvidence;
}

export function campaignLines(r: CampaignResult, fareEur: number, costPerPax: number): Line[] {
  const d = r.discountPct / 100;
  return [
    {
      key: 'gain',
      labelTr: 'Ek yolcu geliri',
      pax: r.additionalPax,
      eur: r.gainFromAdditionalEur,
      evidence: {
        titleTr: 'Ek yolcu geliri',
        formulaTr: 'Ek yolcu = Hak sahibi × Erişim × ((1 − İndirim)^(−Esneklik) − 1) · Gelir = Ek yolcu × İndirimli bilet',
        inputs: [
          { labelTr: 'Hak sahibi yolcu', value: Math.round(r.eligiblePax), unit: 'kişi' },
          { labelTr: 'İndirim', value: r.discountPct, unit: '%' },
          { labelTr: 'Esneklik', value: r.elasticity },
          { labelTr: 'İndirimli bilet', value: Number(r.discountedFareEur.toFixed(2)), unit: '€' },
        ],
        steps: [{ labelTr: 'Ek yolcu', expression: 'Boş koltukla sınırlı', value: `${fmtNum(r.additionalPax, 1)} kişi` }],
        resultLabelTr: 'Ek yolcu geliri',
        resultValue: fmtEur(r.gainFromAdditionalEur),
        basisTr: 'Kampanya tipi katsayıları CAELUS referans varsayımıdır.',
      },
    },
    {
      key: 'loss',
      labelTr: 'Kanibalizasyon kaybı',
      pax: r.cannibalPax,
      eur: -r.lossFromCannibalEur,
      evidence: {
        titleTr: 'Kanibalizasyon kaybı',
        formulaTr: 'Kayıp = Zaten yolcu olan hak sahipleri × Talep eden oran × (Taban bilet − İndirimli bilet)',
        inputs: [
          { labelTr: 'Hak sahibi yolcu', value: Math.round(r.eligiblePax), unit: 'kişi' },
          { labelTr: 'Talep eden oran', value: Math.round(r.type.claimRate * 100), unit: '%' },
          { labelTr: 'Taban bilet', value: fareEur, unit: '€' },
          { labelTr: 'İndirim', value: Number((fareEur * d).toFixed(2)), unit: '€' },
        ],
        resultLabelTr: 'Kayıp',
        resultValue: fmtSignedEur(-r.lossFromCannibalEur),
        basisTr: 'Zaten yolcu olacaklardan indirimi kullananlar kadar gelir kaybı.',
      },
    },
    {
      key: 'net',
      labelTr: 'Net gelir etkisi',
      eur: r.netRevenueEffectEur,
      evidence: {
        titleTr: 'Net gelir etkisi',
        formulaTr: 'Net gelir etkisi = Ek yolcu geliri − Kanibalizasyon kaybı',
        inputs: [
          { labelTr: 'Ek yolcu geliri', value: fmtEur(r.gainFromAdditionalEur) },
          { labelTr: 'Kanibalizasyon kaybı', value: fmtEur(r.lossFromCannibalEur) },
        ],
        resultLabelTr: 'Net gelir etkisi',
        resultValue: fmtSignedEur(r.netRevenueEffectEur),
      },
    },
    {
      key: 'cost',
      labelTr: 'Değişken maliyet',
      eur: -r.variableCostEur,
      evidence: {
        titleTr: 'Ek yolcu maliyeti',
        formulaTr: 'Maliyet = Ek yolcu × Yolcu başına değişken maliyet',
        inputs: [
          { labelTr: 'Ek yolcu', value: Number(r.additionalPax.toFixed(1)), unit: 'kişi' },
          { labelTr: 'Yolcu başına maliyet', value: costPerPax, unit: '€' },
        ],
        resultLabelTr: 'Değişken maliyet',
        resultValue: fmtSignedEur(-r.variableCostEur),
      },
    },
    {
      key: 'margin',
      labelTr: 'Marj etkisi',
      eur: r.marginEffectEur,
      evidence: {
        titleTr: 'Marj etkisi',
        formulaTr: 'Marj etkisi = Net gelir etkisi − Değişken maliyet',
        inputs: [
          { labelTr: 'Net gelir etkisi', value: fmtSignedEur(r.netRevenueEffectEur) },
          { labelTr: 'Değişken maliyet', value: fmtEur(r.variableCostEur) },
        ],
        resultLabelTr: 'Marj etkisi',
        resultValue: fmtSignedEur(r.marginEffectEur),
        basisTr:
          r.breakEvenDiscountPct === null
            ? 'Bu varsayımlarda hiçbir indirim kâr bırakmıyor.'
            : `Başa-baş indirim: %${fmtNum(r.breakEvenDiscountPct, 1)}`,
      },
    },
  ];
}

export const CampaignScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx);
  const [typeId, setTypeId] = useState<CampaignTypeId>('percent');
  const spec0 = getCampaignType('percent');
  const [discount, setDiscount] = useState(spec0.defaultDiscountPct);
  const [share, setShare] = useState(spec0.defaultSegmentSharePct);
  const [elasticity, setElasticity] = useState(1.1);
  const [cost, setCost] = useState(6);

  const onType = (v: string) => {
    const campaignType = getCampaignType(v as CampaignTypeId);
    setTypeId(campaignType.id);
    setDiscount(campaignType.defaultDiscountPct);
    setShare(campaignType.defaultSegmentSharePct);
  };

  const r = useMemo(
    () =>
      simulateCampaign({
        typeId,
        discountPct: discount,
        segmentSharePct: share,
        elasticity,
        capacity: base.paxCapacity,
        baseFareEur: base.fareEur,
        expectedLoadFactorPct: base.loadPct,
        variableCostPerPaxEur: cost,
      }),
    [typeId, discount, share, elasticity, base.paxCapacity, base.fareEur, base.loadPct, cost]
  );
  const prov = calcProv(ctx, 'CAELUS kampanya simülasyonu (esneklik ve kanibalizasyon)');
  const lines = campaignLines(r, base.fareEur, cost);
  const spec = getCampaignType(typeId);

  return (
    <ScreenRoot testId="screen-campaign">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section title={t('screens.campaign.title')} subtitle="Sefer başına etki — taban bilet ve doluluk üst ekrandaki varsayımlardan gelir.">
        <SelectField
          label="Kampanya tipi"
          value={typeId}
          options={CAMPAIGN_TYPES.map((ct) => ({ value: ct.id, labelTr: ct.nameTr }))}
          onChange={onType}
        />
        <Note>{spec.descriptionTr}</Note>
        <SliderField label="İndirim" value={discount} min={0} max={60} step={1} format={(v) => `%${fmtNum(v, 0)}`} onChange={setDiscount} />
        <SliderField
          label="Hedef segment payı"
          value={share}
          min={0}
          max={100}
          step={1}
          format={(v) => `%${fmtNum(v, 0)}`}
          onChange={setShare}
        />
        <SliderField label="Fiyat esnekliği (ek talep)" value={elasticity} min={0} max={3} step={0.1} format={(v) => fmtNum(v, 1)} onChange={setElasticity} />
        <NumberField label="Ek yolcu başına değişken maliyet (€)" value={cost} min={0} step={0.5} onChange={setCost} />
      </Section>

      <div aria-live="polite" data-testid="campaign-result" className="cx-stack-sm">
        {r.losesMoney ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.campaign.lossTitle')}</strong>{' '}
            {t('screens.campaign.lossBody', { amount: fmtEur(-r.marginEffectEur) })}
            {r.breakEvenDiscountPct !== null
              ? ` Marjı koruyan en yüksek indirim yaklaşık %${fmtNum(r.breakEvenDiscountPct, 1)}.`
              : ' Bu varsayımlarda hiçbir indirim marjı korumuyor.'}
          </div>
        ) : r.discountPct > 0 ? (
          <div className="cm-alert ok">
            <strong>{t('screens.campaign.profitTitle')}</strong>{' '}
            {t('screens.campaign.profitBody', {
              amount: fmtSignedEur(r.marginEffectEur),
              breakeven: r.breakEvenDiscountPct === null ? '—' : `%${fmtNum(r.breakEvenDiscountPct, 1)}`,
            })}
          </div>
        ) : (
          <div className="cm-alert info">{t('screens.campaign.zeroDiscountNote')}</div>
        )}
        {r.capacityLimited ? (
          <div className="cm-alert warn">
            <strong>{t('screens.campaign.capTitle')}</strong>{' '}
            {t('screens.campaign.capBody', { occupancy: fmtPct(r.loadAfterPct) })}
          </div>
        ) : null}
        <Kpis
          items={[
            { labelTr: 'Net gelir etkisi', value: fmtSignedEur(r.netRevenueEffectEur) },
            { labelTr: 'Marj etkisi', value: fmtSignedEur(r.marginEffectEur) },
            { labelTr: 'Ek yolcu', value: fmtNum(r.additionalPax, 1), sub: `Doluluk ${fmtPct(r.loadAfterPct)}` },
            {
              labelTr: 'Başa-baş indirim',
              value: r.breakEvenDiscountPct === null ? 'Yok' : `%${fmtNum(r.breakEvenDiscountPct, 1)}`,
            },
          ]}
        />
      </div>

      <Section title={t('screens.campaign.breakdownTitle')} subtitle={`İndirimli bilet ${fmtEur(r.discountedFareEur)} · hak sahibi ${fmtInt(r.eligiblePax)} yolcu`}>
        <DataTable
          testId="campaign-table"
          rows={lines}
          rowKey={(l) => l.key}
          rowProvenance={() => prov}
          rowEvidence={(l) => l.evidence}
          columns={[
            { key: 'l', headerTr: 'Kalem', widthPct: 44, render: (l) => l.labelTr },
            { key: 'p', headerTr: 'Yolcu', numeric: true, widthPct: 20, render: (l) => (l.pax === undefined ? '—' : fmtNum(l.pax, 1)) },
            { key: 'e', headerTr: 'Tutar', numeric: true, widthPct: 36, render: (l) => fmtSignedEur(l.eur) },
          ]}
        />
      </Section>
    </ScreenRoot>
  );
};
