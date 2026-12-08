/**
 * CAELUS OS — Task 26: Agency & Passenger Churn Leak Radar (`RetentionLeakRadar.tsx`)
 *
 * Surfaces agencies shifting booking volume over the last 30 days, departure windows
 * losing share on small price gaps, and non-returning passenger segments.
 */

import React, { useMemo, useState } from 'react';
import { Radar, ShieldAlert } from 'lucide-react';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export type ChurnLeakCategory = 'agency_shift' | 'price_gap_hour' | 'non_returning_segment';

export type ChurnSeverity = 'Critical' | 'High' | 'Medium' | 'Kritik' | 'Yüksek' | 'Orta';

export interface RetentionLeakSignal {
  id: string;
  category: ChurnLeakCategory;
  categoryLabelTr: string;
  entityNameTr: string;
  metricDropTr: string;
  monthlyRevenueAtRiskEur: number;
  rootCauseTr: string;
  winBackActionTr: string;
  severity: ChurnSeverity;
}

const LEAK_LOCALIZED: Record<
  string,
  {
    categoryLabel: { tr: string; en: string; el: string; fr: string };
    entityName: { tr: string; en: string; el: string; fr: string };
    metricDrop: { tr: string; en: string; el: string; fr: string };
    rootCause: { tr: string; en: string; el: string; fr: string };
    winBackAction: { tr: string; en: string; el: string; fr: string };
    severity: { tr: ChurnSeverity; en: ChurnSeverity };
  }
