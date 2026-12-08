/**
 * CAELUS OS — Görev 24: Otomatik "Boş Koltuk Kurtarma" (`FlashYieldEngine.tsx`)
 *
 * Kalkışa 6–24 saat kala doluluk hedefin altında kalırsa taban marj kilidini
 * (değişken yolcu maliyeti + asgari net katkı marjı) ASLA bozmadan seçili B2B
 * acentelere ve VIP listeye anlık kontenjan teklifi + hazır WhatsApp/e-posta üretir.
 */

import React, { useMemo, useState } from 'react';
import { Lock, Send, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface FlashYieldInput {
  corridorLabel: string;
  departureTimeLabel: string;
  hoursToDeparture: number; // 6..24 arası aktif pencere
  vesselCapacitySeats: number;
  currentBookedSeats: number;
  targetLoadPct: number;
  rackFareEur: number;
  variableCostPerPaxEur: number; // liman ayakbastı + kart/komisyon + ikram
  minNetMarginPerPaxEur: number; // taban marj kilidi
}

export interface FlashYieldOfferPlan {
  inFlashWindow: boolean;
  triggered: boolean;
  currentLoadPct: number;
  emptySeatsAvailable: number;
  recommendedFlashAllotmentSeats: number;
  hardFloorFareEur: number;
  proposedFlashFareEur: number;
  netContributionPerSeatEur: number;
  expectedRecoveredRevenueEur: number;
  marginFloorRespected: boolean;
  whatsappOfferText: string;
  emailOfferSubject: string;
  emailOfferBody: string;
}

export function evaluateFlashYieldRecovery(input: FlashYieldInput): FlashYieldOfferPlan {
  const cap = Math.max(1, input.vesselCapacitySeats);
  const booked = Math.min(cap, Math.max(0, input.currentBookedSeats));
  const currentLoadPct = Number(((booked / cap) * 100).toFixed(1));
  const inFlashWindow = input.hoursToDeparture >= 6 && input.hoursToDeparture <= 24;
  const gapPct = input.targetLoadPct - currentLoadPct;
  const emptySeatsAvailable = cap - booked;

  // Kesin taban marj kilidi: asla altına inilmez
  const hardFloorFareEur = Number(
    (input.variableCostPerPaxEur + input.minNetMarginPerPaxEur).toFixed(2)
  );

  const triggered = inFlashWindow && gapPct > 0 && emptySeatsAvailable >= 10;

  // Kalan süre ve doluluk açığına göre indirim, ancak hardFloorFareEur kilidinin üstünde
  const rawDiscountFactor =
    input.hoursToDeparture <= 10 ? 0.74 : input.hoursToDeparture <= 16 ? 0.79 : 0.84;
  const candidateFare = Math.round(input.rackFareEur * rawDiscountFactor);
  const proposedFlashFareEur = Math.max(hardFloorFareEur, candidateFare);
  const netContributionPerSeatEur = Number(
    (proposedFlashFareEur - input.variableCostPerPaxEur).toFixed(2)
  );
  const marginFloorRespected = proposedFlashFareEur >= hardFloorFareEur;

  const recommendedFlashAllotmentSeats = triggered
    ? Math.min(emptySeatsAvailable, Math.max(15, Math.round(emptySeatsAvailable * 0.45)))
    : 0;

  const expectedRecoveredRevenueEur = Math.round(
    recommendedFlashAllotmentSeats * proposedFlashFareEur
  );

  const whatsappOfferText = triggered
    ? `ACİL B2B & VIP KONTENJAN (${input.corridorLabel} • ${input.departureTimeLabel}): ` +
      `Kalkışa ${input.hoursToDeparture} saat kala ${recommendedFlashAllotmentSeats} koltuk özel kapalı devre tarife açıldı: ` +
      `Net ${proposedFlashFareEur.toFixed(2)} €/kişi (Liste ${input.rackFareEur} € yerine). Geçerlilik: 4 saat.`
    : `${input.corridorLabel} (${input.departureTimeLabel}) seferi hedefte (%${currentLoadPct}); son dakika indirim gerekmiyor.`;

  const emailOfferSubject = `Kapalı Devre B2B Son Dakika Kontenjanı — ${input.corridorLabel} (${input.departureTimeLabel})`;
  const emailOfferBody =
    `Sayın İş Ortağımız,\n\n${input.corridorLabel} hattındaki ${input.departureTimeLabel} seferimiz için kalkışa ${input.hoursToDeparture} saat kala ` +
    `yalnız seçili B2B acente ve VIP listemize özel ${recommendedFlashAllotmentSeats} koltukluk kapalı devre kontenjan açılmıştır.\n` +
    `- Özel Net Tarife: ${proposedFlashFareEur.toFixed(2)} € (Liste fiyatı: ${input.rackFareEur} €)\n` +
    `- Hızlı teyit ve e-Manifesto yüklemesi için portal üzerinden rezervasyon yapabilirsiniz.\n\nSaygılarımızla,\nGelir Yönetimi Masası`;

  return {
    inFlashWindow,
    triggered,
    currentLoadPct,
    emptySeatsAvailable,
    recommendedFlashAllotmentSeats,
    hardFloorFareEur,
    proposedFlashFareEur,
    netContributionPerSeatEur,
    expectedRecoveredRevenueEur,
    marginFloorRespected,
    whatsappOfferText,
    emailOfferSubject,
    emailOfferBody,
  };
}

export const FlashYieldEngine: React.FC = () => {
  const { t } = useI18n();
  const [hoursLeft, setHoursLeft] = useState(12);
  const [bookedSeats, setBookedSeats] = useState(205);
  const [rackFare, setRackFare] = useState(38);
  const [minMargin, setMinMargin] = useState(14);
  const [sentNotice, setSentNotice] = useState('');

  const plan = useMemo(
    () =>
      evaluateFlashYieldRecovery({
        corridorLabel: 'Sığacık (TRSEF) – Samos (GRSMI)',
        departureTimeLabel: 'Yarın 08:00',
        hoursToDeparture: hoursLeft,
        vesselCapacitySeats: 449,
        currentBookedSeats: bookedSeats,
        targetLoadPct: 68,
        rackFareEur: rackFare,
        variableCostPerPaxEur: 9.5,
        minNetMarginPerPaxEur: minMargin,
      }),
    [hoursLeft, bookedSeats, rackFare, minMargin]
  );

  return (
    <section
      data-testid="flash-yield-engine"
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
          <Lock size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.flashYieldTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.flashYieldSubtitle')}
            </div>
          </div>
        </div>
        <span
          data-testid="flash-margin-lock-badge"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 9px',
            borderRadius: '6px',
            background: 'rgba(56, 189, 248, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            color: '#7DD3FC',
            fontSize: '11px',
            fontWeight: 700,
          }}
        >
          <ShieldCheck size={13} /> {t('ui.floorLockLabel')} {plan.hardFloorFareEur.toFixed(2)} €
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', fontSize: '11px', color: '#CBD5E1' }}>
        <label>
          {t('ui.timeRemainingLabel')} <strong style={{ color: '#F1F5F9' }}>{hoursLeft} {t('ui.hoursLowerUnit')}</strong>
          <input type="range" min={4} max={30} value={hoursLeft} onChange={(e) => setHoursLeft(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.currentSalesLabel')} <strong style={{ color: '#F1F5F9' }}>{bookedSeats} / 449</strong>
          <input type="range" min={80} max={420} value={bookedSeats} onChange={(e) => setBookedSeats(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.listPriceLabel')} <strong style={{ color: '#F1F5F9' }}>{rackFare} €</strong>
          <input type="range" min={26} max={56} value={rackFare} onChange={(e) => setRackFare(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.minNetMarginLabel')} <strong style={{ color: '#F1F5F9' }}>{minMargin} €</strong>
          <input type="range" min={8} max={24} value={minMargin} onChange={(e) => setMinMargin(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #38BDF8' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.recommendedClosedPrice')}</div>
          <div data-testid="flash-proposed-fare" style={{ fontSize: '19px', fontWeight: 700, color: '#F1F5F9', marginTop: '3px' }}>
            {plan.proposedFlashFareEur.toFixed(2)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.netContribPerSeat')}{plan.netContributionPerSeatEur.toFixed(2)} €</div>
        </div>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #6366F1' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.b2bAllotmentToOpen')}</div>
          <div style={{ fontSize: '19px', fontWeight: 700, color: '#38BDF8', marginTop: '3px' }}>
            {plan.recommendedFlashAllotmentSeats} {t('ui.seatsTitleUnit')}
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{t('ui.currentOccupancyPct')}{plan.currentLoadPct}</div>
        </div>
        <div style={{ background: 'rgba(11, 20, 38, 0.84)', padding: '10px', borderRadius: '7px', borderTop: '3px solid #34D399' }}>
          <div style={{ fontSize: '11px', color: '#94A3B8' }}>{t('ui.recoverableRevenue')}</div>
          <div style={{ fontSize: '19px', fontWeight: 700, color: '#34D399', marginTop: '3px' }}>
            +{plan.expectedRecoveredRevenueEur.toLocaleString('tr-TR')} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>{plan.triggered ? 'Kurtarma Penceresi Aktif' : 'Tetiklenmedi'}</div>
        </div>
      </div>

      <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid rgba(148, 179, 214, 0.16)', borderRadius: '8px', padding: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
        <div data-testid="flash-whatsapp-copy" style={{ fontSize: '11.5px', color: '#CBD5E1', lineHeight: 1.45 }}>
          {plan.whatsappOfferText}
        </div>
        <button
          type="button"
          data-testid="flash-dispatch-btn"
          disabled={!plan.triggered}
          onClick={() => setSentNotice('B2B & VIP kapalı devre teklif metni gönderime hazırlandı.')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: plan.triggered ? 'var(--caelus-accent-btn-gradient)' : 'rgba(30, 41, 59, 0.55)',
            color: plan.triggered ? '#F8FAFC' : '#94A3B8',
            border: plan.triggered ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.16)',
            borderRadius: '6px',
            padding: '7px 11px',
            fontSize: '11px',
            fontWeight: 700,
            cursor: plan.triggered ? 'pointer' : 'not-allowed',
            whiteSpace: 'nowrap',
          }}
        >
          <Send size={12} /> {t('ui.prepareOfferBtn')}
        </button>
      </div>
      {sentNotice && <div style={{ fontSize: '11px', color: '#34D399' }}>{sentNotice}</div>}
    </section>
  );
};
