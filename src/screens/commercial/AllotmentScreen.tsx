import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  ScreenRoot,
  Section,
  Segmented,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
} from '../../ui/primitives';
import {
  ALLOTMENT_DEMAND_CV,
  computeAllotment,
  type AllotmentResult,
  type AllotmentRow,
  type ReleaseDays,
} from '../../engines/commercial/allotment';
import { calcProv, commercialBaseFrom, stripChannelNo } from './shared';

export function allotmentEvidence(row: AllotmentRow, result: AllotmentResult): CalcEvidence {
  return {
    titleTr: `${row.nameTr} — kontenjan hesabı`,
    formulaTr:
      'Kritik oran = Net bilet geliri ÷ (Net bilet geliri + Boş kalma maliyeti) · Kontenjan = Ortalama talep + Sapma × Φ⁻¹(kritik oran)',
    inputs: [
      { labelTr: 'Ortalama talep', value: Number(row.demandMean.toFixed(1)), unit: 'koltuk' },
      { labelTr: 'Talep değişkenliği', value: ALLOTMENT_DEMAND_CV },
      { labelTr: 'Net bilet geliri', value: row.netYieldEur, unit: '€' },
      { labelTr: 'Yeniden satılma olasılığı', value: Math.round(row.resaleProbability * 100), unit: '%' },
      { labelTr: 'Komisyon', value: row.commissionPct, unit: '%' },
    ],
    steps: [
      { labelTr: 'Boş kalma maliyeti', expression: '(1 − olasılık) × ağırlıklı net gelir', value: fmtEur(row.overageCostEur) },
      { labelTr: 'Kritik oran', expression: 'Net ÷ (Net + maliyet)', value: fmtNum(row.criticalRatio, 3) },
      { labelTr: 'Kısıtsız kontenjan', expression: 'yukarı yuvarlanır', value: `${fmtInt(row.unconstrainedQuota)} koltuk` },
      { labelTr: 'Kapasite sonrası öneri', expression: `${fmtInt(result.capacity)} koltuk üst sınır`, value: `${fmtInt(row.recommendedQuota)} koltuk` },
    ],
    resultLabelTr: 'Uygulanan kontenjan',
    resultValue: `${fmtInt(row.quota)} koltuk (T-${result.releaseDays} gün: ${fmtInt(row.released)} geri döner)`,
    basisTr:
      'Gazete satıcısı (newsvendor) kuralı; yeniden satış olasılığı, rezervasyon eğrisi ve gelmeme oranları CAELUS referans varsayımıdır.',
  };
}