> = {
  'leak-ag-1': {
    categoryLabel: {
      tr: 'Acente Hacim Kayması (30 Gün)',
      en: 'Agency Volume Shift (30 Days)',
      el: 'Μετατόπιση Όγκου Πρακτορείου (30 Ημέρες)',
      fr: 'Transfert de volume agence (30 jours)',
    },
    entityName: {
      tr: 'Ege Güneşi Turizm & Bilet Acentesi',
      en: 'Aegean Sun Travel & Ticketing Agency',
      el: 'Aegean Sun Travel & Ticketing Agency',
      fr: 'Aegean Sun Voyages & Billetterie',
    },
    metricDrop: {
      tr: '-38% bilet hacmi (410 → 254 pax/ay)',
      en: '-38% ticket volume (410 → 254 pax/mo)',
      el: '-38% όγκος εισιτηρίων (410 → 254 επιβ./μήνα)',
      fr: '-38% volume billets (410 → 254 pax/mois)',
    },
    rootCause: {
      tr: 'Rakip operatör son 3 haftada +%3 kademeli komisyon ve 7 gün geç ödeme vadesi sundu.',
      en: 'Rival operator offered +3% tiered commission and 7-day extended settlement over the past 3 weeks.',
      el: 'Ο ανταγωνιστής προσέφερε +3% κλιμακωτή προμήθεια και 7 ημέρες επιπλέον πίστωση.',
      fr: 'Le concurrent a offert +3% de commission par palier et 7 jours de délai de règlement supplémentaires.',
    },
    winBackAction: {
      tr: 'Haftalık 100 koltuk üstü +%2 performans primi ve anında B2B teklif kiti gönderin.',
      en: 'Dispatch an instant B2B proposal kit with +2% performance bonus above 100 seats/week.',
      el: 'Αποστείλετε άμεση προσφορά B2B με +2% μπόνους απόδοσης άνω των 100 θέσεων/εβδ.',
      fr: 'Envoyez une offre B2B immédiate avec bonus performance +2% au-delà de 100 sièges/semaine.',
    },
    severity: { tr: 'Kritik', en: 'Critical' },
  },
  'leak-hr-1': {
    categoryLabel: {
      tr: 'Küçük Fiyat Farklı Saat Kaçağı',
      en: 'Narrow Price-Gap Departure Leak',
      el: 'Διαρροή Ώρας από Μικρή Διαφορά Τιμής',
      fr: 'Fuite horaire sur faible écart de prix',
    },
    entityName: {
      tr: 'Salı & Perşembe 08:00 Sığacık Kalkışı',
      en: 'Tue & Thu 08:00 Sigacik Departure',
      el: 'Τρίτη & Πέμπτη 08:00 Αναχώρηση Sigacik',
      fr: 'Départ Sigacik mar & jeu 08:00',
    },
    metricDrop: {
      tr: 'Rakip 3 € daha ucuz (35 € vs 38 €)',
      en: 'Rival 3 € cheaper (35 € vs 38 €)',
      el: 'Ανταγωνιστής 3 € φθηνότερος (35 € έναντι 38 €)',
      fr: 'Concurrent 3 € moins cher (35 € vs 38 €)',
    },
    rootCause: {
      tr: 'Fiyat hassas günübirlikçi aramalarında ilk ekranda 3 € fark nedeniyle %22 tıklama kaybı.',
      en: '22% first-screen click loss among price-sensitive day-trippers due to a 3 € headline gap.',
      el: 'Απώλεια 22% σε αναζητήσεις ημερήσιων εκδρομέων λόγω διαφοράς 3 €.',
      fr: 'Perte de 22% de clics chez les excursionnistes sensibles au prix sur un écart affiché de 3 €.',
    },
    winBackAction: {
      tr: 'Sadece Salı-Perşembe web erken alımında ücretsiz kahve + 35 € eşleme kampanyası açın.',
      en: 'Launch a Tue–Thu early-web 35 € price match with complimentary onboard coffee.',
      el: 'Ενεργοποιήστε πρόωρη web τιμή 35 € Τρίτης-Πέμπτης με δωρεάν καφέ εν πλω.',
      fr: 'Activez une offre web anticipée mar–jeu à 35 € avec café offert à bord.',
    },
    severity: { tr: 'Yüksek', en: 'High' },
  },
  'leak-seg-1': {
    categoryLabel: {
      tr: 'Tekrar Gelmeyen Yolcu Segmenti',
      en: 'Non-Returning Passenger Segment',
      el: 'Μη Επαναλαμβανόμενο Τμήμα Επιβατών',
      fr: 'Segment passagers sans réachat',
    },
    entityName: {
      tr: 'İlk Kez Geçen Hafta Sonu Günübirlikçileri',
      en: 'First-Time Weekend Day-Trippers',
      el: 'Πρωτοεμφανιζόμενοι Ημερήσιοι Εκδρομείς Σαββατοκύριακου',
      fr: 'Primo-excursionnistes du week-end',
    },
    metricDrop: {
      tr: '90 gün tekrar dönüş oranı %11 (hedef %28)',
      en: '90-day repeat rate 11% (target 28%)',
      el: 'Ποσοστό επιστροφής 90 ημερών 11% (στόχος 28%)',
      fr: 'Taux de retour à 90 jours 11% (cible 28%)',
    },
    rootCause: {
      tr: 'Samos varışında 34 dakikalık pasaport kuyruğu ve dönüş hatırlatma kuponu eksikliği.',
      en: '34-minute Samos arrival passport queue and no post-trip return voucher follow-up.',
      el: 'Ουρά διαβατηρίων 34 λεπτών στη Σάμο και έλλειψη κουπονιού επιστροφής.',
      fr: 'File passeports de 34 min à Samos et absence de bon de retour post-voyage.',
    },
    winBackAction: {
      tr: 'Sefer sonrası 48 saat içinde e-posta/WhatsApp ile %10 ikinci geçiş kuponu gönderin.',
      en: 'Send a 10% second-crossing voucher via email/WhatsApp within 48h post-sailing.',
      el: 'Αποστείλετε κουπόνι 10% για δεύτερο ταξίδι εντός 48 ωρών μέσω email/WhatsApp.',
      fr: 'Envoyez un bon de 10% pour une deuxième traversée sous 48h par e-mail/WhatsApp.',
    },
    severity: { tr: 'Yüksek', en: 'High' },
  },
  'leak-ag-2': {
    categoryLabel: {
      tr: 'Acente Hacim Kayması (30 Gün)',
      en: 'Agency Volume Shift (30 Days)',
      el: 'Μετατόπιση Όγκου Πρακτορείου (30 Ημέρες)',
      fr: 'Transfert de volume agence (30 jours)',
    },
    entityName: {
      tr: 'İzmir Marina Kurumsal Seyahat',
      en: 'Izmir Marina Corporate Travel',
      el: 'Izmir Marina Corporate Travel',
      fr: 'Izmir Marina Voyages d’Affaires',
    },
    metricDrop: {
      tr: '-24% iş yolcusu rezervasyonu',
      en: '-24% business traveler bookings',
      el: '-24% κρατήσεις επιχειρηματιών',
      fr: '-24% réservations voyageurs d’affaires',
    },
    rootCause: {
      tr: 'Akşam 17:30 dönüşünde VIP sessiz salon kontenjanı erken tükendi.',
      en: 'VIP quiet-lounge inventory sold out early on the 17:30 evening return sailing.',
      el: 'Εξάντληση θέσεων ήσυχου VIP σαλονιού στην επιστροφή των 17:30.',
      fr: 'Épuisement précoce des sièges salon calme VIP sur le retour de 17:30.',
    },
    winBackAction: {
      tr: 'Kurumsal acenteler için sefer başı 8 garantili VIP koltuk ayırın.',
      en: 'Ring-fence 8 guaranteed VIP seats per sailing for corporate travel agencies.',
      el: 'Δεσμεύστε 8 εγγυημένες θέσεις VIP ανά δρομολόγιο για εταιρικά πρακτορεία.',
      fr: 'Réservez 8 sièges VIP garantis par traversée pour les agences corporate.',
    },
    severity: { tr: 'Orta', en: 'Medium' },
  },
};

