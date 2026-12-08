/**
 * CAELUS OS — Task 25: 5-Card Executive Storyboard Player (`ExecutiveStoryboard.tsx`)
 *
 * Plays a structured 5-step boardroom narrative:
 *   1. Situation → 2. Rival Move → 3. Hidden Risk → 4. Opportunity → 5. Single Recommended Decision
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Presentation } from 'lucide-react';
import {
  getActiveIntlLocale,
  getActiveLocale,
  pickLocaleText,
  useI18n,
} from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

export type StoryCardStepId = 'situation' | 'competitor_move' | 'hidden_risk' | 'opportunity' | 'single_decision';

export interface ExecutiveStoryCard {
  stepNumber: 1 | 2 | 3 | 4 | 5;
  id: StoryCardStepId;
  stageLabelTr: string;
  headlineTr: string;
  narrativeTr: string;
  primaryMetricLabelTr: string;
  primaryMetricValue: string;
  accentColor: string;
}

export function buildDefaultExecutiveStory(
  params?: {
    corridorLabel?: string;
    annualEbitdaEur?: number;
    competitorCutFareEur?: number;
    redTeamRiskEur?: number;
    whiteSpaceGainEur?: number;
  },
  locale?: ActiveLocaleCode
): [
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
  ExecutiveStoryCard,
] {
  const loc = locale ?? getActiveLocale();
  const intlLoc = getActiveIntlLocale(loc);
  const corridor =
    params?.corridorLabel ??
    pickLocaleText(
      {
        tr: 'Sığacık (TRSEF) – Samos (GRSMI)',
        en: 'Sigacik (TRSEF) – Samos (GRSMI)',
        el: 'Sigacik (TRSEF) – Samos (GRSMI)',
        fr: 'Sigacik (TRSEF) – Samos (GRSMI)',
      },
      loc
    );
  const ebitda = params?.annualEbitdaEur ?? 1_240_000;
  const rivalFare = params?.competitorCutFareEur ?? 29;
  const riskEur = params?.redTeamRiskEur ?? 390_000;
  const oppEur = params?.whiteSpaceGainEur ?? 680_000;

  const ebitdaFmt = ebitda.toLocaleString(intlLoc);
  const riskFmt = riskEur.toLocaleString(intlLoc);
  const oppFmt = oppEur.toLocaleString(intlLoc);
  const netGainFmt = Math.round(oppEur * 0.65).toLocaleString(intlLoc);

  return [
    {
      stepNumber: 1,
      id: 'situation',
      stageLabelTr: pickLocaleText(
        {
          tr: '1 / 5 • MEVCUT DURUM',
          en: '1 / 5 • CURRENT SITUATION',
          el: '1 / 5 • ΤΡΕΧΟΥΣΑ ΚΑΤΑΣΤΑΣΗ',
          fr: '1 / 5 • SITUATION ACTUELLE',
        },
        loc
      ),
      headlineTr: pickLocaleText(
        {
          tr: `${corridor} hattı yüksek kârlı baz senaryoda ilerliyor`,
          en: `${corridor} corridor is tracking a high-margin baseline`,
          el: `Η γραμμή ${corridor} κινείται σε σενάριο υψηλής κερδοφορίας`,
          fr: `La ligne ${corridor} évolue sur un scénario de base très rentable`,
        },
        loc
      ),
      narrativeTr: pickLocaleText(
        {
          tr:
            `Günde 2 karşılıklı sefer ve %68 planlanan dolulukla yıllık net işletme kârı ${ebitdaFmt} € düzeyinde; ` +
            `başabaş doluluk eşiği %26,4 ile güçlü operasyonel tampon sağlıyor.`,
          en:
            `At 2 daily round trips and 68% planned load factor, annual net operating profit reaches ${ebitdaFmt} €; ` +
            `a 26.4% breakeven load provides a wide operational safety buffer.`,
          el:
            `Με 2 ημερήσια δρομολόγια και 68% πληρότητα, τα ετήσια καθαρά λειτουργικά κέρδη φτάνουν τα ${ebitdaFmt} €· ` +
            `το νεκρό σημείο 26,4% προσφέρει ισχυρό επιχειρησιακό περιθώριο.`,
          fr:
            `Avec 2 allers-retours par jour et 68% de remplissage, le résultat net annuel atteint ${ebitdaFmt} € ; ` +
            `un seuil d’équilibre à 26,4% assure une solide marge opérationnelle.`,
        },
        loc
      ),
      primaryMetricLabelTr: pickLocaleText(
        {
          tr: 'Yıllık Net FAVÖK',
          en: 'Annual Net EBITDA',
          el: 'Ετήσιο Καθαρό EBITDA',
          fr: 'EBITDA Net Annuel',
        },
        loc
      ),
      primaryMetricValue: `${ebitdaFmt} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 2,
      id: 'competitor_move',
      stageLabelTr: pickLocaleText(
        {
          tr: '2 / 5 • RAKİP HAMLESİ',
          en: '2 / 5 • RIVAL MOVE',
          el: '2 / 5 • ΚΙΝΗΣΗ ΑΝΤΑΓΩΝΙΣΤΗ',
          fr: '2 / 5 • ACTION CONCURRENTE',
        },
        loc
      ),
      headlineTr: pickLocaleText(
        {
          tr: `Rakip operatör tek yön tarifeyi ${rivalFare} € bandına çekti`,
          en: `Rival operator cut one-way fare down to ${rivalFare} €`,
          el: `Ο ανταγωνιστής μείωσε τον ναύλο μονής διαδρομής στα ${rivalFare} €`,
          fr: `L’opérateur concurrent abaisse son tarif aller simple à ${rivalFare} €`,
        },
        loc
      ),
      narrativeTr: pickLocaleText(
        {
          tr:
            'Hafta içi sabah seferlerinde rakibin agresif fiyat indirimi ve yeni hızlı katamaran girişi gözlemlendi. ' +
            'Çıplak fiyat eşlemek kârlılığı gereksiz eritir; doğrudan web + erken rezervasyon paketiyle yanıt verilmeli.',
          en:
            'Aggressive weekday morning discounting and a new fast catamaran entry were observed. ' +
            'Matching headline price erodes margin unnecessarily; respond with direct-web and early-booking bundles.',
          el:
            'Παρατηρήθηκε επιθετική έκπτωση στα πρωινά δρομολόγια και είσοδος νέου καταμαράν. ' +
            'Η ευθεία μείωση τιμής διαβρώνει το περιθώριο· απαντήστε με άμεσα πακέτα web.',
          fr:
            'Des remises matinales agressives et un nouveau catamaran rapide ont été observés en semaine. ' +
            'S’aligner sur le prix brut érode la marge ; ripostez par des offres web directes et anticipées.',
        },
        loc
      ),
      primaryMetricLabelTr: pickLocaleText(
        {
          tr: 'Rakip İndirimli Bilet',
          en: 'Rival Discounted Fare',
          el: 'Εκπτωτικός Ναύλος Ανταγωνιστή',
          fr: 'Tarif remisé concurrent',
        },
        loc
      ),
      primaryMetricValue: `${rivalFare} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 3,
      id: 'hidden_risk',
      stageLabelTr: pickLocaleText(
        {
          tr: '3 / 5 • GİZLİ RİSK',
          en: '3 / 5 • HIDDEN RISK',
          el: '3 / 5 • ΚΡΥΦΟΣ ΚΙΝΔΥΝΟΣ',
          fr: '3 / 5 • RISQUE CACHÉ',
        },
        loc
      ),
      headlineTr: pickLocaleText(
        {
          tr: 'Meltem iptalleri + yakıt sıçraması çakışırsa nakit tamponu zorlanır',
          en: 'Coincident Meltemi cancellations + bunker spike strain the cash buffer',
          el: 'Ταυτόχρονες ακυρώσεις μελτεμιών + άνοδος καυσίμων πιέζουν το απόθεμα ρευστότητας',
          fr: 'Annulations Meltem + pic carburant simultanés mettent sous tension la trésorerie',
        },
        loc
      ),
      narrativeTr: pickLocaleText(
        {
          tr:
            `Kırmızı Takım stres testinde eşzamanlı yakıt artışı ve rüzgâr iptalleri kârı ${riskFmt} € daraltıyor. ` +
            'Pasaport kuyruğundaki 34 dakikalık bekleme aynı gün dönüş memnuniyetini düşürüyor.',
          en:
            `Under Red-Team stress testing, simultaneous bunker inflation and wind cancellations trim profit by ${riskFmt} €. ` +
            'A 34-minute passport queue further weighs on same-day return satisfaction.',
          el:
            `Στο stress test Red-Team, η ταυτόχρονη άνοδος καυσίμων και οι ακυρώσεις μειώνουν τα κέρδη κατά ${riskFmt} €. ` +
            'Η αναμονή 34 λεπτών στα διαβατήρια επιβαρύνει την ικανοποίηση αυθημερόν επιστροφής.',
          fr:
            `En test de stress Red-Team, hausse carburant et annulations météo réduisent le profit de ${riskFmt} €. ` +
            'Les 34 minutes d’attente aux passeports pénalisent la satisfaction en aller-retour journée.',
        },
        loc
      ),
      primaryMetricLabelTr: pickLocaleText(
        {
          tr: 'Bileşik Stres Riski',
          en: 'Compound Stress Risk',
          el: 'Σύνθετος Κίνδυνος Στρες',
          fr: 'Risque de stress combiné',
        },
        loc
      ),
      primaryMetricValue: `-${riskFmt} €`,
      accentColor: '#B9331C',
    },
    {
      stepNumber: 4,
      id: 'opportunity',
      stageLabelTr: pickLocaleText(
        {
          tr: '4 / 5 • YENİ FIRSAT',
          en: '4 / 5 • NEW OPPORTUNITY',
          el: '4 / 5 • ΝΕΑ ΕΥΚΑΙΡΙΑ',
          fr: '4 / 5 • NOUVELLE OPPORTUNITÉ',
        },
        loc
      ),
      headlineTr: pickLocaleText(
        {
          tr: 'Bakir Pythagorion bağlantısı ve VIP/Pencere ek satışı açık gelir üretiyor',
          en: 'Uncontested Pythagorion link & VIP/window upsells unlock incremental yield',
          el: 'Η σύνδεση Πυθαγορείου και οι αναβαθμίσεις VIP/παραθύρου δημιουργούν νέα έσοδα',
          fr: 'La liaison Pythagorion sans concurrence et les options VIP/hublot créent un revenu net additionnel',
        },
        loc
      ),
      narrativeTr: pickLocaleText(
        {
          tr:
            `Boş Hat Keşifçisi sıfır rakipli Sığacık–Pythagorion koridorunu ve VIP/pencere kenarı ek gelir katmanını öne çıkarıyor; ` +
            `mevcut gemiyle ek ${oppFmt} € yıllık FAVÖK potansiyeli mevcut.`,
          en:
            `White-Space Discovery highlights the zero-rival Sigacik–Pythagorion corridor plus VIP/window upsell tiers, ` +
            `offering ${oppFmt} € in incremental annual EBITDA on the existing vessel.`,
          el:
            `Η ανάλυση κενών γραμμών αναδεικνύει τον διάδρομο Sigacik–Πυθαγόρειο και αναβαθμίσεις VIP, ` +
            `προσφέροντας ${oppFmt} € επιπλέον ετήσιο EBITDA με το υπάρχον πλοίο.`,
          fr:
            `L’analyse des lignes vierges met en avant le corridor Sigacik–Pythagorion et les options VIP/hublot, ` +
            `générant ${oppFmt} € d’EBITDA annuel supplémentaire avec le navire actuel.`,
        },
        loc
      ),
      primaryMetricLabelTr: pickLocaleText(
        {
          tr: 'Ek Gelir Potansiyeli',
          en: 'Incremental Yield Potential',
          el: 'Δυναμικό Επιπλέον Εσόδων',
          fr: 'Potentiel de revenu additionnel',
        },
        loc
      ),
      primaryMetricValue: `+${oppFmt} €`,
      accentColor: '#3730A3',
    },
    {
      stepNumber: 5,
      id: 'single_decision',
      stageLabelTr: pickLocaleText(
        {
          tr: '5 / 5 • ÖNERİLEN TEK KARAR',
          en: '5 / 5 • SINGLE RECOMMENDED ACTION',
          el: '5 / 5 • ΠΡΟΤΕΙΝΟΜΕΝΗ ΜΟΝΗ ΑΠΟΦΑΣΗ',
          fr: '5 / 5 • DÉCISION UNIQUE RECOMMANDÉE',
        },
        loc
      ),
      headlineTr: pickLocaleText(
        {
          tr: 'Yakıtın %45’ini sabitle, 48 saat e-Manifesto + VIP/Paket fiyatlamasına geç',
          en: 'Hedge 45% of bunker volume, deploy 48h e-Manifest + VIP bundle pricing',
          el: 'Κλειδώστε το 45% καυσίμων, ενεργοποιήστε 48ωρο e-Manifest + πακέτα VIP',
          fr: 'Couvrez 45% du carburant, activez e-Manifest 48h + tarification pack VIP',
        },
        loc
      ),
      narrativeTr: pickLocaleText(
        {
          tr:
            'Bilet fiyatını kırmadan doğrudan web paketleri ve Salı-Çarşamba hedefli otel kontenjanlarıyla doluluğu koruyun; ' +
            'yakıt korumasıyla aşağı yönlü riski kapatıp sezona net nakit fazlasıyla girin.',
          en:
            'Defend load factor via direct-web bundles and Tue–Wed hotel allotments without cutting rack fares; ' +
            'cap fuel downside through hedging and enter the peak season cash-positive.',
          el:
            'Διατηρήστε την πληρότητα με άμεσα πακέτα web και ξενοδοχειακές διαθέσεις Τρίτης-Τετάρτης χωρίς μείωση τιμών· ' +
            'περιορίστε το ρίσκο καυσίμων με αντιστάθμιση.',
          fr:
            'Préservez le remplissage par des packs web directs et allotements hôteliers mar–mer sans casser les prix ; ' +
            'verrouillez le risque carburant pour aborder la saison en excédent de trésorerie.',
        },
        loc
      ),
      primaryMetricLabelTr: pickLocaleText(
        {
          tr: 'Onay İçin Net Kazanç',
          en: 'Net Gain on Approval',
          el: 'Καθαρό Όφελος Έγκρισης',
          fr: 'Gain net à l’approbation',
        },
        loc
      ),
      primaryMetricValue: pickLocaleText(
        {
          tr: `+${netGainFmt} € / Yıl`,
          en: `+${netGainFmt} € / Yr`,
          el: `+${netGainFmt} € / Έτος`,
          fr: `+${netGainFmt} € / An`,
        },
        loc
      ),
      accentColor: '#3730A3',
    },
  ];
}

export const ExecutiveStoryboard: React.FC<{
  cards?: ReturnType<typeof buildDefaultExecutiveStory>;
}> = ({ cards }) => {
  const { t, locale } = useI18n();
  const story = useMemo(
    () => cards ?? buildDefaultExecutiveStory(undefined, locale),
    [cards, locale]
  );
  const [index, setIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);

  useEffect(() => {
    if (!autoPlay) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % story.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [autoPlay, story.length]);

  const current = story[index];

  return (
    <section
      data-testid="executive-storyboard"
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
          <Presentation size={18} color="#38BDF8" />
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', color: '#F1F5F9' }}>
              {t('ui.execStoryboardTitle')}
            </h3>
            <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
              {t('ui.execStoryboardSubtitle')}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="story-prev-btn"
            onClick={() => setIndex((i) => (i - 1 + story.length) % story.length)}
            aria-label={t('ui.prevCardAria')}
            style={{ background: 'rgba(11, 20, 38, 0.84)', color: '#CBD5E1', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            data-testid="story-play-btn"
            onClick={() => setAutoPlay((v) => !v)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'var(--caelus-accent-btn-gradient)', color: '#F8FAFC', border: '1px solid rgba(56, 189, 248, 0.45)', borderRadius: '6px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
          >
            {autoPlay ? <Pause size={12} /> : <Play size={12} />}
            <span>
              {autoPlay
                ? pickLocaleText({ tr: 'Duraklat', en: 'Pause', el: 'Παύση', fr: 'Pause' }, locale)
                : pickLocaleText({ tr: 'Oynat', en: 'Play', el: 'Αναπαραγωγή', fr: 'Lire' }, locale)}
            </span>
          </button>
          <button
            type="button"
            data-testid="story-next-btn"
            onClick={() => setIndex((i) => (i + 1) % story.length)}
            aria-label={t('ui.nextCardAria')}
            style={{ background: 'rgba(11, 20, 38, 0.84)', color: '#CBD5E1', border: '1px solid rgba(148, 179, 214, 0.22)', borderRadius: '6px', padding: '6px 8px', cursor: 'pointer' }}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
        {story.map((c, idx) => (
          <button
            key={c.id}
            type="button"
            data-testid={`story-step-${c.stepNumber}`}
            onClick={() => setIndex(idx)}
            style={{
              padding: '6px 6px',
              borderRadius: '6px',
              border: idx === index ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.16)',
              background: idx === index ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
              color: idx === index ? '#F8FAFC' : '#CBD5E1',
              fontSize: '10.5px',
              fontWeight: idx === index ? 700 : 500,
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            {c.stageLabelTr}
          </button>
        ))}
      </div>

      <article
        data-testid="story-active-card"
        style={{
          background: 'rgba(11, 20, 38, 0.84)',
          border: '1px solid rgba(148, 179, 214, 0.16)',
          borderLeft: `4px solid ${current.accentColor}`,
          borderRadius: '9px',
          padding: '16px',
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          gap: '16px',
          alignItems: 'center',
        }}
      >
        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#38BDF8', letterSpacing: '0.04em' }}>
            {current.stageLabelTr}
          </div>
          <h4 style={{ margin: '6px 0 8px', fontSize: '17px', color: '#F1F5F9' }}>{current.headlineTr}</h4>
          <p style={{ margin: 0, fontSize: '12.5px', color: '#CBD5E1', lineHeight: 1.55 }}>{current.narrativeTr}</p>
        </div>
        <div style={{ background: 'rgba(15, 25, 45, 0.88)', border: '1px solid rgba(56, 189, 248, 0.35)', borderRadius: '8px', padding: '12px 16px', textAlign: 'right', minWidth: '170px' }}>
          <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>{current.primaryMetricLabelTr}</div>
          <div style={{ fontSize: '21px', fontWeight: 700, color: '#F1F5F9', marginTop: '4px' }}>
            {current.primaryMetricValue}
          </div>
        </div>
      </article>
    </section>
  );
};
