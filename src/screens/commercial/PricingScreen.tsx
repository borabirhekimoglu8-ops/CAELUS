import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
  fmtEur,
  fmtInt,
  fmtNum,
  fmtPct,
  fmtSignedEur,
} from '../../ui/primitives';
import {
  PRICING_REFERENCE_NOTE_TR,
  computeFreightPricing,
  computeTierPricing,
  type FreightClassResult,
  type TierCount,
  type TierRow,
} from '../../engines/commercial/pricing';
import { calcProv, commercialBaseFrom } from './shared';
import { waveFromWind } from '../../engines/commercial/whatif';
import { createSimClock } from '../../core/provenance';
import {
  BASE_FLOOR_TIER_PRESETS,
  REFERENCE_ANCHOR_TIER_PRESETS,
  computeFeasibilitySnapshot,
  type FareBasisMode,
} from '../../commercial/unifiedFeasibilityEngine';

export function tierEvidence(t: TierRow, elasticity: number, potentialDemand: number, protection: boolean): CalcEvidence {
  return {
    titleTr: `${t.nameTr} kademesi`,
    formulaTr:
      'Fiyat = Taban × Çarpan · Talep = Potansiyel talep × Pay × Çarpan^(−Esneklik × Duyarlılık) · Gelir = Fiyat × Satılan koltuk',
    inputs: [
      { labelTr: 'Fiyat çarpanı', value: t.multiplier },
      { labelTr: 'Esneklik', value: elasticity },
      { labelTr: 'Potansiyel talep', value: Math.round(potentialDemand), unit: 'koltuk' },
      { labelTr: 'Koltuk koruma', value: protection ? 'Açık' : 'Kapalı' },
    ],
    steps: [
      { labelTr: 'Bu fiyatta talep', expression: 'Talep', value: `${fmtNum(t.demand, 1)} koltuk` },
      { labelTr: 'Satışa açık kalma sınırı', expression: 'Kademe sınırı', value: `${fmtNum(t.bookingLimit, 0)} koltuk` },
      { labelTr: 'Üst kademeye ayrılan', expression: 'Korunan koltuk', value: `${fmtNum(t.protectedSeats, 0)} koltuk` },
      { labelTr: 'Satılan', expression: 'min(talep, kalan sınır)', value: `${fmtInt(t.seats)} koltuk` },
    ],
    resultLabelTr: 'Kademe geliri',
    resultValue: `${fmtInt(t.priceEur)} € × ${fmtInt(t.seats)} = ${fmtEur(t.revenueEur)}`,
    basisTr: PRICING_REFERENCE_NOTE_TR,
  };
}

const FreightTable: React.FC<{ rows: FreightClassResult[]; elasticity: number; protection: boolean }> = ({
  rows,
  elasticity,
  protection,
}) => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const prov = calcProv(ctx, 'CAELUS navlun referans modeli (otomobil eşdeğeri)');
  return (
    <DataTable
      testId="freight-table"
      rows={rows}
      rowKey={(r) => r.spec.id}
      rowProvenance={() => prov}
      rowEvidence={(r) => ({
        titleTr: `${r.spec.nameTr} navlunu`,
        formulaTr: 'Taban navlun = Yolcu bileti × 3 × Sınıf katsayısı · Kapasite = Güverte × Pay ÷ Otomobil eşdeğeri',
        inputs: [
          { labelTr: 'Sınıf katsayısı', value: r.spec.fareFactor },
          { labelTr: 'Otomobil eşdeğeri', value: r.spec.carEquivalent },
          { labelTr: 'Güverte payı', value: Math.round(r.spec.deckShare * 100), unit: '%' },
          { labelTr: 'Esneklik', value: elasticity },
          { labelTr: 'Koltuk koruma', value: protection ? 'Açık' : 'Kapalı' },
        ],
        resultLabelTr: 'Sınıf navlun geliri',
        resultValue: fmtEur(r.result.totalRevenueEur),
        basisTr: 'Referans model katsayıları; gerçek navlun tarifesi değildir.',
      })}
      columns={[
        {
          key: 'n',
          headerTr: 'Araç sınıfı',
          widthPct: 34,
          render: (r) => (
            <>
              {r.spec.nameTr}
              <span className="cm-sub-line">{t('screens.pricing.vehicleCap', { cap: fmtInt(r.result.capacity) })}</span>
            </>
          ),
        },
        { key: 'f', headerTr: 'Taban', numeric: true, widthPct: 20, render: (r) => fmtEur(r.baseFareEur) },
        { key: 'v', headerTr: 'Araç', numeric: true, widthPct: 20, render: (r) => fmtInt(r.result.totalSeats) },
        {
          key: 'r',
          headerTr: 'Gelir',
          numeric: true,
          widthPct: 26,
          render: (r) => fmtEur(r.result.totalRevenueEur),
        },
      ]}
    />
  );
};

