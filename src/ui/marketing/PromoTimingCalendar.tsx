/**
 * CAELUS OS — Görev 19: Akıllı Kampanya Zamanlama Takvimi (`PromoTimingCalendar.tsx`)
 *
 * Doluluğu %55'in altında kalan gün ve saatleri resmi tatillerle birlikte tarayıp
 * hangi sefere ne kadar indirim veya paket çıkılması gerektiğini görsel takvimde önerir.
 */

import React, { useMemo, useState } from 'react';
import { CalendarDays, Tag } from 'lucide-react';
import { useI18n } from '../../i18n';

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

export const SAMPLE_SUMMER_CALENDAR_SLOTS: readonly SailingOccupancySlot[] = [
  { dateIso: '2026-06-15', dayLabelTr: 'Pzt', departureTime: '08:00', projectedLoadPct: 48, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-16', dayLabelTr: 'Sal', departureTime: '08:00', projectedLoadPct: 41, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-17', dayLabelTr: 'Çar', departureTime: '08:00', projectedLoadPct: 44, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-18', dayLabelTr: 'Per', departureTime: '08:00', projectedLoadPct: 52, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-19', dayLabelTr: 'Cum', departureTime: '08:00', projectedLoadPct: 79, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-20', dayLabelTr: 'Cmt', departureTime: '08:00', projectedLoadPct: 91, baseFareEur: 38, holidayNameTr: 'Yaz Gündönümü Hafta Sonu' },
  { dateIso: '2026-06-21', dayLabelTr: 'Paz', departureTime: '17:30', projectedLoadPct: 86, baseFareEur: 38, holidayNameTr: 'Yaz Gündönümü Hafta Sonu' },
  { dateIso: '2026-06-22', dayLabelTr: 'Pzt', departureTime: '13:00', projectedLoadPct: 36, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-23', dayLabelTr: 'Sal', departureTime: '13:00', projectedLoadPct: 39, baseFareEur: 38, holidayNameTr: null },
  { dateIso: '2026-06-24', dayLabelTr: 'Çar', departureTime: '13:00', projectedLoadPct: 54, baseFareEur: 38, holidayNameTr: 'Arefe Öncesi' },
  { dateIso: '2026-06-25', dayLabelTr: 'Per', departureTime: '08:00', projectedLoadPct: 88, baseFareEur: 38, holidayNameTr: 'Resmi Tatil Köprüsü' },
  { dateIso: '2026-06-26', dayLabelTr: 'Cum', departureTime: '08:00', projectedLoadPct: 94, baseFareEur: 38, holidayNameTr: 'Resmi Tatil Köprüsü' },
];

export function analyzePromoCalendarSlots(
  slots: readonly SailingOccupancySlot[],
  vesselCapacity = 449,
  occupancyThresholdPct = 55
): PromoSlotRecommendation[] {
  return slots.map((slot) => {
    const needsPromo = slot.projectedLoadPct < occupancyThresholdPct;
    if (!needsPromo) {
      return {
        slot,
        needsPromo: false,
        recommendedDiscountPct: 0,
        recommendedPromoFareEur: slot.baseFareEur,
        recommendedOfferTypeTr: slot.holidayNameTr
          ? 'Resmi Tatil — Tam Tarife & VIP Ek Satış'
          : 'Yüksek Talep — İndirim Yok (Fiyatı Koru)',
        expectedIncrementalPax: 0,
        expectedIncrementalRevenueEur: 0,
      };
    }

    const gap = occupancyThresholdPct - slot.projectedLoadPct;
    const discountPct = gap >= 15 ? 18 : gap >= 8 ? 12 : 8;
    const promoFare = Math.max(22, Math.round(slot.baseFareEur * (1 - discountPct / 100)));
    const offerTypeTr =
      gap >= 15
        ? `%${discountPct} Erken Web İndirimi + Aile/Günübirlik Paket`
        : gap >= 8
          ? `%${discountPct} Hafta İçi Otel Acentesi Paketi`
          : `%${discountPct} Kapıda Vize Dahil Paket Teşviki`;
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
}> = ({ slots = SAMPLE_SUMMER_CALENDAR_SLOTS, vesselCapacity = 449 }) => {
  const { t } = useI18n();
  const [thresholdPct, setThresholdPct] = useState<number>(55);
  const recommendations = useMemo(
    () => analyzePromoCalendarSlots(slots, vesselCapacity, thresholdPct),
    [slots, vesselCapacity, thresholdPct]
  );

  const flaggedCount = recommendations.filter((r) => r.needsPromo).length;
  const totalIncrementalEur = recommendations.reduce((s, r) => s + r.expectedIncrementalRevenueEur, 0);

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
              %{thresholdPct} {t('ui.belowOccupancyWindowDesc')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="promo-flagged-count" style={{ color: '#38BDF8', fontWeight: 700 }}>
            {flaggedCount} {t('ui.campaignOpportunity')}
          </div>
          <div style={{ color: '#34D399' }}>
            {t('ui.potentialExtraRev')}{totalIncrementalEur.toLocaleString('tr-TR')} €
          </div>
        </div>
      </div>

      <label style={{ fontSize: '11.5px', color: '#CBD5E1', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span>{t('ui.promoTriggerThreshold')} <strong style={{ color: '#F1F5F9' }}>%{thresholdPct}</strong></span>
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
              %{rec.slot.projectedLoadPct} {t('ui.occupancyLabel')}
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
