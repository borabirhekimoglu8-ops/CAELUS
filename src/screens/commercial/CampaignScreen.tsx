import React, { useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useFinding } from '../finding';
import { SALES_FINDINGS } from '../salesFindings';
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
} from '../../ui/primitives';
import {
  CAMPAIGN_TYPES,
  getCampaignType,
  simulateCampaign,
  type CampaignResult,
  type CampaignTypeId,
} from '../../engines/commercial/campaign';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  fmtLocaleSignedEur,
  localizeCampaignType,
} from '../screenLocale';
import { calcProv, commercialBaseFrom } from './shared';

interface Line {
  key: string;
  labelTr: string;
  pax?: number;
  eur: number;
  evidence: CalcEvidence;
}

export function campaignLines(
  r: CampaignResult,
  fareEur: number,
  costPerPax: number,
  locale?: CaelusLocale
): Line[] {
  const d = r.discountPct / 100;
  const paxUnit = pickLocaleText({ tr: 'kişi', en: 'pax', el: 'επιβ.', fr: 'pax' }, locale);
  return [
    {
      key: 'gain',
      labelTr: pickLocaleText({ tr: 'Ek yolcu geliri', en: 'Incremental pax revenue' }, locale),
      pax: r.additionalPax,
      eur: r.gainFromAdditionalEur,
      evidence: {
        titleTr: pickLocaleText({ tr: 'Ek yolcu geliri', en: 'Incremental pax revenue' }, locale),
        formulaTr: pickLocaleText(
          {
            tr: 'Ek yolcu = Hak sahibi × Erişim × ((1 − İndirim)^(−Esneklik) − 1) · Gelir = Ek yolcu × İndirimli bilet',
            en: 'Incremental pax = Eligible × Reach × ((1 − Discount)^(−Elasticity) − 1) · Revenue = Incremental pax × Discounted fare',
          },
          locale
        ),
        inputs: [
          {
            labelTr: pickLocaleText({ tr: 'Hak sahibi yolcu', en: 'Eligible passengers' }, locale),
            value: Math.round(r.eligiblePax),
            unit: paxUnit,
          },
          {
            labelTr: pickLocaleText({ tr: 'İndirim', en: 'Discount' }, locale),
            value: r.discountPct,
            unit: '%',
          },
          {
            labelTr: pickLocaleText({ tr: 'Esneklik', en: 'Elasticity' }, locale),
            value: r.elasticity,
          },
          {
            labelTr: pickLocaleText({ tr: 'İndirimli bilet', en: 'Discounted fare' }, locale),
            value: Number(r.discountedFareEur.toFixed(2)),
            unit: '€',
          },
        ],
        steps: [
          {
            labelTr: pickLocaleText({ tr: 'Ek yolcu', en: 'Incremental pax' }, locale),
            expression: pickLocaleText(
              { tr: 'Boş koltukla sınırlı', en: 'Capped by remaining seats' },
              locale
            ),
            value: `${fmtLocaleNum(r.additionalPax, 1, locale)} ${paxUnit}`,
          },
        ],
        resultLabelTr: pickLocaleText(
          { tr: 'Ek yolcu geliri', en: 'Incremental pax revenue' },
          locale
        ),
        resultValue: fmtLocaleEur(r.gainFromAdditionalEur, locale),
        basisTr: pickLocaleText(
          {
            tr: 'Kampanya tipi katsayıları CAELUS referans varsayımıdır.',
            en: 'Campaign type claim/reach factors are CAELUS reference assumptions.',
          },
          locale
        ),
      },
    },
    {
      key: 'loss',
      labelTr: pickLocaleText({ tr: 'Kanibalizasyon kaybı', en: 'Cannibalization loss' }, locale),
      pax: r.cannibalPax,
      eur: -r.lossFromCannibalEur,
      evidence: {
        titleTr: pickLocaleText({ tr: 'Kanibalizasyon kaybı', en: 'Cannibalization loss' }, locale),
        formulaTr: pickLocaleText(
          {
            tr: 'Kayıp = Zaten yolcu olan hak sahipleri × Talep eden oran × (Taban bilet − İndirimli bilet)',
            en: 'Loss = Existing eligible pax × Claim rate × (Base fare − Discounted fare)',
          },
          locale
        ),
        inputs: [
          {
            labelTr: pickLocaleText({ tr: 'Hak sahibi yolcu', en: 'Eligible passengers' }, locale),
            value: Math.round(r.eligiblePax),
            unit: paxUnit,
          },
          {
            labelTr: pickLocaleText({ tr: 'Talep eden oran', en: 'Claim rate' }, locale),
            value: Math.round(r.type.claimRate * 100),
            unit: '%',
          },
          {
            labelTr: pickLocaleText({ tr: 'Taban bilet', en: 'Base fare' }, locale),
            value: fareEur,
            unit: '€',
          },
          {
            labelTr: pickLocaleText({ tr: 'İndirim', en: 'Discount' }, locale),
            value: Number((fareEur * d).toFixed(2)),
            unit: '€',
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Kayıp', en: 'Loss' }, locale),
        resultValue: fmtLocaleSignedEur(-r.lossFromCannibalEur, locale),
        basisTr: pickLocaleText(
          {
            tr: 'Zaten yolcu olacaklardan indirimi kullananlar kadar gelir kaybı.',
            en: 'Revenue dilution from existing passengers claiming the promotional discount.',
          },
          locale
        ),
      },
    },
    {
      key: 'net',
      labelTr: pickLocaleText({ tr: 'Net gelir etkisi', en: 'Net revenue impact' }, locale),
      eur: r.netRevenueEffectEur,
      evidence: {
        titleTr: pickLocaleText({ tr: 'Net gelir etkisi', en: 'Net revenue impact' }, locale),
        formulaTr: pickLocaleText(
          {
            tr: 'Net gelir etkisi = Ek yolcu geliri − Kanibalizasyon kaybı',
            en: 'Net revenue impact = Incremental pax revenue − Cannibalization loss',
          },
          locale
        ),
        inputs: [
          {
            labelTr: pickLocaleText({ tr: 'Ek yolcu geliri', en: 'Incremental pax revenue' }, locale),
            value: fmtLocaleEur(r.gainFromAdditionalEur, locale),
          },
          {
            labelTr: pickLocaleText({ tr: 'Kanibalizasyon kaybı', en: 'Cannibalization loss' }, locale),
            value: fmtLocaleEur(r.lossFromCannibalEur, locale),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Net gelir etkisi', en: 'Net revenue impact' }, locale),
        resultValue: fmtLocaleSignedEur(r.netRevenueEffectEur, locale),
      },
    },
    {
      key: 'cost',
      labelTr: pickLocaleText({ tr: 'Değişken maliyet', en: 'Variable cost' }, locale),
      eur: -r.variableCostEur,
      evidence: {
        titleTr: pickLocaleText({ tr: 'Ek yolcu maliyeti', en: 'Incremental pax cost' }, locale),
        formulaTr: pickLocaleText(
          {
            tr: 'Maliyet = Ek yolcu × Yolcu başına değişken maliyet',
            en: 'Cost = Incremental pax × Variable cost per passenger',
          },
          locale
        ),
        inputs: [
          {
            labelTr: pickLocaleText({ tr: 'Ek yolcu', en: 'Incremental pax' }, locale),
            value: Number(r.additionalPax.toFixed(1)),
            unit: paxUnit,
          },
          {
            labelTr: pickLocaleText({ tr: 'Yolcu başına maliyet', en: 'Cost per passenger' }, locale),
            value: costPerPax,
            unit: '€',
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Değişken maliyet', en: 'Variable cost' }, locale),
        resultValue: fmtLocaleSignedEur(-r.variableCostEur, locale),
      },
    },
    {
      key: 'margin',
      labelTr: pickLocaleText({ tr: 'Marj etkisi', en: 'Margin impact' }, locale),
      eur: r.marginEffectEur,
      evidence: {
        titleTr: pickLocaleText({ tr: 'Marj etkisi', en: 'Margin impact' }, locale),
        formulaTr: pickLocaleText(
          {
            tr: 'Marj etkisi = Net gelir etkisi − Değişken maliyet',
            en: 'Margin impact = Net revenue impact − Variable cost',
          },
          locale
        ),
        inputs: [
          {
            labelTr: pickLocaleText({ tr: 'Net gelir etkisi', en: 'Net revenue impact' }, locale),
            value: fmtLocaleSignedEur(r.netRevenueEffectEur, locale),
          },
          {
            labelTr: pickLocaleText({ tr: 'Değişken maliyet', en: 'Variable cost' }, locale),
            value: fmtLocaleEur(r.variableCostEur, locale),
          },
        ],
        resultLabelTr: pickLocaleText({ tr: 'Marj etkisi', en: 'Margin impact' }, locale),
        resultValue: fmtLocaleSignedEur(r.marginEffectEur, locale),
        basisTr:
          r.breakEvenDiscountPct === null
            ? pickLocaleText(
                {
                  tr: 'Bu varsayımlarda hiçbir indirim kâr bırakmıyor.',
                  en: 'Under these assumptions, no discount level is margin-positive.',
                },
                locale
              )
            : pickLocaleText(
                {
                  tr: `Başa-baş indirim: ${fmtLocalePct(r.breakEvenDiscountPct, 1, 'tr')}`,
                  en: `Break-even discount: ${fmtLocalePct(r.breakEvenDiscountPct, 1, 'en')}`,
                },
                locale
              ),
      },
    },
  ];
}

export const CampaignScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx, locale);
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
  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'CAELUS kampanya simülasyonu (esneklik ve kanibalizasyon)',
        en: 'CAELUS campaign simulation (elasticity & cannibalization)',
      },
      locale
    )
  );
  const lines = campaignLines(r, base.fareEur, cost, locale);
  const specLoc = localizeCampaignType(typeId, locale);
  const say = SALES_FINDINGS[locale].campaign;
  useFinding({
    title: (r.marginEffectEur >= 0 ? say.gains : say.loses)(fmtLocaleEur(Math.abs(r.marginEffectEur), locale)),
    lead: say.who(fmtLocaleInt(r.additionalPax, locale), fmtLocaleInt(r.cannibalPax, locale)),
  });

  return (
    <ScreenRoot testId="screen-campaign">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section
        title={t('screens.campaign.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Sefer başına etki — taban bilet ve doluluk üst ekrandaki varsayımlardan gelir.',
            en: 'Per-sailing impact — base fare and load factor follow active corridor parameters.',
          },
          locale
        )}
      >
        <SelectField
          label={pickLocaleText({ tr: 'Kampanya tipi', en: 'Campaign type' }, locale)}
          value={typeId}
          options={CAMPAIGN_TYPES.map((ct) => ({
            value: ct.id,
            labelTr: localizeCampaignType(ct.id, locale).name,
          }))}
          onChange={onType}
        />
        <Note>{specLoc.description}</Note>
        <SliderField
          label={pickLocaleText({ tr: 'İndirim', en: 'Discount' }, locale)}
          value={discount}
          min={0}
          max={60}
          step={1}
          format={(v) => fmtLocalePct(v, 0, locale)}
          onChange={setDiscount}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Hedef segment payı', en: 'Target segment share' }, locale)}
          value={share}
          min={0}
          max={100}
          step={1}
          format={(v) => fmtLocalePct(v, 0, locale)}
          onChange={setShare}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Fiyat esnekliği (ek talep)', en: 'Price elasticity (incremental demand)' },
            locale
          )}
          value={elasticity}
          min={0}
          max={3}
          step={0.1}
          format={(v) => fmtLocaleNum(v, 1, locale)}
          onChange={setElasticity}
        />
        <NumberField
          label={pickLocaleText(
            { tr: 'Ek yolcu başına değişken maliyet (€)', en: 'Variable cost per incremental pax (€)' },
            locale
          )}
          value={cost}
          min={0}
          step={0.5}
          onChange={setCost}
        />
      </Section>

      <div aria-live="polite" data-testid="campaign-result" className="cx-stack-sm">
        {r.losesMoney ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.campaign.lossTitle')}</strong>{' '}
            {t('screens.campaign.lossBody', { amount: fmtLocaleEur(-r.marginEffectEur, locale) })}
            {r.breakEvenDiscountPct !== null
              ? pickLocaleText(
                  {
                    tr: ` Marjı koruyan en yüksek indirim yaklaşık ${fmtLocalePct(r.breakEvenDiscountPct, 1, 'tr')}.`,
                    en: ` Maximum margin-preserving discount is approximately ${fmtLocalePct(r.breakEvenDiscountPct, 1, 'en')}.`,
                  },
                  locale
                )
              : pickLocaleText(
                  {
                    tr: ' Bu varsayımlarda hiçbir indirim marjı korumuyor.',
                    en: ' No discount preserves margin under these assumptions.',
                  },
                  locale
                )}
          </div>
        ) : r.discountPct > 0 ? (
          <div className="cm-alert ok">
            <strong>{t('screens.campaign.profitTitle')}</strong>{' '}
            {t('screens.campaign.profitBody', {
              amount: fmtLocaleSignedEur(r.marginEffectEur, locale),
              breakeven:
                r.breakEvenDiscountPct === null
                  ? '—'
                  : fmtLocalePct(r.breakEvenDiscountPct, 1, locale),
            })}
          </div>
        ) : (
          <div className="cm-alert info">{t('screens.campaign.zeroDiscountNote')}</div>
        )}
        {r.capacityLimited ? (
          <div className="cm-alert warn">
            <strong>{t('screens.campaign.capTitle')}</strong>{' '}
            {t('screens.campaign.capBody', { occupancy: fmtLocalePct(r.loadAfterPct, 1, locale) })}
          </div>
        ) : null}
        <Kpis
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Net gelir etkisi', en: 'Net revenue impact' }, locale),
              value: fmtLocaleSignedEur(r.netRevenueEffectEur, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Marj etkisi', en: 'Margin impact' }, locale),
              value: fmtLocaleSignedEur(r.marginEffectEur, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Ek yolcu', en: 'Incremental pax' }, locale),
              value: fmtLocaleNum(r.additionalPax, 1, locale),
              sub: pickLocaleText(
                {
                  tr: `Doluluk ${fmtLocalePct(r.loadAfterPct, 1, 'tr')}`,
                  en: `Load ${fmtLocalePct(r.loadAfterPct, 1, 'en')}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Başa-baş indirim', en: 'Break-even discount' }, locale),
              value:
                r.breakEvenDiscountPct === null
                  ? pickLocaleText({ tr: 'Yok', en: 'None', el: 'Κανένα', fr: 'Aucun' }, locale)
                  : fmtLocalePct(r.breakEvenDiscountPct, 1, locale),
            },
          ]}
        />
      </div>

      <Section
        title={t('screens.campaign.breakdownTitle')}
        subtitle={pickLocaleText(
          {
            tr: `İndirimli bilet ${fmtLocaleEur(r.discountedFareEur, 'tr')} · hak sahibi ${fmtLocaleInt(r.eligiblePax, 'tr')} yolcu`,
            en: `Discounted fare ${fmtLocaleEur(r.discountedFareEur, 'en')} · eligible ${fmtLocaleInt(r.eligiblePax, 'en')} pax`,
          },
          locale
        )}
      >
        <DataTable
          testId="campaign-table"
          rows={lines}
          rowKey={(l) => l.key}
          rowProvenance={() => prov}
          rowEvidence={(l) => l.evidence}
          columns={[
            {
              key: 'l',
              headerTr: pickLocaleText({ tr: 'Kalem', en: 'Line item' }, locale),
              widthPct: 44,
              render: (l) => l.labelTr,
            },
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Yolcu', en: 'Pax' }, locale),
              numeric: true,
              widthPct: 20,
              render: (l) => (l.pax === undefined ? '—' : fmtLocaleNum(l.pax, 1, locale)),
            },
            {
              key: 'e',
              headerTr: pickLocaleText({ tr: 'Tutar', en: 'Amount' }, locale),
              numeric: true,
              widthPct: 36,
              render: (l) => fmtLocaleSignedEur(l.eur, locale),
            },
          ]}
        />
      </Section>
    </ScreenRoot>
  );
};
