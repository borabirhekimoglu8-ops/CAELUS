/**
 * CAELUS OS — Task 24: Automated Empty-Seat Recovery (`FlashYieldEngine.tsx`)
 *
 * When load factor falls below target 6–24h prior to departure, generates closed-loop
 * B2B/VIP recovery allotments and WhatsApp/email copy without ever breaching the margin floor.
 */

import React, { useMemo, useState } from 'react';
import { Lock, Send, ShieldCheck } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export interface FlashYieldInput {
  corridorLabel: string;
  departureTimeLabel: string;
  hoursToDeparture: number; // active window 6..24
  vesselCapacitySeats: number;
  currentBookedSeats: number;
  targetLoadPct: number;
  rackFareEur: number;
  variableCostPerPaxEur: number;
  minNetMarginPerPaxEur: number; // hard margin floor lock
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

export function evaluateFlashYieldRecovery(
  input: FlashYieldInput,
  locale?: ActiveLocaleCode
): FlashYieldOfferPlan {
  const loc = locale ?? getActiveLocale();
  const cap = Math.max(1, input.vesselCapacitySeats);
  const booked = Math.min(cap, Math.max(0, input.currentBookedSeats));
  const currentLoadPct = Number(((booked / cap) * 100).toFixed(1));
  const inFlashWindow = input.hoursToDeparture >= 6 && input.hoursToDeparture <= 24;
  const gapPct = input.targetLoadPct - currentLoadPct;
  const emptySeatsAvailable = cap - booked;

  const hardFloorFareEur = Number(
    (input.variableCostPerPaxEur + input.minNetMarginPerPaxEur).toFixed(2)
  );

  const triggered = inFlashWindow && gapPct > 0 && emptySeatsAvailable >= 10;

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
    ? pickLocaleText(
        {
          tr:
            `ACİL B2B & VIP KONTENJAN (${input.corridorLabel} • ${input.departureTimeLabel}): ` +
            `Kalkışa ${input.hoursToDeparture} saat kala ${recommendedFlashAllotmentSeats} koltuk özel kapalı devre tarife açıldı: ` +
            `Net ${proposedFlashFareEur.toFixed(2)} €/kişi (Liste ${input.rackFareEur} € yerine). Geçerlilik: 4 saat.`,
          en:
            `FLASH B2B & VIP ALLOTMENT (${input.corridorLabel} • ${input.departureTimeLabel}): ` +
            `${input.hoursToDeparture}h prior to departure, ${recommendedFlashAllotmentSeats} seats released under closed-loop tariff: ` +
            `Net ${proposedFlashFareEur.toFixed(2)} €/pax (rack ${input.rackFareEur} €). Valid for 4 hours.`,
          el:
            `ΕΠΕΙΓΟΥΣΑ ΔΙΑΘΕΣΗ B2B & VIP (${input.corridorLabel} • ${input.departureTimeLabel}): ` +
            `${input.hoursToDeparture} ώρες πριν την αναχώρηση, ${recommendedFlashAllotmentSeats} θέσεις σε κλειστό ναύλο: ` +
            `Καθαρά ${proposedFlashFareEur.toFixed(2)} €/επιβ. (αντί ${input.rackFareEur} €). Ισχύς: 4 ώρες.`,
          fr:
            `ALLOTEMENT FLASH B2B & VIP (${input.corridorLabel} • ${input.departureTimeLabel}) : ` +
            `À ${input.hoursToDeparture}h du départ, ${recommendedFlashAllotmentSeats} sièges ouverts en tarif fermé : ` +
            `Net ${proposedFlashFareEur.toFixed(2)} €/pax (public ${input.rackFareEur} €). Validité : 4 heures.`,
        },
        loc
      )
    : pickLocaleText(
        {
          tr: `${input.corridorLabel} (${input.departureTimeLabel}) seferi hedefte (%${currentLoadPct}); son dakika indirim gerekmiyor.`,
          en: `${input.corridorLabel} (${input.departureTimeLabel}) sailing is on target (${currentLoadPct}%); no last-minute discount required.`,
          el: `Το δρομολόγιο ${input.corridorLabel} (${input.departureTimeLabel}) βρίσκεται στον στόχο (${currentLoadPct}%)· δεν απαιτείται έκπτωση.`,
          fr: `La traversée ${input.corridorLabel} (${input.departureTimeLabel}) est dans la cible (${currentLoadPct}%) ; aucune remise requise.`,
        },
        loc
      );

  const emailOfferSubject = pickLocaleText(
    {
      tr: `Kapalı Devre B2B Son Dakika Kontenjanı — ${input.corridorLabel} (${input.departureTimeLabel})`,
      en: `Closed-Loop B2B Last-Minute Allotment — ${input.corridorLabel} (${input.departureTimeLabel})`,
      el: `Κλειστή Διάθεση B2B Τελευταίας Στιγμής — ${input.corridorLabel} (${input.departureTimeLabel})`,
      fr: `Allotement B2B dernière minute en circuit fermé — ${input.corridorLabel} (${input.departureTimeLabel})`,
    },
    loc
  );

  const emailOfferBody = pickLocaleText(
    {
      tr:
        `Sayın İş Ortağımız,\n\n${input.corridorLabel} hattındaki ${input.departureTimeLabel} seferimiz için kalkışa ${input.hoursToDeparture} saat kala ` +
        `yalnız seçili B2B acente ve VIP listemize özel ${recommendedFlashAllotmentSeats} koltukluk kapalı devre kontenjan açılmıştır.\n` +
        `- Özel Net Tarife: ${proposedFlashFareEur.toFixed(2)} € (Liste fiyatı: ${input.rackFareEur} €)\n` +
        `- Hızlı teyit ve e-Manifesto yüklemesi için portal üzerinden rezervasyon yapabilirsiniz.\n\nSaygılarımızla,\nGelir Yönetimi Masası`,
      en:
        `Dear Partner,\n\nWith ${input.hoursToDeparture} hours remaining before our ${input.departureTimeLabel} departure on ${input.corridorLabel}, ` +
        `a closed-loop allotment of ${recommendedFlashAllotmentSeats} seats has been unlocked exclusively for selected B2B agencies and VIP accounts.\n` +
        `- Exclusive Net Rate: ${proposedFlashFareEur.toFixed(2)} € (Rack fare: ${input.rackFareEur} €)\n` +
        `- Book directly via the partner portal for instant confirmation and e-Manifest upload.\n\nBest regards,\nRevenue Management Desk`,
      el:
        `Αγαπητέ Συνεργάτη,\n\n${input.hoursToDeparture} ώρες πριν το δρομολόγιο ${input.departureTimeLabel} στη γραμμή ${input.corridorLabel}, ` +
        `ανοίξαμε κλειστή διάθεση ${recommendedFlashAllotmentSeats} θέσεων αποκλειστικά για επιλεγμένα πρακτορεία B2B και VIP.\n` +
        `- Ειδικός Καθαρός Ναύλος: ${proposedFlashFareEur.toFixed(2)} € (Τιμή καταλόγου: ${input.rackFareEur} €)\n` +
        `- Κάντε κράτηση μέσω της πύλης για άμεση επιβεβαίωση και e-Manifest.\n\nΜε εκτίμηση,\nΤμήμα Διαχείρισης Εσόδων`,
      fr:
        `Cher partenaire,\n\nÀ ${input.hoursToDeparture} heures de notre départ ${input.departureTimeLabel} sur ${input.corridorLabel}, ` +
        `un allotement fermé de ${recommendedFlashAllotmentSeats} sièges est ouvert exclusivement pour nos agences B2B et comptes VIP.\n` +
        `- Tarif net dédié : ${proposedFlashFareEur.toFixed(2)} € (Tarif public : ${input.rackFareEur} €)\n` +
        `- Réservez via le portail partenaire pour confirmation immédiate et dépôt e-Manifest.\n\nCordialement,\nDirection Revenue Management`,
    },
    loc
  );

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
  const { t, locale, intlLocale } = useI18n();
  const [hoursLeft, setHoursLeft] = useState(12);
  const [bookedSeats, setBookedSeats] = useState(205);
  const [rackFare, setRackFare] = useState(38);
  const [minMargin, setMinMargin] = useState(14);
  const [sentNotice, setSentNotice] = useState('');

  const plan = useMemo(
    () =>
      evaluateFlashYieldRecovery(
        {
          corridorLabel: pickLocaleText(
            {
              tr: 'Sığacık (TRSEF) – Samos (GRSMI)',
              en: 'Sigacik (TRSEF) – Samos (GRSMI)',
              el: 'Sigacik (TRSEF) – Samos (GRSMI)',
              fr: 'Sigacik (TRSEF) – Samos (GRSMI)',
            },
            locale
          ),
          departureTimeLabel: pickLocaleText(
            {
              tr: 'Yarın 08:00',
              en: 'Tomorrow 08:00',
              el: 'Αύριο 08:00',
              fr: 'Demain 08:00',
            },
            locale
          ),
          hoursToDeparture: hoursLeft,
          vesselCapacitySeats: 449,
          currentBookedSeats: bookedSeats,
          targetLoadPct: 68,
          rackFareEur: rackFare,
          variableCostPerPaxEur: 9.5,
          minNetMarginPerPaxEur: minMargin,
        },
        locale
      ),
    [hoursLeft, bookedSeats, rackFare, minMargin, locale]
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
            +{plan.expectedRecoveredRevenueEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ fontSize: '10.5px', color: '#CBD5E1' }}>
            {plan.triggered
              ? pickLocaleText(
                  { tr: 'Kurtarma Penceresi Aktif', en: 'Recovery Window Active', el: 'Παράθυρο Ανάκτησης Ενεργό', fr: 'Fenêtre de récupération active' },
                  locale
                )
              : pickLocaleText(
                  { tr: 'Tetiklenmedi', en: 'Not Triggered', el: 'Μη Ενεργοποιημένο', fr: 'Non déclenché' },
                  locale
                )}
          </div>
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
          onClick={() =>
            setSentNotice(
              pickLocaleText(
                {
                  tr: 'B2B & VIP kapalı devre teklif metni gönderime hazırlandı.',
                  en: 'Closed-loop B2B & VIP recovery offer prepared for dispatch.',
                  el: 'Η κλειστή προσφορά B2B & VIP ετοιμάστηκε για αποστολή.',
                  fr: 'L’offre fermée B2B & VIP est prête pour diffusion.',
                },
                locale
              )
            )
          }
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
