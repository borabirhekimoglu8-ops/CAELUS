import React, { useMemo, useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useFinding } from '../finding';
import { SALES_FINDINGS } from '../salesFindings';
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
} from '../../ui/primitives';
import {
  ALLOTMENT_DEMAND_CV,
  computeAllotment,
  type AllotmentResult,
  type AllotmentRow,
  type ReleaseDays,
} from '../../engines/commercial/allotment';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  localizeSalesChannel,
} from '../screenLocale';
import { calcProv, commercialBaseFrom, stripChannelNo } from './shared';

export function allotmentEvidence(
  row: AllotmentRow,
  result: AllotmentResult,
  locale?: CaelusLocale
): CalcEvidence {
  const chName = localizeSalesChannel(row.id, row.nameTr, locale);
  const seatUnit = pickLocaleText({ tr: 'koltuk', en: 'seats', el: 'θέσεις', fr: 'sièges' }, locale);
  return {
    titleTr: pickLocaleText(
      { tr: `${chName} — kontenjan hesabı`, en: `${chName} — allotment calculation` },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Kritik oran = Net bilet geliri ÷ (Net bilet geliri + Boş kalma maliyeti) · Kontenjan = Ortalama talep + Sapma × Φ⁻¹(kritik oran)',
        en: 'Critical ratio = Net yield ÷ (Net yield + Overage cost) · Allotment = Mean demand + StdDev × Φ⁻¹(critical ratio)',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Ortalama talep', en: 'Mean demand' }, locale),
        value: Number(row.demandMean.toFixed(1)),
        unit: seatUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Talep değişkenliği', en: 'Demand CV' }, locale),
        value: ALLOTMENT_DEMAND_CV,
      },
      {
        labelTr: pickLocaleText({ tr: 'Net bilet geliri', en: 'Net ticket yield' }, locale),
        value: row.netYieldEur,
        unit: '€',
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Yeniden satılma olasılığı', en: 'Resale probability' },
          locale
        ),
        value: Math.round(row.resaleProbability * 100),
        unit: '%',
      },
      {
        labelTr: pickLocaleText({ tr: 'Komisyon', en: 'Commission' }, locale),
        value: row.commissionPct,
        unit: '%',
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Boş kalma maliyeti', en: 'Overage cost' }, locale),
        expression: pickLocaleText(
          { tr: '(1 − olasılık) × ağırlıklı net gelir', en: '(1 − prob) × weighted net yield' },
          locale
        ),
        value: fmtLocaleEur(row.overageCostEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kritik oran', en: 'Critical ratio' }, locale),
        expression: pickLocaleText({ tr: 'Net ÷ (Net + maliyet)', en: 'Net ÷ (Net + overage)' }, locale),
        value: fmtLocaleNum(row.criticalRatio, 3, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kısıtsız kontenjan', en: 'Unconstrained quota' }, locale),
        expression: pickLocaleText({ tr: 'yukarı yuvarlanır', en: 'rounded up' }, locale),
        value: `${fmtLocaleInt(row.unconstrainedQuota, locale)} ${seatUnit}`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Kapasite sonrası öneri', en: 'Capacity-capped recommendation' },
          locale
        ),
        expression: pickLocaleText(
          {
            tr: `${fmtLocaleInt(result.capacity, locale)} koltuk üst sınır`,
            en: `${fmtLocaleInt(result.capacity, locale)} seat cap`,
          },
          locale
        ),
        value: `${fmtLocaleInt(row.recommendedQuota, locale)} ${seatUnit}`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Uygulanan kontenjan', en: 'Applied allotment' }, locale),
    resultValue: pickLocaleText(
      {
        tr: `${fmtLocaleInt(row.quota, locale)} koltuk (T-${result.releaseDays} gün: ${fmtLocaleInt(row.released, locale)} geri döner)`,
        en: `${fmtLocaleInt(row.quota, locale)} seats (T-${result.releaseDays}d: ${fmtLocaleInt(row.released, locale)} released)`,
      },
      locale
    ),
    basisTr: pickLocaleText(
      {
        tr: 'Gazete satıcısı (newsvendor) kuralı; yeniden satış olasılığı, rezervasyon eğrisi ve gelmeme oranları CAELUS referans varsayımıdır.',
        en: 'Newsvendor allocation rule; resale probabilities, booking curves, and no-show rates are CAELUS reference assumptions.',
      },
      locale
    ),
  };
}

export const AllotmentScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx, locale);
  const [release, setRelease] = useState<ReleaseDays>(7);
  const [manual, setManual] = useState<Record<string, string>>({});

  const channels = useMemo(
    () =>
      ctx.commercial.channels.map((c) => ({
        id: c.id,
        nameTr: localizeSalesChannel(c.id, stripChannelNo(c.channelNameTr), locale),
        sharePct: c.sharePct,
        commissionPct: c.commissionAndFeePct,
        fareMultiplier: c.fareMultiplier,
      })),
    [ctx.commercial.channels, locale]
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

  const say = SALES_FINDINGS[locale].allotment;
  const best = [...r.rows].sort((a, b) => b.netYieldEur - a.netYieldEur)[0];
  useFinding({
    title: r.violation ? say.over(fmtLocaleInt(r.overBySeats, locale)) : say.best(best.nameTr),
    lead: say.left(fmtLocaleEur(best.netYieldEur, locale), fmtLocaleEur(r.weightedNetYieldEur, locale)),
  });
  const seatUnit = pickLocaleText({ tr: 'koltuk', en: 'seats', el: 'θέσεις', fr: 'sièges' }, locale);
  const prov = calcProv(
    ctx,
    pickLocaleText(
      { tr: 'CAELUS kontenjan hesabı (newsvendor)', en: 'CAELUS allotment model (newsvendor)' },
      locale
    )
  );
  const resultEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      {
        tr: 'Toplam kontenjan ve kapasite kontrolü',
        en: 'Total allotment & capacity check',
      },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Toplam kontenjan = Σ kanal kontenjanı · Uyarı: toplam > gemi kapasitesi',
        en: 'Total allotment = Σ channel quotas · Alert when total > vessel capacity',
      },
      locale
    ),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Gemi kapasitesi', en: 'Vessel capacity' }, locale),
        value: r.capacity,
        unit: seatUnit,
      },
      {
        labelTr: pickLocaleText({ tr: 'Serbest bırakma', en: 'Release cutoff' }, locale),
        value: pickLocaleText(
          { tr: `Sefere ${r.releaseDays} gün kala`, en: `${r.releaseDays} days before sailing` },
          locale
        ),
      },
      {
        labelTr: pickLocaleText({ tr: 'Beklenen doluluk', en: 'Expected load' }, locale),
        value: base.loadPct,
        unit: '%',
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Toplam kontenjan', en: 'Total allotment' }, locale),
    resultValue: `${fmtLocaleInt(r.totalQuota, locale)} / ${fmtLocaleInt(r.capacity, locale)} ${seatUnit}`,
    basisTr: pickLocaleText(
      {
        tr: 'Önerilen toplam, kapasiteyi aşmayacak şekilde net geliri yüksek kanaldan başlayarak dağıtılır.',
        en: 'Recommended quotas are allocated highest net yield first without exceeding vessel capacity.',
      },
      locale
    ),
  };

  return (
    <ScreenRoot testId="screen-allotment">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section
        title={t('screens.allotment.title')}
        subtitle={pickLocaleText(
          {
            tr: 'Her satış kanalına sefer başına ayrılacak koltuk. Kanallar CAELUS 6 kanal modelindendir.',
            en: 'Seats allocated per sailing by sales channel from the CAELUS 6-channel model.',
          },
          locale
        )}
      >
        <Segmented<string>
          label={pickLocaleText({ tr: 'Serbest bırakma zamanı', en: 'Release timing' }, locale)}
          value={String(release)}
          options={[
            { value: '14', labelTr: pickLocaleText({ tr: 'T-14 gün', en: 'T-14 days' }, locale) },
            { value: '7', labelTr: pickLocaleText({ tr: 'T-7 gün', en: 'T-7 days' }, locale) },
            { value: '3', labelTr: pickLocaleText({ tr: 'T-3 gün', en: 'T-3 days' }, locale) },
          ]}
          onChange={(v) => setRelease(Number(v) as ReleaseDays)}
        />
        <Note>{t('screens.allotment.releaseNote')}</Note>
      </Section>

      <div aria-live="polite" data-testid="allotment-result" className="cx-stack-sm">
        {r.violation ? (
          <div className="cm-alert risk" role="alert">
            <strong>{t('screens.allotment.capacityViolationTitle')}</strong>{' '}
            {t('screens.allotment.capacityViolationBody', {
              total: fmtLocaleInt(r.totalQuota, locale),
              cap: fmtLocaleInt(r.capacity, locale),
              excess: fmtLocaleInt(r.overBySeats, locale),
            })}
          </div>
        ) : (
          <div className="cm-alert ok">
            <strong>{t('screens.allotment.capacityOkTitle')}</strong>{' '}
            {t('screens.allotment.capacityOkBody', {
              total: fmtLocaleInt(r.totalQuota, locale),
              cap: fmtLocaleInt(r.capacity, locale),
            })}
          </div>
        )}
        <Kpis
          items={[
            {
              labelTr: pickLocaleText({ tr: 'Toplam kontenjan', en: 'Total allotment' }, locale),
              value: fmtLocaleInt(r.totalQuota, locale),
              sub: pickLocaleText(
                {
                  tr: `Kapasite ${fmtLocaleInt(r.capacity, locale)}`,
                  en: `Capacity ${fmtLocaleInt(r.capacity, locale)}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: `T-${r.releaseDays} geri dönen`, en: `T-${r.releaseDays} released` },
                locale
              ),
              value: fmtLocaleInt(r.totalReleased, locale),
              sub: seatUnit,
            },
            {
              labelTr: pickLocaleText({ tr: 'Gelmeme (tahmini)', en: 'Est. no-shows' }, locale),
              value: fmtLocaleNum(r.totalNoShowSeats, 1, locale),
              sub: seatUnit,
            },
            {
              labelTr: pickLocaleText({ tr: 'Ağırlıklı net bilet', en: 'Weighted net yield' }, locale),
              value: fmtLocaleEur(r.weightedNetYieldEur, locale),
            },
          ]}
        />
        <FreshnessBadge provenance={prov} evidence={resultEvidence} />
      </div>

      <Section
        title={t('screens.allotment.channelsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Kutuya sayı yazarsanız öneri yerine sizin değeriniz kullanılır.',
            en: 'Enter a number to override the model recommendation.',
          },
          locale
        )}
      >
        <DataTable
          testId="allotment-table"
          rows={r.rows}
          rowKey={(x) => x.id}
          rowProvenance={() => prov}
          rowEvidence={(x) => allotmentEvidence(x, r, locale)}
          columns={[
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Kanal', en: 'Channel' }, locale),
              widthPct: 36,
              render: (x) => (
                <>
                  {x.nameTr}
                  <span className="cm-sub-line">
                    {`${t('screens.allotment.recommendationPrefix')} ${fmtLocaleInt(x.recommendedQuota, locale)} · ${t('screens.allotment.commissionMeta')} ${fmtLocalePct(x.commissionPct, 1, locale)}`}
                  </span>
                </>
              ),
            },
            {
              key: 'q',
              headerTr: pickLocaleText({ tr: 'Kontenjan', en: 'Quota' }, locale),
              numeric: true,
              widthPct: 24,
              render: (x) => (
                <input
                  className="cm-qty cx-num"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={pickLocaleText(
                    { tr: `${x.nameTr} kontenjanı`, en: `${x.nameTr} allotment` },
                    locale
                  )}
                  placeholder={String(x.recommendedQuota)}
                  value={manual[x.id] ?? ''}
                  onChange={(e) => setManual((m) => ({ ...m, [x.id]: e.target.value }))}
                />
              ),
            },
            {
              key: 'r',
              headerTr: pickLocaleText({ tr: 'Geri dönen', en: 'Released' }, locale),
              numeric: true,
              widthPct: 20,
              render: (x) => fmtLocaleNum(x.released, 1, locale),
            },
            {
              key: 's',
              headerTr: pickLocaleText({ tr: 'Gelmeme', en: 'No-show' }, locale),
              numeric: true,
              widthPct: 20,
              render: (x) => fmtLocaleNum(x.noShowSeats, 1, locale),
            },
          ]}
        />
        <button
          type="button"
          className="cx-btn"
          onClick={() => setManual({})}
          disabled={Object.keys(manual).length === 0}
        >
          {t('screens.allotment.resetButton')}
        </button>
      </Section>
    </ScreenRoot>
  );
};
