/**
 * CAELUS OS — Task 20: Passenger Journey & Touchpoint Map (`PassengerJourneyMap.tsx`)
 *
 * Maps wait times, satisfaction scores, ancillary spend, and bottleneck impact across 6
 * end-to-end passenger touchpoints from ticket purchase to arrival transfer.
 */

import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Footprints } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export interface PassengerJourneyStage {
  id: string;
  order: number;
  labelTr: string;
  avgWaitMinutes: number;
  targetWaitMinutes: number;
  satisfactionScore: number; // 0-100
  ancillarySpendEurPerPax: number;
  improvementActionTr: string;
}

export interface JourneyBottleneckAudit {
  totalWaitMinutes: number;
  avgSatisfactionScore: number;
  primaryBottleneck: PassengerJourneyStage;
  totalAncillaryEurPerPax: number;
  recoverableWaitMinutes: number;
}

const STAGE_LOCALIZED: Record<
  string,
  {
    label: { tr: string; en: string; el: string; fr: string };
    action: { tr: string; en: string; el: string; fr: string };
  }
> = {
  ticket_purchase: {
    label: { tr: '1. Bilet Alımı', en: '1. Ticket Purchase', el: '1. Αγορά Εισιτηρίου', fr: '1. Achat billet' },
    action: {
      tr: 'Tek ekranlı QR bilet ve pasaport tarama ile ödeme süresini 2 dakikanın altına çekin.',
      en: 'Cut checkout time under 2 minutes with single-screen QR ticketing and passport scan.',
      el: 'Μειώστε τον χρόνο πληρωμής κάτω από 2 λεπτά με QR εισιτήριο και σάρωση διαβατηρίου.',
      fr: 'Réduisez le paiement sous 2 minutes grâce au billet QR mono-écran et au scan passeport.',
    },
  },
  port_entry: {
    label: { tr: '2. Liman Girişi', en: '2. Port Entry', el: '2. Είσοδος Λιμένα', fr: '2. Accès port' },
    action: {
      tr: 'Acente grupları ve bireysel yolcular için ayrılmış hızlı giriş şeridi açın.',
      en: 'Open dedicated fast-track entry lanes separating agency groups from individual passengers.',
      el: 'Δημιουργήστε ξεχωριστές λωρίδες ταχείας εισόδου για γκρουπ πρακτορείων και μεμονωμένους επιβάτες.',
      fr: 'Ouvrez une file rapide dédiée séparant les groupes agences des passagers individuels.',
    },
  },
  passport_queue: {
    label: { tr: '3. Pasaport Kuyruğu', en: '3. Passport Queue', el: '3. Ουρά Διαβατηρίων', fr: '3. Contrôle passeports' },
    action: {
      tr: 'Kalkıştan 48 saat önce e-Manifesto ve kapıda vize ön onayıyla gişe işlem süresini %55 kısaltın.',
      en: 'Cut booth processing time by 55% with 48h advance e-Manifest and visa-on-arrival pre-clearance.',
      el: 'Μειώστε τον χρόνο ελέγχου κατά 55% με e-Manifest 48 ωρών και προέγκριση βίζας πύλης.',
      fr: 'Réduisez le temps de contrôle de 55% grâce au pré-dépôt e-Manifest 48h et pré-visa.',
    },
  },
  boarding: {
    label: { tr: '4. Gemiye Biniş', en: '4. Vessel Boarding', el: '4. Επιβίβαση', fr: '4. Embarquement' },
    action: {
      tr: 'VIP ve öncelikli biniş koridoruyla iki koldan rampa binişi uygulayın.',
      en: 'Run dual-lane ramp boarding with a dedicated VIP and priority boarding lane.',
      el: 'Εφαρμόστε διπλή λωρίδα επιβίβασης ράμπας με ξεχωριστή είσοδο VIP.',
      fr: 'Activez l’embarquement double flux sur rampe avec couloir VIP prioritaire.',
    },
  },
  onboard_spend: {
    label: { tr: '5. Gemi İçi Harcama', en: '5. Onboard Spend', el: '5. Δαπάνη Εν Πλω', fr: '5. Dépenses à bord' },
    action: {
      tr: 'Koltuktan QR sipariş ve gümrüksüz ön sipariş paketiyle yolcu başı yan geliri +3,5 € artırın.',
      en: 'Lift ancillary spend by +3.5 € per pax via at-seat QR ordering and duty-free pre-order bundles.',
      el: 'Αυξήστε τα παρεπόμενα έσοδα κατά +3,5 €/επιβ. με παραγγελία QR από τη θέση και προπαραγγελία duty-free.',
      fr: 'Augmentez le revenu auxiliaire de +3,5 €/pax via commande QR au siège et précommande duty-free.',
    },
  },
  arrival_transfer: {
    label: { tr: '6. Varış Transferi', en: '6. Arrival Transfer', el: '6. Μεταφορά Άφιξης', fr: '6. Transfert arrivée' },
    action: {
      tr: 'Bilete entegre ada servisi ve önceden eşleştirilmiş transfer araçlarıyla rıhtım beklemesini azaltın.',
      en: 'Reduce quay wait times with ticket-integrated island shuttles and pre-matched transfer coaches.',
      el: 'Μειώστε την αναμονή στην προβλήτα με συνδυασμένα λεωφορεία μεταφοράς ενσωματωμένα στο εισιτήριο.',
      fr: 'Réduisez l’attente à quai avec des navettes insulaires intégrées au billet et pré-affectées.',
    },
  },
};