export function getInitialRetentionLeaks(locale?: ActiveLocaleCode): RetentionLeakSignal[] {
  const loc = locale ?? getActiveLocale();
  const base: Array<{ id: string; category: ChurnLeakCategory; monthlyRevenueAtRiskEur: number }> = [
    { id: 'leak-ag-1', category: 'agency_shift', monthlyRevenueAtRiskEur: 14800 },
    { id: 'leak-hr-1', category: 'price_gap_hour', monthlyRevenueAtRiskEur: 11200 },
    { id: 'leak-seg-1', category: 'non_returning_segment', monthlyRevenueAtRiskEur: 9400 },
    { id: 'leak-ag-2', category: 'agency_shift', monthlyRevenueAtRiskEur: 6100 },
  ];
  return base.map((item) => {
    const meta = LEAK_LOCALIZED[item.id];
    return {
      id: item.id,
      category: item.category,
      monthlyRevenueAtRiskEur: item.monthlyRevenueAtRiskEur,
      categoryLabelTr: pickLocaleText(meta.categoryLabel, loc),
      entityNameTr: pickLocaleText(meta.entityName, loc),
      metricDropTr: pickLocaleText(meta.metricDrop, loc),
      rootCauseTr: pickLocaleText(meta.rootCause, loc),
      winBackActionTr: pickLocaleText(meta.winBackAction, loc),
      severity: loc === 'tr' ? meta.severity.tr : meta.severity.en,
    };
  });
}

export const INITIAL_RETENTION_LEAKS: readonly RetentionLeakSignal[] =
  getInitialRetentionLeaks('en');

function isCriticalSeverity(sev: ChurnSeverity): boolean {
  return sev === 'Kritik' || sev === 'Critical';
}

export function summarizeRetentionLeaks(signals: readonly RetentionLeakSignal[]): {
  totalMonthlyAtRiskEur: number;
  criticalCount: number;
  byCategoryCount: Record<ChurnLeakCategory, number>;
} {
  const byCategoryCount: Record<ChurnLeakCategory, number> = {
    agency_shift: 0,
    price_gap_hour: 0,
    non_returning_segment: 0,
  };
  let totalMonthlyAtRiskEur = 0;
  let criticalCount = 0;

  for (const s of signals) {
    totalMonthlyAtRiskEur += s.monthlyRevenueAtRiskEur;
    if (isCriticalSeverity(s.severity)) criticalCount++;
    byCategoryCount[s.category]++;
  }

  return { totalMonthlyAtRiskEur, criticalCount, byCategoryCount };
}

