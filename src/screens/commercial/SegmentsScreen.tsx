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
  FreshnessBadge,
  ScreenRoot,
  Section,
} from '../../ui/primitives';
import {
  SEGMENTS,
  computeSegments,
  defaultSegmentWeights,
  type SegmentRow,
  type SegmentsResult,
} from '../../engines/commercial/segments';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  localizeMonthAbbrevString,
  localizeSalesChannel,
  localizeSegmentName,
  localizeSegmentReferenceNote,
} from '../screenLocale';
import { calcProv, stripChannelNo } from './shared';

export function segmentEvidence(
  row: SegmentRow,
  res: SegmentsResult,
  weightSum: number,
  channelName: string,
  locale?: CaelusLocale
): CalcEvidence {
  const segName = localizeSegmentName(row.id, locale);
  const paxUnit = pickLocaleText({ tr: 'kişi', en: 'pax', el: 'επιβ.', fr: 'pax' }, locale);
  return {
    titleTr: pickLocaleText(
      { tr: `${segName} — segment hesabı`, en: `${segName} — segment calculation` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Pay = Ağırlık ÷ Σ ağırlık × 100 · Yolcu = Toplam yıllık yolcu × Pay · Gelir = Yolcu × Ödenen bilet',
        en: 'Share = Weight ÷ Σ weight × 100 · Pax = Total annual pax × Share · Revenue = Pax × Paid fare',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Ağırlık', en: 'Weight' }, locale), value: row.weight },
      { labelTr: pickLocaleText({ tr: 'Ağırlıkların toplamı', en: 'Sum of weights' }, locale), value: weightSum },
      {
        labelTr: pickLocaleText({ tr: 'Toplam yıllık yolcu', en: 'Total annual passengers' }, locale),
        value: res.totalPassengers,
        unit: paxUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Ortalama bilet', en: 'Average fare' }, locale),
        value: Number(res.avgFareEur.toFixed(2)),
        unit: '€',
      },
      {
        labelTr: pickLocaleText({ tr: 'Tercih edilen kanal', en: 'Preferred channel' }, locale),
        value: channelName,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Normalize pay', en: 'Normalized share' }, locale),
        expression: pickLocaleText(
          { tr: 'toplam %100,0', en: 'sum = 100.0%' },
          locale
        ),
        value: fmtLocalePct(row.sharePct, 1, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Ödenen bilet', en: 'Paid fare' }, locale),
        expression: pickLocaleText(
          { tr: 'ortalama bilet × segment katsayısı', en: 'average fare × segment factor' },
          locale
        ),
        value: fmtLocaleEur(row.paidFareEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Ödeme istekliliği', en: 'Willingness to pay' }, locale),
        expression: pickLocaleText(
          { tr: 'ortalama bilet × istek katsayısı', en: 'average fare × WTP factor' },
          locale
        ),
        value: fmtLocaleEur(row.wtpEur, locale),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Segment geliri', en: 'Segment revenue' }, locale),
    resultValue: `${fmtLocaleInt(row.passengers, locale)} × ${fmtLocaleNum(row.paidFareEur, 2, locale)} € = ${fmtLocaleEur(
      row.revenueEur,
      locale
    )}`,
    basisTr: localizeSegmentReferenceNote(locale),
  };
}

export const SegmentsScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const [weights, setWeights] = useState<Record<string, number>>(() => ({
    ...defaultSegmentWeights(),
  }));
  const total = ctx.commercial.totalAnnualPassengers;
  const fare = ctx.params.avgTicketFareEur;
  const res = useMemo(
    () => computeSegments({ totalAnnualPassengers: total, avgFareEur: fare, weights }),
    [total, fare, weights]
  );
  const weightSum = SEGMENTS.reduce(
    (a, s) => a + Math.max(0, Number.isFinite(weights[s.id]) ? weights[s.id] : 0),
    0
  );
  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'CAELUS yolcu segment modeli (referans paylar)',
        en: 'CAELUS passenger segment model (reference shares)',
      },
      locale
    )
  );
  const channelName = (id: string) => {
    const c = ctx.commercial.channels.find((x) => x.id === id);
    return localizeSalesChannel(id, c ? stripChannelNo(c.channelNameTr) : id, locale);
  };
  const say = SALES_FINDINGS[locale].segments;
  const most = [...res.rows].sort((a, b) => b.revenueEur - a.revenueEur)[0];
  useFinding({
    title: say.most(localizeSegmentName(most.id, locale)),
    lead: say.share(fmtLocalePct((most.revenueEur / Math.max(1, res.revenueSumEur)) * 100, 0, locale)),
  });
  const paxUnit = pickLocaleText({ tr: 'kişi', en: 'pax', el: 'επιβ.', fr: 'pax' }, locale);
  const refNote = localizeSegmentReferenceNote(locale);
  const totalEvidence: CalcEvidence = {
    titleTr: pickLocaleText({ tr: 'Segment payları toplamı', en: 'Total segment shares' }, locale),
    formulaTr: pickLocaleText(
      {
        tr: 'Pay = Ağırlık ÷ Σ ağırlık × 100 (0,1 puan çözünürlükle en büyük kalan yöntemi) → toplam daima %100,0',
        en: 'Share = Weight ÷ Σ weight × 100 (largest-remainder rounding to 0.1 pt) → always sums to 100.0%',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText(
          { tr: 'Toplam yıllık yolcu (6 kanal modeli)', en: 'Total annual pax (6-channel model)' },
          locale
        ),
        value: total,
        unit: paxUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Ağırlıkların toplamı', en: 'Sum of weights' }, locale),
        value: weightSum,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Paylar toplamı', en: 'Total share' }, locale),
    resultValue: fmtLocalePct(res.sharePctSum, 1, locale),
    basisTr: refNote,
  };

  return (
    <ScreenRoot testId="screen-segments">
      <Section
        title={t('screens.segments.title')}
        subtitle={pickLocaleText(
          {
            tr: "Ağırlıkları değiştirin; paylar otomatik olarak %100'e normalize edilir.",
            en: 'Adjust weights; segment shares normalize automatically to 100%.',
          },
          locale
        )}
      >
        <div aria-live="polite" data-testid="segments-result" className="cx-stack-sm">
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'Yıllık yolcu', en: 'Annual passengers' }, locale),
                value: fmtLocaleInt(res.totalPassengers, locale),
                sub: pickLocaleText(
                  { tr: 'Satış kanalları modelinden', en: 'From 6-channel sales model' },
                  locale
                ),
              },
              {
                labelTr: pickLocaleText({ tr: 'Paylar toplamı', en: 'Share sum' }, locale),
                value: fmtLocalePct(res.sharePctSum, 1, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Segment geliri', en: 'Segment revenue' }, locale),
                value: fmtLocaleEur(res.revenueSumEur, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Ort. ödeme isteği', en: 'Avg. WTP' }, locale),
                value: fmtLocaleEur(res.avgWtpEur, locale),
              },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={totalEvidence} />
        </div>
        <Note>{refNote}</Note>
      </Section>

      <Section
        title={t('screens.segments.tableTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Ağırlık sütunundaki sayıları düzenleyebilirsiniz.',
            en: 'Edit values in the weight column to rebalance shares.',
          },
          locale
        )}
      >
        <DataTable
          testId="segments-table"
          rows={res.rows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={(r) =>
            segmentEvidence(r, res, weightSum, channelName(r.preferredChannelId), locale)
          }
          columns={[
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Segment', en: 'Segment' }, locale),
              widthPct: 38,
              render: (r) => (
                <>
                  {localizeSegmentName(r.id, locale)}
                  <span className="cm-sub-line">
                    {`${t('screens.segments.willingnessToPay')} ${fmtLocaleEur(r.wtpEur, locale)} · ${channelName(
                      r.preferredChannelId
                    )}`}
                  </span>
                  <span className="cm-sub-line">
                    {`${t('screens.segments.peakMonths')} ${localizeMonthAbbrevString(
                      r.peakMonthsTr,
                      locale
                    )}`}
                  </span>
                </>
              ),
            },
            {
              key: 'w',
              headerTr: pickLocaleText({ tr: 'Ağırlık', en: 'Weight' }, locale),
              numeric: true,
              widthPct: 18,
              render: (r) => (
                <input
                  className="cm-qty cx-num"
                  type="number"
                  min={0}
                  step={1}
                  aria-label={pickLocaleText(
                    {
                      tr: `${localizeSegmentName(r.id, 'tr')} ağırlığı`,
                      en: `${localizeSegmentName(r.id, 'en')} weight`,
                    },
                    locale
                  )}
                  value={Number.isFinite(weights[r.id]) ? weights[r.id] : ''}
                  onChange={(e) => setWeights((w) => ({ ...w, [r.id]: Number(e.target.value) }))}
                />
              ),
            },
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Pay', en: 'Share' }, locale),
              numeric: true,
              widthPct: 18,
              render: (r) => fmtLocalePct(r.sharePct, 1, locale),
            },
            {
              key: 'y',
              headerTr: pickLocaleText({ tr: 'Yolcu', en: 'Pax' }, locale),
              numeric: true,
              widthPct: 26,
              render: (r) => fmtLocaleInt(r.passengers, locale),
            },
          ]}
          footer={
            <tr>
              <td>{t('screens.segments.total')}</td>
              <td className="num">{fmtLocaleNum(weightSum, 0, locale)}</td>
              <td className="num">{fmtLocalePct(res.sharePctSum, 1, locale)}</td>
              <td className="num">{fmtLocaleInt(res.passengersSum, locale)}</td>
            </tr>
          }
        />
        <button
          type="button"
          className="cx-btn"
          onClick={() => setWeights({ ...defaultSegmentWeights() })}
        >
          {t('screens.segments.resetButton')}
        </button>
      </Section>
    </ScreenRoot>
  );
};
