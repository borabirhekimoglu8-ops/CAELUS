/**
 * CAELUS OS — Task 19: Smart Campaign Timing Calendar (`PromoTimingCalendar.tsx`)
 *
 * Scans low-occupancy sailing slots below the target threshold alongside public holidays
 * and recommends targeted discounts or value bundles while protecting peak tariff yield.
 */

import React, { useMemo, useState } from 'react';
import { CalendarDays, Tag } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export interface SailingOccupancySlot {
  dateIso: string;
  dayLabelTr: string;
  departureTime: string;
  projectedLoadPct: number;
  baseFareEur: number;
  holidayNameTr: string | null;
}

export interface PromoSlotRecommendation {
  slot: SailingOccupancySlot;
  needsPromo: boolean;
  recommendedDiscountPct: number;
  recommendedPromoFareEur: number;
  recommendedOfferTypeTr: string;
  expectedIncrementalPax: number;
  expectedIncrementalRevenueEur: number;
}

const WEEKDAY_BY_LOCALE: Record<ActiveLocaleCode, readonly string[]> = {
  tr: ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  el: ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'],
  fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
};

const HOLIDAY_KEYS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
  solstice: {
    tr: 'Yaz Gündönümü Hafta Sonu',
    en: 'Summer Solstice Weekend',
    el: 'Σαββατοκύριακο Θερινού Ηλιοστασίου',
    fr: 'Week-end du solstice d’été',
  },
  pre_eve: {
    tr: 'Arefe Öncesi',
    en: 'Pre-Holiday Eve',
    el: 'Παραμονή Αργίας',
    fr: 'Veille de jour férié',
  },
  bridge: {
    tr: 'Resmi Tatil Köprüsü',
    en: 'Public Holiday Bridge',
    el: 'Γέφυρα Επίσημης Αργίας',
    fr: 'Pont de jour férié',
  },
};