export const AllotmentScreen: React.FC = () => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx);
  const [release, setRelease] = useState<ReleaseDays>(7);
  const [manual, setManual] = useState<Record<string, string>>({});

  const channels = useMemo(
    () =>
      ctx.commercial.channels.map((c) => ({
        id: c.id,
        nameTr: stripChannelNo(c.channelNameTr),
        sharePct: c.sharePct,
        commissionPct: c.commissionAndFeePct,
        fareMultiplier: c.fareMultiplier,
      })),
    [ctx.commercial.channels]
  );

  const manualQuota = useMemo(() => {
    const out: Record<string, number | undefined> = {};
    for (const [k, v] of Object.entries(manual)) {
      if (v !== '' && Number.isFinite(Number(v))) out[k] = Number(v);
    }
    return out;
  }, [manual]);

  const r = useMemo(
    () =>
      computeAllotment({
        capacity: base.paxCapacity,
        expectedLoadFactorPct: base.loadPct,
        baseFareEur: base.fareEur,
        channels,
        releaseDays: release,
        manualQuota,
      }),
    [base.paxCapacity, base.loadPct, base.fareEur, channels, release, manualQuota]
  );
  const prov = calcProv(ctx, 'CAELUS kontenjan hesabı (newsvendor)');
  const resultEvidence: CalcEvidence = {
    titleTr: 'Toplam kontenjan ve kapasite kontrolü',
    formulaTr: 'Toplam kontenjan = Σ kanal kontenjanı · Uyarı: toplam > gemi kapasitesi',
    inputs: [
      { labelTr: 'Gemi kapasitesi', value: r.capacity, unit: 'koltuk' },
      { labelTr: 'Serbest bırakma', value: `Sefere ${r.releaseDays} gün kala` },
      { labelTr: 'Beklenen doluluk', value: base.loadPct, unit: '%' },
    ],
    resultLabelTr: 'Toplam kontenjan',
    resultValue: `${fmtInt(r.totalQuota)} / ${fmtInt(r.capacity)} koltuk`,
    basisTr: 'Önerilen toplam, kapasiteyi aşmayacak şekilde net geliri yüksek kanaldan başlayarak dağıtılır.',
  };

  return (
    <ScreenRoot testId="screen-allotment">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section
        title={t('screens.allotment.title')}
        subtitle="Her satış kanalına sefer başına ayrılacak koltuk. Kanallar CAELUS 6 kanal modelindendir."
      >
        <Segmented<string>
          label="Serbest bırakma zamanı"
          value={String(release)}
          options={[
            { value: '14', labelTr: 'T-14 gün' },
            { value: '7', labelTr: 'T-7 gün' },
            { value: '3', labelTr: 'T-3 gün' },
          ]}
          onChange={(v) => setRelease(Number(v) as ReleaseDays)}
        />
        <Note>
          {t('screens.allotment.releaseNote')}
        </Note>
      </Section>

      <div aria-live="polite" data-testid="allotment-result" className="cx-stack-sm">
        {r.violation ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.allotment.capacityViolationTitle')}</strong>{' '}
            {t('screens.allotment.capacityViolationBody', {
              total: fmtInt(r.totalQuota),
              cap: fmtInt(r.capacity),
              excess: fmtInt(r.overBySeats),
            })}
          </div>
        ) : (
          <div className="cm-alert ok">
            <strong>{t('screens.allotment.capacityOkTitle')}</strong>{' '}
            {t('screens.allotment.capacityOkBody', {
              total: fmtInt(r.totalQuota),
              cap: fmtInt(r.capacity),
            })}
          </div>
        )}
        <Kpis
          items={[
            { labelTr: 'Toplam kontenjan', value: fmtInt(r.totalQuota), sub: `Kapasite ${fmtInt(r.capacity)}` },
            { labelTr: `T-${r.releaseDays} geri dönen`, value: fmtInt(r.totalReleased), sub: 'koltuk' },
            { labelTr: 'Gelmeme (tahmini)', value: fmtNum(r.totalNoShowSeats, 1), sub: 'koltuk' },
            { labelTr: 'Ağırlıklı net bilet', value: fmtEur(r.weightedNetYieldEur) },
          ]}
        />
        <FreshnessBadge provenance={prov} evidence={resultEvidence} />
      </div>

      <Section title={t('screens.allotment.channelsTitle')} subtitle="Kutuya sayı yazarsanız öneri yerine sizin değeriniz kullanılır.">
        <DataTable
          testId="allotment-table"
          rows={r.rows}
          rowKey={(x) => x.id}
          rowProvenance={() => prov}
          rowEvidence={(x) => allotmentEvidence(x, r)}
          columns={[
            {
              key: 'n',
              headerTr: 'Kanal',
              widthPct: 36,
              render: (x) => (
                <>
                  {x.nameTr}
                  <span className="cm-sub-line">
                    {t('screens.allotment.recommendationPrefix')} {fmtInt(x.recommendedQuota)} · {t('screens.allotment.commissionMeta')} {fmtPct(x.commissionPct)}
                  </span>
                </>
              ),
            },
            {
              key: 'q',
              headerTr: 'Kontenjan',
              numeric: true,
              widthPct: 24,
              render: (x) => (
                <input
                  className="cm-qty cx-num"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`${x.nameTr} kontenjanı`}
                  placeholder={String(x.recommendedQuota)}
                  value={manual[x.id] ?? ''}
                  onChange={(e) => setManual((m) => ({ ...m, [x.id]: e.target.value }))}
                />
              ),
            },
            { key: 'r', headerTr: 'Geri dönen', numeric: true, widthPct: 20, render: (x) => fmtNum(x.released, 1) },
            { key: 's', headerTr: 'Gelmeme', numeric: true, widthPct: 20, render: (x) => `${fmtNum(x.noShowSeats, 1)}` },
          ]}
        />
        <button type="button" className="cx-btn" onClick={() => setManual({})} disabled={Object.keys(manual).length === 0}>
          {t('screens.allotment.resetButton')}
        </button>
      </Section>
    </ScreenRoot>
  );
};
