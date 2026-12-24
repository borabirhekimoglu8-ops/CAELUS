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
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
} from '../../ui/primitives';
import {
  computeFreightPricing,
  computeTierPricing,
  type FreightClassResult,
  type TierCount,
  type TierRow,
} from '../../engines/commercial/pricing';
import {
  fmtLocaleEur,
  fmtLocaleInt,
  fmtLocaleNum,
  fmtLocalePct,
  fmtLocaleSignedEur,
  localizeFareAnchorLabel,
  localizeFreightClass,
  localizePricingReferenceNote,
  localizeTierName,
} from '../screenLocale';
import { calcProv, commercialBaseFrom } from './shared';
import { waveFromWind } from '../../engines/commercial/whatif';
import { createSimClock } from '../../core/provenance';
import {
  BASE_FLOOR_TIER_PRESETS,
  REFERENCE_ANCHOR_TIER_PRESETS,
  PhysicalInvariantViolationError,
  computeFeasibilitySnapshot,
  type FareBasisMode,
} from '../../commercial/unifiedFeasibilityEngine';

export function tierEvidence(
  t: TierRow,
  elasticity: number,
  potentialDemand: number,
  protection: boolean,
  locale?: CaelusLocale
): CalcEvidence {
  const tierName = localizeTierName(t.nameTr, locale);
  const seatUnit = pickLocaleText({ tr: 'koltuk', en: 'seats', el: 'θέσεις', fr: 'sièges' }, locale);
  const onOff = protection
    ? pickLocaleText({ tr: 'Açık', en: 'On', el: 'Ενεργό', fr: 'Activé' }, locale)
    : pickLocaleText({ tr: 'Kapalı', en: 'Off', el: 'Ανενεργό', fr: 'Désactivé' }, locale);
  return {
    titleTr: pickLocaleText({ tr: `${tierName} kademesi`, en: `${tierName} tier` }, locale),
    formulaTr: pickLocaleText(
      {
        tr: 'Fiyat = Taban × Çarpan · Talep = Potansiyel talep × Pay × Çarpan^(−Esneklik × Duyarlılık) · Gelir = Fiyat × Satılan koltuk',
        en: 'Fare = Base × Multiplier · Demand = Potential × Share × Multiplier^(−Elasticity × Sensitivity) · Revenue = Fare × Seats sold',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Fiyat çarpanı', en: 'Fare multiplier' }, locale), value: t.multiplier },
      { labelTr: pickLocaleText({ tr: 'Esneklik', en: 'Elasticity' }, locale), value: elasticity },
      {
        labelTr: pickLocaleText({ tr: 'Potansiyel talep', en: 'Potential demand' }, locale),
        value: Math.round(potentialDemand),
        unit: seatUnit,
      },
      { labelTr: pickLocaleText({ tr: 'Koltuk koruma', en: 'Seat protection' }, locale), value: onOff },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Bu fiyatta talep', en: 'Demand at this fare' }, locale),
        expression: pickLocaleText({ tr: 'Talep', en: 'Demand' }, locale),
        value: `${fmtLocaleNum(t.demand, 1, locale)} ${seatUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Satışa açık kalma sınırı', en: 'Booking limit' }, locale),
        expression: pickLocaleText({ tr: 'Kademe sınırı', en: 'Tier cap' }, locale),
        value: `${fmtLocaleNum(t.bookingLimit, 0, locale)} ${seatUnit}`,
      },
      {
        labelTr: pickLocaleText(
          { tr: 'Üst kademeye ayrılan', en: 'Protected for higher tiers' },
          locale
        ),
        expression: pickLocaleText({ tr: 'Korunan koltuk', en: 'Protected seats' }, locale),
        value: `${fmtLocaleNum(t.protectedSeats, 0, locale)} ${seatUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Satılan', en: 'Sold' }, locale),
        expression: pickLocaleText(
          { tr: 'min(talep, kalan sınır)', en: 'min(demand, remaining limit)' },
          locale
        ),
        value: `${fmtLocaleInt(t.seats, locale)} ${seatUnit}`,
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'Kademe geliri', en: 'Tier revenue' }, locale),
    resultValue: `${fmtLocaleInt(t.priceEur, locale)} € × ${fmtLocaleInt(t.seats, locale)} = ${fmtLocaleEur(
      t.revenueEur,
      locale
    )}`,
    basisTr: localizePricingReferenceNote(locale),
  };
}

const FreightTable: React.FC<{
  rows: FreightClassResult[];
  elasticity: number;
  protection: boolean;
}> = ({ rows, elasticity, protection }) => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'CAELUS navlun referans modeli (otomobil eşdeğeri)',
        en: 'CAELUS vehicle freight reference model (car equivalents)',
      },
      locale
    )
  );
  const onOff = protection
    ? pickLocaleText({ tr: 'Açık', en: 'On' }, locale)
    : pickLocaleText({ tr: 'Kapalı', en: 'Off' }, locale);
  return (
    <DataTable
      testId="freight-table"
      rows={rows}
      rowKey={(r) => r.spec.id}
      rowProvenance={() => prov}
      rowEvidence={(r) => {
        const clsName = localizeFreightClass(r.spec.id, locale);
        return {
          titleTr: pickLocaleText({ tr: `${clsName} navlunu`, en: `${clsName} freight` }, locale),
          formulaTr: pickLocaleText(
            {
              tr: 'Taban navlun = Yolcu bileti × 3 × Sınıf katsayısı · Kapasite = Güverte × Pay ÷ Otomobil eşdeğeri',
              en: 'Base freight = Pax fare × 3 × Class factor · Capacity = Deck × Share ÷ Car equivalent',
            },
            locale
          ),
          inputs: [
            {
              labelTr: pickLocaleText({ tr: 'Sınıf katsayısı', en: 'Class factor' }, locale),
              value: r.spec.fareFactor,
            },
            {
              labelTr: pickLocaleText({ tr: 'Otomobil eşdeğeri', en: 'Car equivalent' }, locale),
              value: r.spec.carEquivalent,
            },
            {
              labelTr: pickLocaleText({ tr: 'Güverte payı', en: 'Deck share' }, locale),
              value: Math.round(r.spec.deckShare * 100),
              unit: '%',
            },
            { labelTr: pickLocaleText({ tr: 'Esneklik', en: 'Elasticity' }, locale), value: elasticity },
            {
              labelTr: pickLocaleText({ tr: 'Koltuk koruma', en: 'Capacity protection' }, locale),
              value: onOff,
            },
          ],
          resultLabelTr: pickLocaleText(
            { tr: 'Sınıf navlun geliri', en: 'Class freight revenue' },
            locale
          ),
          resultValue: fmtLocaleEur(r.result.totalRevenueEur, locale),
          basisTr: pickLocaleText(
            {
              tr: 'Referans model katsayıları; gerçek navlun tarifesi değildir.',
              en: 'Reference model factors; not an active freight tariff.',
            },
            locale
          ),
        };
      }}
      columns={[
        {
          key: 'n',
          headerTr: pickLocaleText({ tr: 'Araç sınıfı', en: 'Vehicle class' }, locale),
          widthPct: 34,
          render: (r) => (
            <>
              {localizeFreightClass(r.spec.id, locale)}
              <span className="cm-sub-line">
                {t('screens.pricing.vehicleCap', { cap: fmtLocaleInt(r.result.capacity, locale) })}
              </span>
            </>
          ),
        },
        {
          key: 'f',
          headerTr: pickLocaleText({ tr: 'Taban', en: 'Base' }, locale),
          numeric: true,
          widthPct: 20,
          render: (r) => fmtLocaleEur(r.baseFareEur, locale),
        },
        {
          key: 'v',
          headerTr: pickLocaleText({ tr: 'Araç', en: 'Vehicles' }, locale),
          numeric: true,
          widthPct: 20,
          render: (r) => fmtLocaleInt(r.result.totalSeats, locale),
        },
        {
          key: 'r',
          headerTr: pickLocaleText({ tr: 'Gelir', en: 'Revenue' }, locale),
          numeric: true,
          widthPct: 26,
          render: (r) => fmtLocaleEur(r.result.totalRevenueEur, locale),
        },
      ]}
    />
  );
};

