import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  Kpis,
  Note,
  FreshnessBadge,
  ScreenRoot,
  Section,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
} from '../../ui/primitives';
import {
  SEGMENTS,
  SEGMENT_REFERENCE_NOTE_TR,
  computeSegments,
  defaultSegmentWeights,
  type SegmentRow,
  type SegmentsResult,
} from '../../engines/commercial/segments';
import { calcProv, stripChannelNo } from './shared';

export function segmentEvidence(row: SegmentRow, res: SegmentsResult, weightSum: number, channelName: string): CalcEvidence {
  return {
    titleTr: `${row.nameTr} — segment hesabı`,
    formulaTr: 'Pay = Ağırlık ÷ Σ ağırlık × 100 · Yolcu = Toplam yıllık yolcu × Pay · Gelir = Yolcu × Ödenen bilet',
    inputs: [
      { labelTr: 'Ağırlık', value: row.weight },
      { labelTr: 'Ağırlıkların toplamı', value: weightSum },
      { labelTr: 'Toplam yıllık yolcu', value: res.totalPassengers, unit: 'kişi' },
      { labelTr: 'Ortalama bilet', value: Number(res.avgFareEur.toFixed(2)), unit: '€' },
      { labelTr: 'Tercih edilen kanal', value: channelName },
    ],
    steps: [
      { labelTr: 'Normalize pay', expression: 'toplam %100,0', value: fmtPct(row.sharePct) },
      { labelTr: 'Ödenen bilet', expression: 'ortalama bilet × segment katsayısı', value: fmtEur(row.paidFareEur) },
      { labelTr: 'Ödeme istekliliği', expression: 'ortalama bilet × istek katsayısı', value: fmtEur(row.wtpEur) },
    ],
    resultLabelTr: 'Segment geliri',
    resultValue: `${fmtInt(row.passengers)} × ${fmtNum(row.paidFareEur, 2)} € = ${fmtEur(row.revenueEur)}`,
    basisTr: SEGMENT_REFERENCE_NOTE_TR,
  };
}

export const SegmentsScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const [weights, setWeights] = useState<Record<string, number>>(() => ({ ...defaultSegmentWeights() }));
  const total = ctx.commercial.totalAnnualPassengers;
  const fare = ctx.params.avgTicketFareEur;
  const res = useMemo(
    () => computeSegments({ totalAnnualPassengers: total, avgFareEur: fare, weights }),
    [total, fare, weights]
  );
  const weightSum = SEGMENTS.reduce((a, s) => a + Math.max(0, Number.isFinite(weights[s.id]) ? weights[s.id] : 0), 0);
  const prov = calcProv(ctx, 'CAELUS yolcu segment modeli (referans paylar)');
  const channelName = (id: string) => {
    const c = ctx.commercial.channels.find((x) => x.id === id);
    return c ? stripChannelNo(c.channelNameTr) : id;
  };
  const totalEvidence: CalcEvidence = {
    titleTr: 'Segment payları toplamı',
    formulaTr: 'Pay = Ağırlık ÷ Σ ağırlık × 100 (0,1 puan çözünürlükle en büyük kalan yöntemi) → toplam daima %100,0',
    inputs: [
      { labelTr: 'Toplam yıllık yolcu (6 kanal modeli)', value: total, unit: 'kişi' },
      { labelTr: 'Ağırlıkların toplamı', value: weightSum },
    ],
    resultLabelTr: 'Paylar toplamı',
    resultValue: fmtPct(res.sharePctSum),
    basisTr: SEGMENT_REFERENCE_NOTE_TR,
  };

  return (
    <ScreenRoot testId="screen-segments">
      <Section
        title={t('screens.segments.title')}
        subtitle="Ağırlıkları değiştirin; paylar otomatik olarak %100'e normalize edilir."
      >
        <div aria-live="polite" data-testid="segments-result" className="cx-stack-sm">
          <Kpis
            items={[
              { labelTr: 'Yıllık yolcu', value: fmtInt(res.totalPassengers), sub: 'Satış kanalları modelinden' },
              { labelTr: 'Paylar toplamı', value: fmtPct(res.sharePctSum) },
              { labelTr: 'Segment geliri', value: fmtEur(res.revenueSumEur) },
              { labelTr: 'Ort. ödeme isteği', value: fmtEur(res.avgWtpEur) },
            ]}
          />
          <FreshnessBadge provenance={prov} evidence={totalEvidence} />
        </div>
        <Note>{SEGMENT_REFERENCE_NOTE_TR}</Note>
      </Section>

      <Section title={t('screens.segments.tableTitle')} subtitle="Ağırlık sütunundaki sayıları düzenleyebilirsiniz.">
        <DataTable
          testId="segments-table"
          rows={res.rows}
          rowKey={(r) => r.id}
          rowProvenance={() => prov}
          rowEvidence={(r) => segmentEvidence(r, res, weightSum, channelName(r.preferredChannelId))}
          columns={[
            {
              key: 'n',
              headerTr: 'Segment',
              widthPct: 38,
              render: (r) => (
                <>
                  {r.nameTr}
                  <span className="cm-sub-line">
                    {t('screens.segments.willingnessToPay')} {fmtEur(r.wtpEur)} · {channelName(r.preferredChannelId)}
                  </span>
                  <span className="cm-sub-line">{t('screens.segments.peakMonths')} {r.peakMonthsTr}</span>
                </>
              ),
            },
            {
              key: 'w',
              headerTr: 'Ağırlık',
              numeric: true,
              widthPct: 18,
              render: (r) => (
                <input
                  className="cm-qty cx-num"
                  type="number"
                  min={0}
                  step={1}
                  aria-label={`${r.nameTr} ağırlığı`}
                  value={Number.isFinite(weights[r.id]) ? weights[r.id] : ''}
                  onChange={(e) => setWeights((w) => ({ ...w, [r.id]: Number(e.target.value) }))}
                />
              ),
            },
            { key: 'p', headerTr: 'Pay', numeric: true, widthPct: 18, render: (r) => fmtPct(r.sharePct) },
            { key: 'y', headerTr: 'Yolcu', numeric: true, widthPct: 26, render: (r) => fmtInt(r.passengers) },
          ]}
          footer={
            <tr>
              <td>{t('screens.segments.total')}</td>
              <td className="num">{fmtNum(weightSum, 0)}</td>
              <td className="num">{fmtPct(res.sharePctSum)}</td>
              <td className="num">{fmtInt(res.passengersSum)}</td>
            </tr>
          }
        />
        <button type="button" className="cx-btn" onClick={() => setWeights({ ...defaultSegmentWeights() })}>
          {t('screens.segments.resetButton')}
        </button>
      </Section>
    </ScreenRoot>
  );
};