export function getDefaultPassengerJourney(locale?: ActiveLocaleCode): PassengerJourneyStage[] {
  const loc = locale ?? getActiveLocale();
  const base: Array<Omit<PassengerJourneyStage, 'labelTr' | 'improvementActionTr'>> = [
    { id: 'ticket_purchase', order: 1, avgWaitMinutes: 4, targetWaitMinutes: 3, satisfactionScore: 86, ancillarySpendEurPerPax: 2.5 },
    { id: 'port_entry', order: 2, avgWaitMinutes: 11, targetWaitMinutes: 6, satisfactionScore: 74, ancillarySpendEurPerPax: 0 },
    { id: 'passport_queue', order: 3, avgWaitMinutes: 34, targetWaitMinutes: 12, satisfactionScore: 52, ancillarySpendEurPerPax: 0 },
    { id: 'boarding', order: 4, avgWaitMinutes: 9, targetWaitMinutes: 6, satisfactionScore: 81, ancillarySpendEurPerPax: 1.8 },
    { id: 'onboard_spend', order: 5, avgWaitMinutes: 6, targetWaitMinutes: 4, satisfactionScore: 83, ancillarySpendEurPerPax: 9.4 },
    { id: 'arrival_transfer', order: 6, avgWaitMinutes: 18, targetWaitMinutes: 8, satisfactionScore: 68, ancillarySpendEurPerPax: 4.2 },
  ];
  return base.map((st) => ({
    id: st.id,
    order: st.order,
    avgWaitMinutes: st.avgWaitMinutes,
    targetWaitMinutes: st.targetWaitMinutes,
    satisfactionScore: st.satisfactionScore,
    ancillarySpendEurPerPax: st.ancillarySpendEurPerPax,
    labelTr: pickLocaleText(STAGE_LOCALIZED[st.id].label, loc),
    improvementActionTr: pickLocaleText(STAGE_LOCALIZED[st.id].action, loc),
  }));
}

export const DEFAULT_PASSENGER_JOURNEY: readonly PassengerJourneyStage[] =
  getDefaultPassengerJourney('en');

export function analyzePassengerJourney(
  stages: readonly PassengerJourneyStage[]
): JourneyBottleneckAudit {
  const totalWaitMinutes = stages.reduce((s, st) => s + st.avgWaitMinutes, 0);
  const avgSatisfactionScore = Number(
    (stages.reduce((s, st) => s + st.satisfactionScore, 0) / Math.max(1, stages.length)).toFixed(1)
  );
  const totalAncillaryEurPerPax = Number(
    stages.reduce((s, st) => s + st.ancillarySpendEurPerPax, 0).toFixed(2)
  );
  const recoverableWaitMinutes = stages.reduce(
    (s, st) => s + Math.max(0, st.avgWaitMinutes - st.targetWaitMinutes),
    0
  );

  const primaryBottleneck = [...stages].sort((a, b) => {
    const scoreA = (a.avgWaitMinutes - a.targetWaitMinutes) * 2 + (100 - a.satisfactionScore);
    const scoreB = (b.avgWaitMinutes - b.targetWaitMinutes) * 2 + (100 - b.satisfactionScore);
    return scoreB - scoreA;
  })[0];

  return {
    totalWaitMinutes,
    avgSatisfactionScore,
    primaryBottleneck,
    totalAncillaryEurPerPax,
    recoverableWaitMinutes,
  };
}