export const PricingScreen: React.FC = () => {
  const { t: tr, locale } = useI18n();
  const ctx = useCaelus();
  const base = commercialBaseFrom(ctx, locale);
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

  const seatUnit = pickLocaleText({ tr: 'koltuk', en: 'seats', el: 'θέσεις', fr: 'sièges' }, locale);
  const prov = calcProv(
    ctx,
    pickLocaleText(
      {
        tr: 'CAELUS dinamik fiyatlama hesabı (kademe + esneklik + koltuk koruma)',
        en: 'CAELUS dynamic pricing model (tiers + elasticity + EMSR-b seat protection)',
      },
      locale
    )
  );

  const unifiedFeasibility = useMemo(() => {
    const presetTiers =
      fareBasisMode === 'BASE_FLOOR'
        ? BASE_FLOOR_TIER_PRESETS[tierCount]
        : REFERENCE_ANCHOR_TIER_PRESETS[tierCount];
    try {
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
    } catch (error) {
      // A speed the hull cannot reach is the reader's to correct, not a reason for the screen to fall.
      if (!(error instanceof PhysicalInvariantViolationError)) throw error;
      return { ok: false as const, status: 'BLOCKED_MISSING_DATA' as const, errors: [{ field: 'speedKnots', code: 'INVALID_DOMAIN_RANGE' as const, messageTr: error.message.replace(/^[^:]*: /, '') }], staleWarnings: [] };
    }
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
  const say = SALES_FINDINGS[locale].pricing;
  useFinding({
    title: pax.gainEur > 0 ? say.more(String(tierCount), fmtLocaleEur(pax.gainEur, locale)) : say.less,
    lead: say.average(fmtLocaleEur(pax.avgTicketEur, locale), fmtLocalePct(pax.loadFactorPct, 0, locale)),
  });
  const totalEvidence: CalcEvidence = {
    titleTr: pickLocaleText(
      { tr: 'Sefer başına beklenen toplam gelir', en: 'Expected total revenue per sailing' },
      locale
    ),
    formulaTr: pickLocaleText(
      {
        tr: 'Toplam gelir = Σ (Kademe fiyatı × Kademede satılan koltuk) · Kazanım = Toplam − (Taban fiyat × Beklenen doluluk × Kapasite)',
        en: 'Total revenue = Σ (Tier fare × Seats sold) · Uplift = Total − (Base fare × Expected load × Capacity)',
      },
      locale
    ),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Kapasite', en: 'Capacity' }, locale), value: pax.capacity, unit: seatUnit },
      { labelTr: pickLocaleText({ tr: 'Taban bilet', en: 'Base fare' }, locale), value: base.fareEur, unit: '€' },
      { labelTr: pickLocaleText({ tr: 'Beklenen doluluk', en: 'Expected load' }, locale), value: base.loadPct, unit: '%' },
      { labelTr: pickLocaleText({ tr: 'Kademe sayısı', en: 'Tier count' }, locale), value: tierCount },
      { labelTr: pickLocaleText({ tr: 'Esneklik', en: 'Elasticity' }, locale), value: elasticity },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Tek fiyatla satış', en: 'Flat-fare revenue' }, locale),
        expression: `${fmtLocaleInt(pax.singleSeats, locale)} × ${fmtLocaleInt(base.fareEur, locale)} €`,
        value: fmtLocaleEur(pax.singleRevenueEur, locale),
      },
      {
        labelTr: pickLocaleText({ tr: 'Kademeli satış', en: 'Tiered revenue' }, locale),
        expression: pickLocaleText({ tr: 'Σ kademe gelirleri', en: 'Σ tier revenues' }, locale),
        value: fmtLocaleEur(pax.totalRevenueEur, locale),
      },
    ],
    resultLabelTr: pickLocaleText(
      { tr: 'Tek kademeye göre kazanım', en: 'Uplift vs. flat fare' },
      locale
    ),
    resultValue: `${fmtLocaleSignedEur(pax.gainEur, locale)} (${fmtLocalePct(pax.gainPct, 1, locale)})`,
    basisTr: localizePricingReferenceNote(locale),
  };

  return (
    <ScreenRoot testId="screen-pricing">
      {!base.vesselKnown ? <Note>{base.vesselLabelTr}</Note> : null}
      <Section
        title={tr('screens.pricing.title')}
        subtitle={pickLocaleText(
          {
            tr: `${base.vesselLabelTr} · ${fmtLocaleInt(base.paxCapacity, 'tr')} koltuk · taban bilet ${fmtLocaleEur(base.fareEur, 'tr')}`,
            en: `${base.vesselLabelTr} · ${fmtLocaleInt(base.paxCapacity, 'en')} seats · base fare ${fmtLocaleEur(base.fareEur, 'en')}`,
          },
          locale
        )}
      >
        <Segmented<string>
          label={pickLocaleText({ tr: 'Kademe sayısı', en: 'Number of tiers' }, locale)}
          value={String(tierCount)}
          options={[
            { value: '3', labelTr: pickLocaleText({ tr: '3 kademe', en: '3 tiers' }, locale) },
            { value: '4', labelTr: pickLocaleText({ tr: '4 kademe', en: '4 tiers' }, locale) },
            { value: '5', labelTr: pickLocaleText({ tr: '5 kademe', en: '5 tiers' }, locale) },
          ]}
          onChange={(v) => setTierCount(Number(v) as TierCount)}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Fiyat esnekliği', en: 'Price elasticity' }, locale)}
          value={elasticity}
          min={0}
          max={3}
          step={0.1}
          format={(v) => fmtLocaleNum(v, 1, locale)}
          onChange={setElasticity}
        />
        <Note>{tr('screens.pricing.elasticityNote')}</Note>
        <Segmented<string>
          label={pickLocaleText({ tr: 'Koltuk koruma', en: 'Seat protection (EMSR-b)' }, locale)}
          value={protection ? 'on' : 'off'}
          options={[
            { value: 'on', labelTr: pickLocaleText({ tr: 'Koruma açık', en: 'Protection on' }, locale) },
            { value: 'off', labelTr: pickLocaleText({ tr: 'Koruma kapalı', en: 'Protection off' }, locale) },
          ]}
          onChange={(v) => setProtection(v === 'on')}
        />
        <Note>{tr('screens.pricing.protectionNote')}</Note>
      </Section>

      <div aria-live="polite" data-testid="pricing-result">
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                { tr: 'Beklenen gelir (sefer)', en: 'Expected rev. (sailing)' },
                locale
              ),
              value: fmtLocaleEur(pax.totalRevenueEur, locale),
              sub: pickLocaleText(
                {
                  tr: `Yıllık ≈ ${fmtLocaleEur(annual, 'tr')}`,
                  en: `Annual ≈ ${fmtLocaleEur(annual, 'en')}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Tek kademeye göre kazanım', en: 'Uplift vs. flat fare' },
                locale
              ),
              value: fmtLocaleSignedEur(pax.gainEur, locale),
              sub: fmtLocalePct(pax.gainPct, 1, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Doluluk', en: 'Load factor' }, locale),
              value: fmtLocalePct(pax.loadFactorPct, 1, locale),
              sub: `${fmtLocaleInt(pax.totalSeats, locale)} ${seatUnit}`,
            },
            {
              labelTr: pickLocaleText({ tr: 'Ortalama bilet', en: 'Average fare' }, locale),
              value: fmtLocaleEur(pax.avgTicketEur, locale),
            },
          ]}
        />
        <div style={{ marginTop: 6 }}>
          <FreshnessBadge provenance={prov} evidence={totalEvidence} />
        </div>
      </div>

      <Section
        title={tr('screens.pricing.tierTableTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'En ucuz kademe önce satılır; fiyat = taban × çarpan.',
            en: 'Lowest tier sells first; fare = base × multiplier.',
          },
          locale
        )}
      >
        <DataTable
          testId="tier-table"
          rows={pax.tiers}
          rowKey={(t) => String(t.index)}
          rowProvenance={() => prov}
          rowEvidence={(t) => tierEvidence(t, elasticity, pax.potentialDemand, protection, locale)}
          columns={[
            {
              key: 'n',
              headerTr: pickLocaleText({ tr: 'Kademe', en: 'Tier' }, locale),
              widthPct: 34,
              render: (t) => (
                <>
                  {localizeTierName(t.nameTr, locale)}
                  <span className="cm-sub-line">
                    {`×${fmtLocaleNum(t.multiplier, 2, locale)} · ${tr(
                      'screens.pricing.occupancyPct',
                      {
                        pct: `${fmtLocaleNum(t.fillFromPct, 0, locale)}–${fmtLocaleNum(t.fillToPct, 0, locale)}`,
                      }
                    )}`}
                  </span>
                </>
              ),
            },
            {
              key: 'p',
              headerTr: pickLocaleText({ tr: 'Fiyat', en: 'Fare' }, locale),
              numeric: true,
              widthPct: 18,
              render: (t) => fmtLocaleEur(t.priceEur, locale),
            },
            {
              key: 's',
              headerTr: pickLocaleText({ tr: 'Koltuk', en: 'Seats' }, locale),
              numeric: true,
              widthPct: 18,
              render: (t) => fmtLocaleInt(t.seats, locale),
            },
            {
              key: 'r',
              headerTr: pickLocaleText({ tr: 'Gelir', en: 'Revenue' }, locale),
              numeric: true,
              widthPct: 30,
              render: (t) => fmtLocaleEur(t.revenueEur, locale),
            },
          ]}
          footer={
            <tr>
              <td>{tr('screens.pricing.total')}</td>
              <td />
              <td className="num">{fmtLocaleInt(pax.totalSeats, locale)}</td>
              <td className="num">{fmtLocaleEur(pax.totalRevenueEur, locale)}</td>
            </tr>
          }
        />
        {pax.gainEur < 0 ? (
          <div className="cm-alert warn" role="status">
            <strong>{tr('screens.pricing.warningTitle')}</strong>{' '}
            {tr('screens.pricing.warningBody', { diff: fmtLocaleEur(-pax.gainEur, locale) })}
          </div>
        ) : null}
        <Pill tone="info">{tr('screens.pricing.referenceModel')}</Pill>
      </Section>

      <Section
        title={tr('screens.pricing.freightTitle')}
        subtitle={pickLocaleText(
          { tr: 'Otomobil, minibüs ve TIR sınıfları', en: 'Car, minibus, and HGV freight classes' },
          locale
        )}
      >
        {!freight.carriesVehicles ? (
          <Note>{tr('screens.pricing.noVehicleNote')}</Note>
        ) : (
          <>
            <FreightTable rows={freight.classes} elasticity={elasticity} protection={protection} />
            <Kpis
              items={[
                {
                  labelTr: pickLocaleText(
                    { tr: 'Navlun geliri (sefer)', en: 'Freight rev. (sailing)' },
                    locale
                  ),
                  value: fmtLocaleEur(freight.totalRevenueEur, locale),
                },
                {
                  labelTr: pickLocaleText(
                    { tr: 'Tek kademeye göre', en: 'Vs. flat tariff' },
                    locale
                  ),
                  value: fmtLocaleSignedEur(freight.gainEur, locale),
                  sub: fmtLocalePct(freight.gainPct, 1, locale),
                },
              ]}
            />
          </>
        )}
      </Section>

      <Section
        title={tr('screens.pricingExtra.unifiedTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Tamsayı sent (integer-cent) muhasebesi, hız-kübik SFOC yakıt, AB ETS ve pasaport gişe darboğazı',
            en: 'Integer-cent accounting, cubic-speed SFOC fuel curve, EU ETS, and border gate queue bottleneck',
          },
          locale
        )}
      >
        <Segmented<FareBasisMode>
          label={pickLocaleText({ tr: 'Bilet çapası rejimi', en: 'Fare anchor mode' }, locale)}
          value={fareBasisMode}
          options={[
            {
              value: 'BASE_FLOOR',
              labelTr: pickLocaleText(
                { tr: 'Taban Bilet (çarpan ≥ 1,00)', en: 'Base Floor (mult ≥ 1.00)' },
                locale
              ),
            },
            {
              value: 'REFERENCE_ANCHOR',
              labelTr: pickLocaleText(
                {
                  tr: 'Referans Bilet (erken iskonto açık)',
                  en: 'Reference Anchor (early discount)',
                },
                locale
              ),
            },
          ]}
          onChange={setFareBasisMode}
        />
        {unifiedFeasibility.ok ? (
          <>
            <Kpis
              items={[
                {
                  labelTr: pickLocaleText(
                    {
                      tr: `${localizeFareAnchorLabel(fareBasisMode, unifiedFeasibility.value.fareAnchorLabelTr, 'tr')} → Ortalama`,
                      en: `${localizeFareAnchorLabel(fareBasisMode, unifiedFeasibility.value.fareAnchorLabelTr, 'en')} → Avg.`,
                    },
                    locale
                  ),
                  value: fmtLocaleEur(unifiedFeasibility.value.base.avgTicketEur, locale),
                  sub: pickLocaleText(
                    {
                      tr: `Çapa: ${fmtLocaleEur(unifiedFeasibility.value.base.baseFareEur, 'tr')}`,
                      en: `Anchor: ${fmtLocaleEur(unifiedFeasibility.value.base.baseFareEur, 'en')}`,
                    },
                    locale
                  ),
                },
                {
                  labelTr: pickLocaleText(
                    { tr: 'Yıllık FAVÖK (tamsayı sent)', en: 'Annual EBITDA (integer-cent)' },
                    locale
                  ),
                  value: fmtLocaleSignedEur(unifiedFeasibility.value.base.annualEbitdaEur, locale),
                  sub: pickLocaleText(
                    {
                      tr: `5Y NBD: ${fmtLocaleSignedEur(unifiedFeasibility.value.base.npv5YearEur, 'tr')}`,
                      en: `5Y NPV: ${fmtLocaleSignedEur(unifiedFeasibility.value.base.npv5YearEur, 'en')}`,
                    },
                    locale
                  ),
                },
                {
                  labelTr: pickLocaleText({ tr: 'Başabaş doluluk', en: 'Break-even load' }, locale),
                  value: fmtLocalePct(unifiedFeasibility.value.base.breakevenLoadFactorPct, 1, locale),
                  sub: pickLocaleText(
                    {
                      tr: `Gerçekleşen: ${fmtLocalePct(unifiedFeasibility.value.base.realizedLoadFactorPct, 1, 'tr')}`,
                      en: `Realized: ${fmtLocalePct(unifiedFeasibility.value.base.realizedLoadFactorPct, 1, 'en')}`,
                    },
                    locale
                  ),
                },
                {
                  labelTr: pickLocaleText(
                    { tr: 'M/M/c dönüş ve günlük sefer', en: 'M/M/c turnaround & daily trips' },
                    locale
                  ),
                  value: pickLocaleText(
                    {
                      tr: `${fmtLocaleInt(unifiedFeasibility.value.base.effectiveDailyRoundTrips, 'tr')} sefer/gün`,
                      en: `${fmtLocaleInt(unifiedFeasibility.value.base.effectiveDailyRoundTrips, 'en')} RT/day`,
                    },
                    locale
                  ),
                  sub: pickLocaleText(
                    {
                      tr: `Dönüş: ${fmtLocaleNum(unifiedFeasibility.value.base.queue.effectiveTurnaroundMinutes, 0, 'tr')} dk`,
                      en: `Turnaround: ${fmtLocaleNum(unifiedFeasibility.value.base.queue.effectiveTurnaroundMinutes, 0, 'en')} min`,
                    },
                    locale
                  ),
                },
              ]}
            />
            <FreshnessBadge
              provenance={prov}
              evidence={{
                titleTr: pickLocaleText(
                  {
                    tr: 'Birleşik EMSR-b, kübik SFOC ve M/M/c Erlang-C fizibilite özeti',
                    en: 'Unified EMSR-b, cubic SFOC & M/M/c Erlang-C feasibility summary',
                  },
                  locale
                ),
                formulaTr: pickLocaleText(
                  {
                    tr: 'FAVÖK (sent) = Yıllık Net Gelir (sent) − Yıllık Toplam Gider (sent); P = P₀·(v/v₀)³·α_karina',
                    en: 'EBITDA (cents) = Annual Net Revenue (cents) − Annual Total Cost (cents); P = P₀·(v/v₀)³·α_hull',
                  },
                  locale
                ),
                inputs: [
                  {
                    labelTr: pickLocaleText({ tr: 'Çapa rejimi', en: 'Anchor mode' }, locale),
                    value: localizeFareAnchorLabel(
                      fareBasisMode,
                      unifiedFeasibility.value.fareAnchorLabelTr,
                      locale
                    ),
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'SFOC yakıt akışı', en: 'SFOC fuel burn' }, locale),
                    value: pickLocaleText(
                      {
                        tr: `${fmtLocaleNum(unifiedFeasibility.value.base.fuelKgPerSeaHour, 1, 'tr')} kg/saat`,
                        en: `${fmtLocaleNum(unifiedFeasibility.value.base.fuelKgPerSeaHour, 1, 'en')} kg/hr`,
                      },
                      locale
                    ),
                  },
                  {
                    labelTr: pickLocaleText(
                      { tr: 'AB ETS kapsam oranı', en: 'EU ETS scope ratio' },
                      locale
                    ),
                    value: unifiedFeasibility.value.etsPriceKnown
                      ? fmtLocalePct(unifiedFeasibility.value.base.euEtsScopeRatio * 100, 1, locale)
                      : pickLocaleText(
                          {
                            tr: `${fmtLocalePct(unifiedFeasibility.value.base.euEtsScopeRatio * 100, 1, 'tr')} · EUA fiyatı girilmedi (0 €/t)`,
                            en: `${fmtLocalePct(unifiedFeasibility.value.base.euEtsScopeRatio * 100, 1, 'en')} · EUA price not set (€0/t)`,
                          },
                          locale
                        ),
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'Erlang-C bekleme', en: 'Erlang-C wait' }, locale),
                    value: pickLocaleText(
                      {
                        tr: `${fmtLocaleNum(unifiedFeasibility.value.base.queue.expectedQueueWaitMinutes, 1, 'tr')} dk`,
                        en: `${fmtLocaleNum(unifiedFeasibility.value.base.queue.expectedQueueWaitMinutes, 1, 'en')} min`,
                      },
                      locale
                    ),
                  },
                ],
                resultLabelTr: pickLocaleText(
                  { tr: 'Özdeşlik ve soykütük mührü', en: 'Identity & provenance seal' },
                  locale
                ),
                resultValue: pickLocaleText(
                  {
                    tr: `Doğrulandı · SHA-256 ${unifiedFeasibility.value.snapshotSha256.slice(0, 12)}…`,
                    en: `Verified · SHA-256 ${unifiedFeasibility.value.snapshotSha256.slice(0, 12)}…`,
                  },
                  locale
                ),
                basisTr: pickLocaleText(
                  {
                    tr: 'Deterministik tamsayı sent muhasebesi ve fiziksel değişmez koruması.',
                    en: 'Deterministic integer-cent accounting with physical invariant guards.',
                  },
                  locale
                ),
              }}
            />
          </>
        ) : (
          <Note>{unifiedFeasibility.errors.map((e) => e.messageTr).join(' ')}</Note>
        )}
      </Section>
    </ScreenRoot>
  );
};