const SAMPLE_SLOT_SPECS: ReadonlyArray<{
  dateIso: string;
  weekdayIdx: number;
  departureTime: string;
  projectedLoadPct: number;
  baseFareEur: number;
  holidayKey: keyof typeof HOLIDAY_KEYS | null;
}> = [
  { dateIso: '2026-06-15', weekdayIdx: 0, departureTime: '08:00', projectedLoadPct: 48, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-16', weekdayIdx: 1, departureTime: '08:00', projectedLoadPct: 41, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-17', weekdayIdx: 2, departureTime: '08:00', projectedLoadPct: 44, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-18', weekdayIdx: 3, departureTime: '08:00', projectedLoadPct: 52, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-19', weekdayIdx: 4, departureTime: '08:00', projectedLoadPct: 79, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-20', weekdayIdx: 5, departureTime: '08:00', projectedLoadPct: 91, baseFareEur: 38, holidayKey: 'solstice' },
  { dateIso: '2026-06-21', weekdayIdx: 6, departureTime: '17:30', projectedLoadPct: 86, baseFareEur: 38, holidayKey: 'solstice' },
  { dateIso: '2026-06-22', weekdayIdx: 0, departureTime: '13:00', projectedLoadPct: 36, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-23', weekdayIdx: 1, departureTime: '13:00', projectedLoadPct: 39, baseFareEur: 38, holidayKey: null },
  { dateIso: '2026-06-24', weekdayIdx: 2, departureTime: '13:00', projectedLoadPct: 54, baseFareEur: 38, holidayKey: 'pre_eve' },
  { dateIso: '2026-06-25', weekdayIdx: 3, departureTime: '08:00', projectedLoadPct: 88, baseFareEur: 38, holidayKey: 'bridge' },
  { dateIso: '2026-06-26', weekdayIdx: 4, departureTime: '08:00', projectedLoadPct: 94, baseFareEur: 38, holidayKey: 'bridge' },
];

export function getSampleSummerCalendarSlots(locale?: ActiveLocaleCode): SailingOccupancySlot[] {
  const loc = locale ?? getActiveLocale();
  const wd = WEEKDAY_BY_LOCALE[loc];
  return SAMPLE_SLOT_SPECS.map((sp) => ({
    dateIso: sp.dateIso,
    dayLabelTr: wd[sp.weekdayIdx],
    departureTime: sp.departureTime,
    projectedLoadPct: sp.projectedLoadPct,
    baseFareEur: sp.baseFareEur,
    holidayNameTr: sp.holidayKey ? pickLocaleText(HOLIDAY_KEYS[sp.holidayKey], loc) : null,
  }));
}

export const SAMPLE_SUMMER_CALENDAR_SLOTS: readonly SailingOccupancySlot[] =
  getSampleSummerCalendarSlots('en');

export function analyzePromoCalendarSlots(
  slots: readonly SailingOccupancySlot[],
  vesselCapacity = 449,
  occupancyThresholdPct = 55,
  locale?: ActiveLocaleCode
): PromoSlotRecommendation[] {
  const loc = locale ?? getActiveLocale();
  return slots.map((slot) => {
    const needsPromo = slot.projectedLoadPct < occupancyThresholdPct;
    if (!needsPromo) {
      return {
        slot,
        needsPromo: false,
        recommendedDiscountPct: 0,
        recommendedPromoFareEur: slot.baseFareEur,
        recommendedOfferTypeTr: slot.holidayNameTr
          ? pickLocaleText(
              {
                tr: 'Resmi Tatil — Tam Tarife & VIP Ek Satış',
                en: 'Public Holiday — Full Fare & VIP Upsell',
                el: 'Επίσημη Αργία — Πλήρης Ναύλος & VIP Αναβάθμιση',
                fr: 'Jour férié — Plein tarif & ventes VIP',
              },
              loc
            )
          : pickLocaleText(
              {
                tr: 'Yüksek Talep — İndirim Yok (Fiyatı Koru)',
                en: 'High Demand — No Discount (Hold Yield)',
                el: 'Υψηλή Ζήτηση — Χωρίς Έκπτωση (Διατήρηση Ναύλου)',
                fr: 'Forte demande — Sans remise (Protéger le tarif)',
              },
              loc
            ),
        expectedIncrementalPax: 0,
        expectedIncrementalRevenueEur: 0,
      };
    }

    const gap = occupancyThresholdPct - slot.projectedLoadPct;
    const discountPct = gap >= 15 ? 18 : gap >= 8 ? 12 : 8;
    const promoFare = Math.max(22, Math.round(slot.baseFareEur * (1 - discountPct / 100)));
    const offerTypeTr =
      gap >= 15
        ? pickLocaleText(
            {
              tr: `%${discountPct} Erken Web İndirimi + Aile/Günübirlik Paket`,
              en: `${discountPct}% Early Web Discount + Family/Day-Trip Bundle`,
              el: `Έκπτωση Web ${discountPct}% + Οικογενειακό/Ημερήσιο Πακέτο`,
              fr: `Remise Web anticipée ${discountPct}% + Pack Famille/Journée`,
            },
            loc
          )
        : gap >= 8
          ? pickLocaleText(
              {
                tr: `%${discountPct} Hafta İçi Otel Acentesi Paketi`,
                en: `${discountPct}% Midweek Hotel Agency Bundle`,
                el: `Πακέτο Ξενοδοχειακών Πρακτορείων ${discountPct}%`,
                fr: `Pack agences hôtelières semaine ${discountPct}%`,
              },
              loc
            )
          : pickLocaleText(
              {
                tr: `%${discountPct} Kapıda Vize Dahil Paket Teşviki`,
                en: `${discountPct}% Visa-on-Arrival Inclusive Bundle`,
                el: `Πακέτο με Βίζα Πύλης ${discountPct}%`,
                fr: `Pack Visa à l’arrivée inclus ${discountPct}%`,
              },
              loc
            );
    const upliftPct = Math.min(22, Math.round(discountPct * 1.15));
    const expectedIncrementalPax = Math.round((vesselCapacity * upliftPct) / 100);
    const expectedIncrementalRevenueEur = Math.round(expectedIncrementalPax * promoFare);

    return {
      slot,
      needsPromo: true,
      recommendedDiscountPct: discountPct,
      recommendedPromoFareEur: promoFare,
      recommendedOfferTypeTr: offerTypeTr,
      expectedIncrementalPax,
      expectedIncrementalRevenueEur,
    };
  });
}

export const PromoTimingCalendar: React.FC<{
  slots?: readonly SailingOccupancySlot[];
  vesselCapacity?: number;
}> = ({ slots, vesselCapacity = 449 }) => {
  const { t, locale, intlLocale } = useI18n();
  const [thresholdPct, setThresholdPct] = useState<number>(55);
  const resolvedSlots = useMemo(
    () => slots ?? getSampleSummerCalendarSlots(locale),
    [slots, locale]
  );
  const recommendations = useMemo(
    () => analyzePromoCalendarSlots(resolvedSlots, vesselCapacity, thresholdPct, locale),
    [resolvedSlots, vesselCapacity, thresholdPct, locale]
  );

  const flaggedCount = recommendations.filter((r) => r.needsPromo).length;
  const totalIncrementalEur = recommendations.reduce((s, r) => s + r.expectedIncrementalRevenueEur, 0);
  const fmtPctDisp = (v: number) => (locale === 'tr' ? `%${v}` : `${v}%`);

  return (
    <section
      data-testid="promo-timing-calendar"
      style={{
        background: 'rgba(15, 25, 45, 0.72)',
        backdropFilter: 'blur(12px)',
        color: '#F1F5F9',
        border: '1px solid rgba(148, 179, 214, 0.16)',
        borderRadius: '10px',
        padding: '16px',
        fontVariantNumeric: 'tabular-nums',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CalendarDays size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.promoCalendarTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {fmtPctDisp(thresholdPct)} {t('ui.belowOccupancyWindowDesc')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="promo-flagged-count" style={{ color: '#38BDF8', fontWeight: 700 }}>
            {flaggedCount} {t('ui.campaignOpportunity')}
          </div>
          <div style={{ color: '#34D399' }}>
            {t('ui.potentialExtraRev')}{totalIncrementalEur.toLocaleString(intlLocale)} €
          </div>
        </div>
      </div>

      <label style={{ fontSize: '11.5px', color: '#CBD5E1', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span>{t('ui.promoTriggerThreshold')} <strong style={{ color: '#F1F5F9' }}>{fmtPctDisp(thresholdPct)}</strong></span>
        <input
          type="range"
          min={40}
          max={70}
          step={5}
          value={thresholdPct}
          onChange={(e) => setThresholdPct(Number(e.target.value))}
          style={{ accentColor: '#38BDF8' }}
        />
      </label>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
        {recommendations.map((rec) => (
          <div
            key={`${rec.slot.dateIso}-${rec.slot.departureTime}`}
            data-testid={rec.needsPromo ? 'promo-slot-flagged' : 'promo-slot-healthy'}
            style={{
              background: 'rgba(11, 20, 38, 0.84)',
              border: `1px solid ${rec.needsPromo ? 'rgba(56, 189, 248, 0.4)' : 'rgba(148, 179, 214, 0.16)'}`,
              borderTop: `3px solid ${rec.needsPromo ? '#F87171' : '#38BDF8'}`,
              borderRadius: '8px',
              padding: '9px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#94A3B8' }}>
              <span>{rec.slot.dateIso.slice(5)} ({rec.slot.dayLabelTr})</span>
              <span>{rec.slot.departureTime}</span>
            </div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#F1F5F9', margin: '4px 0' }}>
              {fmtPctDisp(rec.slot.projectedLoadPct)} {t('ui.occupancyLabel')}
            </div>
            {rec.slot.holidayNameTr && (
              <div style={{ fontSize: '10px', color: '#38BDF8', marginBottom: '4px' }}>
                ★ {rec.slot.holidayNameTr}
              </div>
            )}
            <div style={{ fontSize: '10.5px', color: '#CBD5E1', lineHeight: 1.35 }}>
              {rec.needsPromo ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Tag size={11} color="#38BDF8" /> {rec.recommendedOfferTypeTr} ({rec.recommendedPromoFareEur} €)
                </span>
              ) : (
                rec.recommendedOfferTypeTr
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