export const PassengerJourneyMap: React.FC<{
  initialStages?: readonly PassengerJourneyStage[];
}> = ({ initialStages = DEFAULT_PASSENGER_JOURNEY }) => {
  const { t, locale } = useI18n();
  const [stages, setStages] = useState<PassengerJourneyStage[]>([...initialStages]);
  const [selectedId, setSelectedId] = useState<string>(initialStages[2]?.id ?? initialStages[0].id);

  const localizedStages = useMemo(
    () =>
      stages.map((st) => {
        const meta = STAGE_LOCALIZED[st.id];
        if (!meta) return st;
        return {
          ...st,
          labelTr: pickLocaleText(meta.label, locale),
          improvementActionTr: pickLocaleText(meta.action, locale),
        };
      }),
    [stages, locale]
  );

  const audit = useMemo(() => analyzePassengerJourney(localizedStages), [localizedStages]);
  const selected = localizedStages.find((s) => s.id === selectedId) ?? audit.primaryBottleneck;

  return (
    <section
      data-testid="passenger-journey-map"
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
          <Footprints size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.paxJourneyTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.paxJourneySubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div style={{ color: '#F1F5F9', fontWeight: 700 }}>
            {t('ui.totalWaitLabel')} {audit.totalWaitMinutes} {t('ui.minRecoverableOpen')}{audit.recoverableWaitMinutes} {t('ui.minCloseParen')}
          </div>
          <div style={{ color: '#CBD5E1' }}>
            {t('ui.avgSatisfactionLabel')} {audit.avgSatisfactionScore}{t('ui.outOf100Ancillary')} {audit.totalAncillaryEurPerPax} {t('ui.eurPerPaxCompact')}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '6px' }}>
        {localizedStages.map((st, idx) => {
          const isBottleneck = st.id === audit.primaryBottleneck.id;
          const isSelected = st.id === selected.id;
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`journey-stage-${st.id}`}
              onClick={() => setSelectedId(st.id)}
              style={{
                background: isSelected ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
                border: `1px solid ${isBottleneck ? '#F87171' : 'rgba(148, 179, 214, 0.20)'}`,
                borderTop: `3px solid ${isBottleneck ? '#F87171' : '#38BDF8'}`,
                borderRadius: '8px',
                padding: '9px 7px',
                color: isSelected ? '#F8FAFC' : '#F1F5F9',
                textAlign: 'left',
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: isSelected ? '#F8FAFC' : '#CBD5E1' }}>{st.labelTr}</div>
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '4px' }}>{st.avgWaitMinutes} {t('ui.unitDk')}</div>
              <div style={{ fontSize: '10px', color: isSelected ? '#E2E8F0' : '#94A3B8' }}>{t('ui.satisfactionLabel')} {st.satisfactionScore}/100</div>
              {idx < localizedStages.length - 1 && (
                <ArrowRight size={10} color={isSelected ? '#F8FAFC' : '#38BDF8'} style={{ position: 'absolute', right: '4px', top: '8px' }} />
              )}
            </button>
          );
        })}
      </div>

      <div
        data-testid="journey-bottleneck-detail"
        style={{
          background: 'rgba(11, 20, 38, 0.84)',
          border: '1px solid rgba(148, 179, 214, 0.16)',
          borderLeft: '3px solid #F87171',
          borderRadius: '7px',
          padding: '11px 12px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
        }}
      >
        <div>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '5px' }}>
            <AlertCircle size={13} color="#F87171" />
            <span>
              {selected.labelTr}{' '}
              {selected.id === audit.primaryBottleneck.id
                ? pickLocaleText(
                    {
                      tr: '(1 Numaralı Darboğaz)',
                      en: '(#1 Bottleneck)',
                      el: '(#1 Σημείο Συμφόρησης)',
                      fr: '(Goulot n°1)',
                    },
                    locale
                  )
                : ''}
            </span>
          </div>
          <div style={{ fontSize: '11.5px', color: '#CBD5E1', marginTop: '4px' }}>
            {selected.improvementActionTr}
          </div>
        </div>
        <button
          type="button"
          data-testid="journey-apply-fix-btn"
          onClick={() => {
            setStages((prev) =>
              prev.map((s) =>
                s.id === selected.id
                  ? {
                      ...s,
                      avgWaitMinutes: s.targetWaitMinutes,
                      satisfactionScore: Math.min(96, s.satisfactionScore + 16),
                    }
                  : s
              )
            );
          }}
          style={{
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '6px',
            padding: '7px 10px',
            fontSize: '11px',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {t('ui.simulateImprovementBtn')}
        </button>
      </div>
    </section>
  );
};