export const RetentionLeakRadar: React.FC<{
  signals?: readonly RetentionLeakSignal[];
}> = ({ signals }) => {
  const { t, locale, intlLocale } = useI18n();
  const [filter, setFilter] = useState<'all' | ChurnLeakCategory>('all');
  const [activatedIds, setActivatedIds] = useState<string[]>([]);

  const resolvedSignals = useMemo(
    () =>
      signals
        ? signals.map((s) => {
            const meta = LEAK_LOCALIZED[s.id];
            if (!meta) return s;
            return {
              ...s,
              categoryLabelTr: pickLocaleText(meta.categoryLabel, locale),
              entityNameTr: pickLocaleText(meta.entityName, locale),
              metricDropTr: pickLocaleText(meta.metricDrop, locale),
              rootCauseTr: pickLocaleText(meta.rootCause, locale),
              winBackActionTr: pickLocaleText(meta.winBackAction, locale),
              severity: locale === 'tr' ? meta.severity.tr : meta.severity.en,
            };
          })
        : getInitialRetentionLeaks(locale),
    [signals, locale]
  );

  const summary = useMemo(() => summarizeRetentionLeaks(resolvedSignals), [resolvedSignals]);
  const visible = useMemo(
    () => (filter === 'all' ? resolvedSignals : resolvedSignals.filter((s) => s.category === filter)),
    [resolvedSignals, filter]
  );

  return (
    <section
      data-testid="retention-leak-radar"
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
          <Radar size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.retentionLeakTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.retentionLeakSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11.5px' }}>
          <div data-testid="retention-at-risk-total" style={{ color: '#FCA5A5', fontWeight: 700 }}>
            {t('ui.monthlyRevenueAtRisk')} {summary.totalMonthlyAtRiskEur.toLocaleString(intlLocale)} €
          </div>
          <div style={{ color: '#94A3B8' }}>{summary.criticalCount} {t('ui.criticalLeakSignals')}</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {(
          [
            {
              id: 'all',
              label: `${pickLocaleText({ tr: 'Tümü', en: 'All', el: 'Όλα', fr: 'Tous' }, locale)} (${resolvedSignals.length})`,
            },
            {
              id: 'agency_shift',
              label: `${pickLocaleText({ tr: 'Acente Kayması', en: 'Agency Shift', el: 'Μετατόπιση Πρακτορείου', fr: 'Transfert Agence' }, locale)} (${summary.byCategoryCount.agency_shift})`,
            },
            {
              id: 'price_gap_hour',
              label: `${pickLocaleText({ tr: 'Fiyat Farklı Saat', en: 'Price-Gap Hour', el: 'Ώρα Διαφοράς Τιμής', fr: 'Horaire Écart Prix' }, locale)} (${summary.byCategoryCount.price_gap_hour})`,
            },
            {
              id: 'non_returning_segment',
              label: `${pickLocaleText({ tr: 'Dönmeyen Segment', en: 'Non-Returning', el: 'Μη Επιστρέφοντες', fr: 'Sans Réachat' }, locale)} (${summary.byCategoryCount.non_returning_segment})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            style={{
              padding: '5px 9px',
              borderRadius: '6px',
              border: filter === tab.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.22)',
              background: filter === tab.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
              color: filter === tab.id ? '#F8FAFC' : '#CBD5E1',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {visible.map((sig) => {
          const done = activatedIds.includes(sig.id);
          const crit = isCriticalSeverity(sig.severity);
          return (
            <div
              key={sig.id}
              data-testid={`retention-leak-${sig.id}`}
              style={{
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid rgba(148, 179, 214, 0.16)',
                borderLeft: `3px solid ${crit ? '#F87171' : '#38BDF8'}`,
                borderRadius: '8px',
                padding: '10px 12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <ShieldAlert size={13} color={crit ? '#F87171' : '#38BDF8'} />
                  <span>{sig.entityNameTr}</span>
                </div>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#FCA5A5' }}>
                  -{sig.monthlyRevenueAtRiskEur.toLocaleString(intlLocale)} {t('ui.eurPerMonth')}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: '#CBD5E1', marginTop: '3px' }}>
                <strong>{sig.categoryLabelTr}:</strong> {sig.metricDropTr} — {sig.rootCauseTr}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '7px', gap: '8px' }}>
                <span style={{ fontSize: '11px', color: '#94A3B8' }}>
                  <strong style={{ color: '#38BDF8' }}>{t('ui.winbackLabel')}</strong> {sig.winBackActionTr}
                </span>
                <button
                  type="button"
                  onClick={() => setActivatedIds((prev) => (prev.includes(sig.id) ? prev : [...prev, sig.id]))}
                  style={{
                    background: done ? 'rgba(16, 185, 129, 0.20)' : 'var(--caelus-accent-btn-gradient)',
                    color: done ? '#34D399' : '#F8FAFC',
                    border: done ? '1px solid rgba(52, 211, 153, 0.4)' : '1px solid rgba(56, 189, 248, 0.45)',
                    borderRadius: '6px',
                    padding: '5px 9px',
                    fontSize: '10.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {done
                    ? pickLocaleText(
                        { tr: 'Aksiyon Kaydedildi', en: 'Action Logged', el: 'Καταχωρήθηκε Ενέργεια', fr: 'Action enregistrée' },
                        locale
                      )
                    : pickLocaleText(
                        { tr: 'Geri Kazanımı Başlat', en: 'Launch Win-Back', el: 'Έναρξη Επανάκτησης', fr: 'Lancer la reconquête' },
                        locale
                      )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
