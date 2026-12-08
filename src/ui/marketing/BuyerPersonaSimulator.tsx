/**
 * CAELUS OS — Task 23: "Passenger-Eye" Tariff Response Simulator (`BuyerPersonaSimulator.tsx`)
 *
 * Deterministically simulates purchase conversion and drop-off rates across 4 passenger
 * profiles (price-sensitive day-tripper, time-sensitive business traveler, car-boarding
 * family, tour operator) before publishing new fares or sailing schedules.
 */

import React, { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export type BuyerPersonaId = 'day_tripper' | 'business_traveler' | 'car_family' | 'tour_operator';

export interface TariffProposalInput {
  proposedOneWayFareEur: number;
  competitorFareEur: number;
  departureHour24: number; // 0..23 (e.g., 8 = 08:00)
  crossingMinutes: number;
  baseDemandPoolPax: number;
}

export interface PersonaReactionResult {
  id: BuyerPersonaId;
  nameTr: string;
  segmentSharePct: number;
  purchaseProbabilityPct: number;
  abandonmentRatePct: number;
  expectedPassengers: number;
  expectedRevenueEur: number;
  reactionSummaryTr: string;
}

export interface BuyerPersonaSimulationSummary {
  personas: [
    PersonaReactionResult,
    PersonaReactionResult,
    PersonaReactionResult,
    PersonaReactionResult,
  ];
  totalExpectedPassengers: number;
  weightedConversionPct: number;
  totalExpectedRevenueEur: number;
  verdictTr: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function simulateBuyerPersonaReactions(
  input: TariffProposalInput,
  locale?: ActiveLocaleCode
): BuyerPersonaSimulationSummary {
  const loc = locale ?? getActiveLocale();
  const priceGap = input.proposedOneWayFareEur - input.competitorFareEur;
  const isMorningPrime = input.departureHour24 >= 7 && input.departureHour24 <= 9;
  const isEveningPrime = input.departureHour24 >= 17 && input.departureHour24 <= 19;
  const speedBonus = clamp((75 - input.crossingMinutes) * 0.45, -15, 18);

  const specs: Array<{
    id: BuyerPersonaId;
    nameTr: string;
    share: number;
    baseBuy: number;
    priceSlope: number;
    timeBonus: number;
    speedMult: number;
    feedback: (buyPct: number) => string;
  }> = [
    {
      id: 'day_tripper',
      nameTr: pickLocaleText(
        {
          tr: 'Fiyat Hassas Günübirlikçi',
          en: 'Price-Sensitive Day-Tripper',
          el: 'Ευαίσθητος στην Τιμή Ημερήσιος Εκδρομέας',
          fr: 'Excursionniste sensible au prix',
        },
        loc
      ),
      share: 0.38,
      baseBuy: 72,
      priceSlope: 3.4,
      timeBonus: isMorningPrime ? 10 : -8,
      speedMult: 0.6,
      feedback: (p) =>
        p >= 60
          ? pickLocaleText(
              {
                tr: 'Fiyat ve sabah kalkış saati günübirlik geçiş için cazip.',
                en: 'Fare and morning departure window are attractive for same-day crossings.',
                el: 'Ο ναύλος και η πρωινή αναχώρηση είναι ελκυστικά για ημερήσια εκδρομή.',
                fr: 'Le tarif et le départ matinal sont attractifs pour un aller-retour journée.',
              },
              loc
            )
          : pickLocaleText(
              {
                tr: 'Rakibe göre fiyat farkı günübirlik yolcuda vazgeçmeyi hızlandırıyor.',
                en: 'Price premium over rival accelerates booking drop-off among day-trippers.',
                el: 'Η διαφορά τιμής από τον ανταγωνιστή επιταχύνει την εγκατάλειψη κράτησης.',
                fr: 'L’écart de prix face au concurrent accélère l’abandon chez les excursionnistes.',
              },
              loc
            ),
    },
    {
      id: 'business_traveler',
      nameTr: pickLocaleText(
        {
          tr: 'Zaman Hassas İş Yolcusu',
          en: 'Time-Sensitive Business Traveler',
          el: 'Ευαίσθητος στον Χρόνο Επιχειρηματίας',
          fr: 'Voyageur d’affaires sensible au temps',
        },
        loc
      ),
      share: 0.16,
      baseBuy: 78,
      priceSlope: 1.1,
      timeBonus: isMorningPrime || isEveningPrime ? 12 : -14,
      speedMult: 1.5,
      feedback: (p) =>
        p >= 68
          ? pickLocaleText(
              {
                tr: 'Hızlı geçiş ve iş saatine uygun kalkış nedeniyle fiyat artışı tolere ediliyor.',
                en: 'Fast crossing and prime business departure absorb moderate fare premiums.',
                el: 'Η ταχεία διάπλευση και η κατάλληλη ώρα αναχώρησης απορροφούν την αύξηση ναύλου.',
                fr: 'La traversée rapide et l’horaire affaires absorbent une hausse tarifaire modérée.',
              },
              loc
            )
          : pickLocaleText(
              {
                tr: 'Geçiş süresi veya kalkış saati aynı gün toplantı penceresini bozuyor.',
                en: 'Transit duration or departure slot disrupts the same-day meeting window.',
                el: 'Η διάρκεια ή η ώρα αναχώρησης δυσχεραίνει τις αυθημερόν συναντήσεις.',
                fr: 'La durée ou l’horaire de départ perturbe la fenêtre de réunion sur la journée.',
              },
              loc
            ),
    },
    {
      id: 'car_family',
      nameTr: pickLocaleText(
        {
          tr: 'Araçlı Aile Yolcusu',
          en: 'Car-Boarding Family',
          el: 'Οικογένεια με Όχημα',
          fr: 'Famille avec véhicule',
        },
        loc
      ),
      share: 0.24,
      baseBuy: 68,
      priceSlope: 2.3,
      timeBonus: input.departureHour24 >= 8 && input.departureHour24 <= 12 ? 8 : -6,
      speedMult: 0.8,
      feedback: (p) =>
        p >= 60
          ? pickLocaleText(
              {
                tr: 'Sabah rahat biniş penceresi aile dönüşümünü destekliyor.',
                en: 'Comfortable morning boarding slot supports family booking conversion.',
                el: 'Η άνετη πρωινή επιβίβαση ενισχύει τη μετατροπή οικογενειακών κρατήσεων.',
                fr: 'L’embarquement matinal confortable soutient la conversion des familles.',
              },
              loc
            )
          : pickLocaleText(
              {
                tr: 'Toplam aile bileti eşiği aşıldığı için alternatif saat/gün aranıyor.',
                en: 'Total family ticket outlay exceeds budget; families shop alternative days.',
                el: 'Το συνολικό οικογενειακό κόστος υπερβαίνει το όριο· αναζητούν εναλλακτική ημέρα.',
                fr: 'Le budget familial total est dépassé ; recherche de créneaux alternatifs.',
              },
              loc
            ),
    },
    {
      id: 'tour_operator',
      nameTr: pickLocaleText(
        {
          tr: 'Tur Operatörü & Grup Alıcısı',
          en: 'Tour Operator & Group Buyer',
          el: 'Τουρ Οπερέιτορ & Αγοραστής Γκρουπ',
          fr: 'Voyagiste & acheteur groupes',
        },
        loc
      ),
      share: 0.22,
      baseBuy: 74,
      priceSlope: 2.8,
      timeBonus: isMorningPrime ? 9 : -5,
      speedMult: 0.9,
      feedback: (p) =>
        p >= 62
          ? pickLocaleText(
              {
                tr: 'Grup kontenjan marjı korunuyor, haftalık blok rezervasyon güçlü.',
                en: 'Group allotment margin holds; weekly block bookings remain solid.',
                el: 'Το περιθώριο διάθεσης γκρουπ διατηρείται· ισχυρές εβδομαδιαίες κρατήσεις.',
                fr: 'La marge d’allotement groupe est préservée ; réservations hebdomadaires solides.',
              },
              loc
            )
          : pickLocaleText(
              {
                tr: 'B2B komisyon sonrası net tarife rakip paket fiyatının üzerinde kalıyor.',
                en: 'Net rate after B2B commission sits above rival tour-package pricing.',
                el: 'Ο καθαρός ναύλος μετά προμήθειας υπερβαίνει το πακέτο του ανταγωνιστή.',
                fr: 'Le tarif net après commission B2B dépasse le prix forfaitaire concurrent.',
              },
              loc
            ),
    },
  ];

  const personas = specs.map((sp) => {
    const rawBuy =
      sp.baseBuy - priceGap * sp.priceSlope + sp.timeBonus + speedBonus * sp.speedMult;
    const purchaseProbabilityPct = Number(clamp(rawBuy, 12, 95).toFixed(1));
    const abandonmentRatePct = Number((100 - purchaseProbabilityPct).toFixed(1));
    const pool = input.baseDemandPoolPax * sp.share;
    const expectedPassengers = Math.round((pool * purchaseProbabilityPct) / 100);
    const expectedRevenueEur = Math.round(expectedPassengers * input.proposedOneWayFareEur);

    return {
      id: sp.id,
      nameTr: sp.nameTr,
      segmentSharePct: Math.round(sp.share * 100),
      purchaseProbabilityPct,
      abandonmentRatePct,
      expectedPassengers,
      expectedRevenueEur,
      reactionSummaryTr: sp.feedback(purchaseProbabilityPct),
    };
  }) as [
    PersonaReactionResult,
    PersonaReactionResult,
    PersonaReactionResult,
    PersonaReactionResult,
  ];

  const totalExpectedPassengers = personas.reduce((s, p) => s + p.expectedPassengers, 0);
  const totalExpectedRevenueEur = personas.reduce((s, p) => s + p.expectedRevenueEur, 0);
  const weightedConversionPct = Number(
    ((totalExpectedPassengers / Math.max(1, input.baseDemandPoolPax)) * 100).toFixed(1)
  );

  const verdictTr =
    weightedConversionPct >= 66
      ? pickLocaleText(
          {
            tr: 'Yayına Hazır — Tüm ana yolcu segmentlerinde dengeli satın alma dönüşümü.',
            en: 'Ready to Publish — Balanced booking conversion across all core passenger segments.',
            el: 'Έτοιμο για Δημοσίευση — Ισορροπημένη μετατροπή σε όλα τα βασικά τμήματα επιβατών.',
            fr: 'Prêt à publier — Conversion équilibrée sur l’ensemble des segments passagers.',
          },
          loc
        )
      : weightedConversionPct >= 50
        ? pickLocaleText(
            {
              tr: 'Kısmi Direnç — Fiyat hassas segment için erken web/aile paketi ekleyin.',
              en: 'Partial Resistance — Add an early web or family bundle for price-sensitive segments.',
              el: 'Μερική Αντίσταση — Προσθέστε πρόωρο web ή οικογενειακό πακέτο.',
              fr: 'Résistance partielle — Ajoutez une offre web anticipée ou un forfait famille.',
            },
            loc
          )
        : pickLocaleText(
            {
              tr: 'Yüksek Vazgeçme Riski — Tarifeyi rakip eşiğine yaklaştırın veya kalkışı sabah 08:00 bandına çekin.',
              en: 'High Drop-Off Risk — Narrow the fare gap to rivals or shift departure toward the 08:00 morning band.',
              el: 'Υψηλός Κίνδυνος Εγκατάλειψης — Μειώστε τη διαφορά τιμής ή μετακινήστε την αναχώρηση στις 08:00.',
              fr: 'Risque d’abandon élevé — Rapprochez le tarif du concurrent ou déplacez le départ vers 08:00.',
            },
            loc
          );

  return {
    personas,
    totalExpectedPassengers,
    weightedConversionPct,
    totalExpectedRevenueEur,
    verdictTr,
  };
}

export const BuyerPersonaSimulator: React.FC = () => {
  const { t, locale, intlLocale } = useI18n();
  const [fare, setFare] = useState(38);
  const [rivalFare, setRivalFare] = useState(35);
  const [depHour, setDepHour] = useState(8);
  const [crossingMin, setCrossingMin] = useState(60);

  const sim = useMemo(
    () =>
      simulateBuyerPersonaReactions(
        {
          proposedOneWayFareEur: fare,
          competitorFareEur: rivalFare,
          departureHour24: depHour,
          crossingMinutes: crossingMin,
          baseDemandPoolPax: 449,
        },
        locale
      ),
    [fare, rivalFare, depHour, crossingMin, locale]
  );

  return (
    <section
      data-testid="buyer-persona-simulator"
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
          <Users size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.buyerPersonaTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.buyerPersonaSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="persona-revenue-total" style={{ color: '#34D399', fontWeight: 700 }}>
            {t('ui.expectedRevenueLabel')} {sim.totalExpectedRevenueEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ color: '#CBD5E1' }}>
            {t('ui.conversionPctLabel')}{sim.weightedConversionPct} ({sim.totalExpectedPassengers} {t('ui.paxCloseParen')}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', fontSize: '11px', color: '#CBD5E1' }}>
        <label>
          {t('ui.newTicketLabel')} <strong style={{ color: '#F1F5F9' }}>{fare} €</strong>
          <input type="range" min={24} max={58} value={fare} onChange={(e) => setFare(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.rivalTicketLabel')} <strong style={{ color: '#F1F5F9' }}>{rivalFare} €</strong>
          <input type="range" min={22} max={52} value={rivalFare} onChange={(e) => setRivalFare(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.departureTimeLabel')} <strong style={{ color: '#F1F5F9' }}>{String(depHour).padStart(2, '0')}:00</strong>
          <input type="range" min={6} max={21} value={depHour} onChange={(e) => setDepHour(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
        <label>
          {t('ui.crossingTimeLabel')} <strong style={{ color: '#F1F5F9' }}>{crossingMin} {t('ui.unitDk')}</strong>
          <input type="range" min={35} max={95} step={5} value={crossingMin} onChange={(e) => setCrossingMin(Number(e.target.value))} style={{ width: '100%', accentColor: '#38BDF8' }} />
        </label>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
        {sim.personas.map((p) => (
          <div
            key={p.id}
            data-testid={`persona-card-${p.id}`}
            style={{
              background: 'rgba(11, 20, 38, 0.84)',
              border: '1px solid rgba(148, 179, 214, 0.16)',
              borderLeft: `3px solid ${p.purchaseProbabilityPct >= 62 ? '#38BDF8' : '#F87171'}`,
              borderRadius: '8px',
              padding: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700 }}>
              <span style={{ color: '#F1F5F9' }}>{p.nameTr}</span>
              <span style={{ color: p.purchaseProbabilityPct >= 62 ? '#34D399' : '#FCA5A5' }}>{t('ui.purchasePctLabel')}{p.purchaseProbabilityPct}</span>
            </div>
            <div style={{ fontSize: '11px', color: '#94A3B8', marginTop: '4px' }}>
              {t('ui.dropoffPctLabel')}{p.abandonmentRatePct} {t('ui.estBullet')} {p.expectedPassengers} {t('ui.paxBulletSuffix')} {p.expectedRevenueEur.toLocaleString(intlLocale)} €
            </div>
            <div style={{ fontSize: '11px', color: '#CBD5E1', marginTop: '5px' }}>{p.reactionSummaryTr}</div>
          </div>
        ))}
      </div>

      <div style={{ background: 'rgba(11, 20, 38, 0.84)', borderLeft: '3px solid #38BDF8', padding: '9px 11px', borderRadius: '6px', fontSize: '12px', color: '#CBD5E1' }}>
        {sim.verdictTr}
      </div>
    </section>
  );
};