export const PricingScreen: React.FC = () => {
  const { t: tr } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx);
  const [tierCount, setTierCount] = useState<TierCount>(4);
  const [elasticity, setElasticity] = useState(1.1);
  const [protection, setProtection] = useState(true);
  const [fareBasisMode, setFareBasisMode] = useState<FareBasisMode>('BASE_FLOOR');

  const pax = useMemo(
    () =>
      computeTierPricing({
        capacity: base.paxCapacity,
        baseFareEur: base.fareEur,
        tierCount,
        elasticity,
        expectedLoadFactorPct: base.loadPct,
        protection,
      }),
    [base.paxCapacity, base.fareEur, base.loadPct, tierCount, elasticity, protection]
  );
  const freight = useMemo(
    () =>
      computeFreightPricing({
        carCapacity: base.carCapacity,
        paxBaseFareEur: base.fareEur,
        tierCount,
        elasticity,
        expectedLoadFactorPct: base.loadPct,
        protection,
      }),
    [base.carCapacity, base.fareEur, base.loadPct, tierCount, elasticity, protection]
  );

  const prov = calcProv(ctx, 'CAELUS dinamik fiyatlama hesabı (kademe + esneklik + koltuk koruma)');

  const unifiedFeasibility = useMemo(() => {
    const presetTiers =
      fareBasisMode === 'BASE_FLOOR'
        ? BASE_FLOOR_TIER_PRESETS[tierCount]
        : REFERENCE_ANCHOR_TIER_PRESETS[tierCount];
    return computeFeasibilitySnapshot({
      selectedVessel: ctx.vessel,
      route: ctx.route,
      clock: createSimClock(ctx.now().toISOString()),
      fareEur: base.fareEur,
      fareBasisMode,
      tierCount,
      customTiers: presetTiers,
      priceElasticity: elasticity,
      emsrbProtection: protection,
      expectedLoadFactorPct: base.loadPct,
      fuelPriceEurPerTon: ctx.params.fuelPriceEurPerTon,
      operatingDaysPerYear: base.operatingDays,
      requestedDailyRoundTrips: base.roundTripsPerDay,
      speedKnots: ctx.params.speedKnots,
      waveHeightMeters: waveFromWind(ctx.params.windKnots),
    });
  }, [
    ctx,
    base.fareEur,
    base.loadPct,
    base.operatingDays,
    base.roundTripsPerDay,
    fareBasisMode,
    tierCount,
    elasticity,
    protection,
  ]);
  const annual = pax.totalRevenueEur * base.sailingsPerYear;
  const totalEvidence: CalcEvidence = {
    titleTr: 'Sefer başına beklenen toplam gelir',
    formulaTr: 'Toplam gelir = Σ (Kademe fiyatı × Kademede satılan koltuk) · Kazanım = Toplam − (Taban fiyat × Beklenen doluluk × Kapasite)',
    inputs: [
      { labelTr: 'Kapasite', value: pax.capacity, unit: 'koltuk' },
      { labelTr: 'Taban bilet', value: base.fareEur, unit: '€' },
      { labelTr: 'Beklenen doluluk', value: base.loadPct, unit: '%' },
      { labelTr: 'Kademe sayısı', value: tierCount },
      { labelTr: 'Esneklik', value: elasticity },
    ],
    steps: [
      { labelTr: 'Tek fiyatla satış', expression: `${fmtInt(pax.singleSeats)} × ${fmtInt(base.fareEur)} €`, value: fmtEur(pax.singleRevenueEur) },
      { labelTr: 'Kademeli satış', expression: 'Σ kademe gelirleri', value: fmtEur(pax.totalRevenueEur) },
    ],
    resultLabelTr: 'Tek kademeye göre kazanım',
    resultValue: `${fmtSignedEur(pax.gainEur)} (${fmtPct(pax.gainPct)})`,
    basisTr: PRICING_REFERENCE_NOTE_TR,
  };

  return (
    <ScreenRoot testId="screen-pricing">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section
        title={tr('screens.pricing.title')}
        subtitle={`${base.vesselLabelTr} · ${fmtInt(base.paxCapacity)} koltuk · taban bilet ${fmtEur(base.fareEur)}`}
      >
        <Segmented<string>
          label="Kademe sayısı"
          value={String(tierCount)}
          options={[
            { value: '3', labelTr: '3 kademe' },
            { value: '4', labelTr: '4 kademe' },
            { value: '5', labelTr: '5 kademe' },
          ]}
          onChange={(v) => setTierCount(Number(v) as TierCount)}
        />
        <SliderField
          label="Fiyat esnekliği"
          value={elasticity}
          min={0}
          max={3}
          step={0.1}
          format={(v) => fmtNum(v, 1)}
          onChange={setElasticity}
        />
        <Note>
          {tr('screens.pricing.elasticityNote')}
        </Note>
        <Segmented<string>
          label="Koltuk koruma"
          value={protection ? 'on' : 'off'}
          options={[
            { value: 'on', labelTr: 'Koruma açık' },
            { value: 'off', labelTr: 'Koruma kapalı' },
          ]}
          onChange={(v) => setProtection(v === 'on')}
        />
        <Note>
          {tr('screens.pricing.protectionNote')}
        </Note>
      </Section>

      <div aria-live="polite" data-testid="pricing-result">
        <Kpis
          items={[
            { labelTr: 'Beklenen gelir (sefer)', value: fmtEur(pax.totalRevenueEur), sub: `Yıllık ≈ ${fmtEur(annual)}` },
            { labelTr: 'Tek kademeye göre kazanım', value: fmtSignedEur(pax.gainEur), sub: fmtPct(pax.gainPct) },
            { labelTr: 'Doluluk', value: fmtPct(pax.loadFactorPct), sub: `${fmtInt(pax.totalSeats)} koltuk` },
            { labelTr: 'Ortalama bilet', value: fmtEur(pax.avgTicketEur) },
          ]}
        />
        <div style={{ marginTop: 6 }}>
          <FreshnessBadge provenance={prov} evidence={totalEvidence} />
        </div>
      </div>

      <Section title={tr('screens.pricing.tierTableTitle')} subtitle="En ucuz kademe önce satılır; fiyat = taban × çarpan.">
        <DataTable
          testId="tier-table"
          rows={pax.tiers}
          rowKey={(t) => String(t.index)}
          rowProvenance={() => prov}
          rowEvidence={(t) => tierEvidence(t, elasticity, pax.potentialDemand, protection)}
          columns={[
            {
              key: 'n',
              headerTr: 'Kademe',
              widthPct: 34,
              render: (t) => (
                <>
                  {t.nameTr}
                  <span className="cm-sub-line">
                    ×{fmtNum(t.multiplier, 2)} · {tr('screens.pricing.occupancyPct', { pct: `${fmtNum(t.fillFromPct, 0)}–%${fmtNum(t.fillToPct, 0)}` })}
                  </span>
                </>
              ),
            },
            { key: 'p', headerTr: 'Fiyat', numeric: true, widthPct: 18, render: (t) => fmtEur(t.priceEur) },
            { key: 's', headerTr: 'Koltuk', numeric: true, widthPct: 18, render: (t) => fmtInt(t.seats) },
            { key: 'r', headerTr: 'Gelir', numeric: true, widthPct: 30, render: (t) => fmtEur(t.revenueEur) },
          ]}
          footer={
            <tr>
              <td>{tr('screens.pricing.total')}</td>
              <td />
              <td className="num">{fmtInt(pax.totalSeats)}</td>
              <td className="num">{fmtEur(pax.totalRevenueEur)}</td>
            </tr>
          }
        />
        {pax.gainEur < 0 ? (
          <div className="cm-alert warn" role="status">
            <strong>{tr('screens.pricing.warningTitle')}</strong>{' '}
            {tr('screens.pricing.warningBody', { diff: fmtEur(-pax.gainEur) })}
          </div>
        ) : null}
        <Pill tone="info">{tr('screens.pricing.referenceModel')}</Pill>
      </Section>

      <Section title={tr('screens.pricing.freightTitle')} subtitle="Otomobil, minibüs ve TIR sınıfları">
        {!freight.carriesVehicles ? (
          <Note>{tr('screens.pricing.noVehicleNote')}</Note>
        ) : (
          <>
            <FreightTable rows={freight.classes} elasticity={elasticity} protection={protection} />
            <Kpis
              items={[
                { labelTr: 'Navlun geliri (sefer)', value: fmtEur(freight.totalRevenueEur) },
                { labelTr: 'Tek kademeye göre', value: fmtSignedEur(freight.gainEur), sub: fmtPct(freight.gainPct) },
              ]}
            />
          </>
        )}
      </Section>

      <Section
        title={tr('screens.pricingExtra.unifiedTitle')}
        subtitle="Tamsayı sent (integer-cent) muhasebesi, hız-kübik SFOC yakıt, AB ETS ve pasaport gişe darboğazı"
      >
        <Segmented<FareBasisMode>
          label="Bilet çapası rejimi"
          value={fareBasisMode}
          options={[
            { value: 'BASE_FLOOR', labelTr: 'Taban Bilet (çarpan ≥ 1,00)' },
            { value: 'REFERENCE_ANCHOR', labelTr: 'Referans Bilet (erken iskonto açık)' },
          ]}
          onChange={setFareBasisMode}
        />
        {unifiedFeasibility.ok ? (
          <>
            <Kpis
              items={[
                {
                  labelTr: `${unifiedFeasibility.value.fareAnchorLabelTr} → Ortalama`,
                  value: fmtEur(unifiedFeasibility.value.base.avgTicketEur),
                  sub: `Çapa: ${fmtEur(unifiedFeasibility.value.base.baseFareEur)}`,
                },
                {
                  labelTr: 'Yıllık FAVÖK (tamsayı sent)',
                  value: fmtSignedEur(unifiedFeasibility.value.base.annualEbitdaEur),
                  sub: `5Y NBD: ${fmtSignedEur(unifiedFeasibility.value.base.npv5YearEur)}`,
                },
                {
                  labelTr: 'Başabaş doluluk',
                  value: fmtPct(unifiedFeasibility.value.base.breakevenLoadFactorPct),
                  sub: `Gerçekleşen: ${fmtPct(unifiedFeasibility.value.base.realizedLoadFactorPct)}`,
                },
                {
                  labelTr: 'M/M/c dönüş ve günlük sefer',
                  value: `${fmtInt(unifiedFeasibility.value.base.effectiveDailyRoundTrips)} sefer/gün`,
                  sub: `Dönüş: ${fmtNum(unifiedFeasibility.value.base.queue.effectiveTurnaroundMinutes, 0)} dk`,
                },
              ]}
            />
            <FreshnessBadge
              provenance={prov}
              evidence={{
                titleTr: 'Birleşik EMSR-b, kübik SFOC ve M/M/c Erlang-C fizibilite özeti',
                formulaTr: 'FAVÖK (sent) = Yıllık Net Gelir (sent) − Yıllık Toplam Gider (sent); P = P₀·(v/v₀)³·α_karina',
                inputs: [
                  { labelTr: 'Çapa rejimi', value: unifiedFeasibility.value.fareAnchorLabelTr },
                  { labelTr: 'SFOC yakıt akışı', value: `${fmtNum(unifiedFeasibility.value.base.fuelKgPerSeaHour, 1)} kg/saat` },
                  { labelTr: 'AB ETS kapsam oranı', value: fmtPct(unifiedFeasibility.value.base.euEtsScopeRatio * 100) },
                  { labelTr: 'Erlang-C bekleme', value: `${fmtNum(unifiedFeasibility.value.base.queue.expectedQueueWaitMinutes, 1)} dk` },
                ],
                resultLabelTr: 'Özdeşlik ve soykütük mührü',
                resultValue: `Doğrulandı · SHA-256 ${unifiedFeasibility.value.snapshotSha256.slice(0, 12)}…`,
                basisTr: 'Deterministik tamsayı sent muhasebesi ve fiziksel değişmez koruması.',
              }}
            />
          </>
        ) : (
          <Note>
            {tr('screens.pricingExtra.unifiedMissingInput', {
              label: unifiedFeasibility.errors[0]?.messageTr ?? '',
              field: unifiedFeasibility.errors[0]?.field ?? '',
            })}
          </Note>
        )}
      </Section>
    </ScreenRoot>
  );
};
