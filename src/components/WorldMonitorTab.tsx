import React from 'react';
import { ShieldAlert, Activity } from 'lucide-react';
import { useI18n, type CaelusLocale } from '../i18n';

interface LocalizedText {
  tr: string;
  en: string;
  el: string;
  fr: string;
}

interface GlobalChokepointCard {
  id: string;
  name: LocalizedText;
  region: LocalizedText;
  trafficStatus: LocalizedText;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  note: LocalizedText;
}

const pickText = (map: LocalizedText, locale: CaelusLocale): string => map[locale] ?? map.tr;

const GLOBAL_CHOKEPOINTS_REFERENCE: readonly GlobalChokepointCard[] = [
  {
    id: 'panama',
    name: {
      tr: 'Panama Kanalı (Neopanamax & Gatun)',
      en: 'Panama Canal (Neopanamax & Gatun)',
      el: 'Διώρυγα Παναμά (Neopanamax & Gatun)',
      fr: 'Canal de Panama (Neopanamax & Gatun)',
    },
    region: {
      tr: 'Atlantik – Pasifik Kıtalararası Geçidi',
      en: 'Atlantic – Pacific Intercontinental Corridor',
      el: 'Διηπειρωτικός Διάδρομος Ατλαντικού – Ειρηνικού',
      fr: 'Corridor intercontinental Atlantique – Pacifique',
    },
    trafficStatus: {
      tr: 'Rezervasyonlu Düzenli Geçiş',
      en: 'Booked Slot Normal Transit',
      el: 'Κανονική Διέλευση με Κράτηση',
      fr: 'Transit régulier sur créneau réservé',
    },
    waitHoursNorthbound: 6.4,
    waitHoursSouthbound: 5.8,
    surfaceCurrentKnots: 0.8,
    dailyTransits: 36,
    riskLevel: 'normal',
    note: {
      tr: 'Gatun Gölü su kotu mevsim normallerinde; azami 15.2 m su çekimi sınırı tam kapasite açık.',
      en: 'Gatun Lake water level at seasonal baseline; maximum 15.2 m draft limit open at full capacity.',
      el: 'Στάθμη λίμνης Gatun στα εποχικά επίπεδα· μέγιστο βύθισμα 15,2 m σε πλήρη λειτουργία.',
      fr: 'Niveau du lac Gatun conforme aux normales saisonnières ; tirant d’eau max de 15,2 m pleinement ouvert.',
    },
  },
  {
    id: 'suez',
    name: {
      tr: 'Süveyş Kanalı ve Babülmendep Hattı',
      en: 'Suez Canal & Bab el-Mandeb Corridor',
      el: 'Διώρυγα Σουέζ & Στενά Μπαμπ ελ-Μαντέμπ',
      fr: 'Canal de Suez & détroit de Bab-el-Mandeb',
    },
    region: {
      tr: 'Kızıldeniz – Akdeniz Küresel Koridoru',
      en: 'Red Sea – Mediterranean Global Corridor',
      el: 'Παγκόσμιος Διάδρομος Ερυθράς Θάλασσας – Μεσογείου',
      fr: 'Corridor mondial Mer Rouge – Méditerranée',
    },
    trafficStatus: {
      tr: 'Yüksek Sigorta Primi & Ümit Burnu Kayması',
      en: 'Elevated War-Risk Premium & Cape Rerouting',
      el: 'Αυξημένα Ασφάλιστρα & Παράκαμψη Ακρωτηρίου Καλής Ελπίδας',
      fr: 'Surprime assurance & déroutement par le Cap',
    },
    waitHoursNorthbound: 14.0,
    waitHoursSouthbound: 16.5,
    surfaceCurrentKnots: 1.4,
    dailyTransits: 44,
    riskLevel: 'high',
    note: {
      tr: 'Konteyner ve LNG hatlarının bir bölümü Ümit Burnu rotasına yönelerek +10 gün seyir süresi ekliyor.',
      en: 'Portion of container and LNG liner services rerouting via Cape of Good Hope adding ~10 transit days.',
      el: 'Μέρος των γραμμών εμπορευματοκιβωτίων και LNG εκτρέπεται μέσω Ακρωτηρίου προσθέτοντας ~10 ημέρες.',
      fr: 'Une part des lignes conteneurs et GNL contourne par le Cap, ajoutant environ 10 jours de mer.',
    },
  },
  {
    id: 'malacca',
    name: {
      tr: 'Malakka ve Singapur Boğazları',
      en: 'Malacca & Singapore Straits',
      el: 'Στενά Μαλάκας & Σιγκαπούρης',
      fr: 'Détroits de Malacca et de Singapour',
    },
    region: {
      tr: 'Hint Okyanusu – Güney Çin Denizi',
      en: 'Indian Ocean – South China Sea',
      el: 'Ινδικός Ωκεανός – Θάλασσα Νότιας Κίνας',
      fr: 'Océan Indien – Mer de Chine méridionale',
    },
    trafficStatus: {
      tr: 'Yüksek Yoğunluklu Trafik Ayrım Düzeni',
      en: 'High-Density TSS Congestion Watch',
      el: 'Υψηλή Κυκλοφοριακή Πυκνότητα TSS',
      fr: 'Trafic dense sous dispositif de séparation (TSS)',
    },
    waitHoursNorthbound: 1.8,
    waitHoursSouthbound: 2.2,
    surfaceCurrentKnots: 2.1,
    dailyTransits: 235,
    riskLevel: 'elevated',
    note: {
      tr: 'Derin su çekimli tanker ve konteyner gemileri için en az 3.5 m karina altı açıklık kuralı aktif.',
      en: 'Minimum 3.5 m under-keel clearance rule strictly enforced for deep-draft tankers and boxships.',
      el: 'Εφαρμόζεται αυστηρά ελάχιστο περιθώριο 3,5 m κάτω από την τρόπιδα για πλοία μεγάλου βυθίσματος.',
      fr: 'Règle de pied de pilote minimal de 3,5 m strictement appliquée aux navires à fort tirant d’eau.',
    },
  },
  {
    id: 'mediterranean_gates',
    name: {
      tr: 'Cebelitarık, Dover ve Türk Boğazları',
      en: 'Gibraltar, Dover & Turkish Straits',
      el: 'Γιβραλτάρ, Ντόβερ & Τουρκικά Στενά',
      fr: 'Gibraltar, Pas-de-Calais & détroits turcs',
    },
    region: {
      tr: 'Avrupa – Atlantik – Karadeniz Kapıları',
      en: 'Europe – Atlantic – Black Sea Gateways',
      el: 'Πύλες Ευρώπης – Ατλαντικού – Μαύρης Θάλασσας',
      fr: 'Portes Europe – Atlantique – Mer Noire',
    },
    trafficStatus: {
      tr: 'Çift Yönlü Kesintisiz Akış',
      en: 'Continuous Two-Way VTS Flow',
      el: 'Συνεχής Διπλή Ροή VTS',
      fr: 'Flux VTS bidirectionnel continu',
    },
    waitHoursNorthbound: 2.9,
    waitHoursSouthbound: 2.4,
    surfaceCurrentKnots: 3.1,
    dailyTransits: 310,
    riskLevel: 'normal',
    note: {
      tr: 'Kılavuzluk ve gemi trafik hizmetleri tam kapasitede; düşük kükürtlü yakıt denetimleri devrede.',
      en: 'Pilotage and VTS operating at full capacity; SECA / Med ECA low-sulfur fuel checks active.',
      el: 'Πλοήγηση και VTS σε πλήρη ετοιμότητα· έλεγχοι καυσίμων χαμηλού θείου σε ισχύ.',
      fr: 'Pilotage et VTS à pleine capacité ; contrôles soufre ECA en vigueur.',
    },
  },
];

const GLOBAL_MARITIME_NOTICES: ReadonlyArray<{
  code: string;
  zone: LocalizedText;
  summary: LocalizedText;
  severity: LocalizedText;
}> = [
  {
    code: 'CANAL-BULLETIN #PAN-2026/14',
    zone: {
      tr: 'Panama Kanalı – Balboa / Cristobal Havuzları',
      en: 'Panama Canal – Balboa / Cristobal Locks',
      el: 'Διώρυγα Παναμά – Δεξαμενές Balboa / Cristobal',
      fr: 'Canal de Panama – Écluses Balboa / Cristobal',
    },
    summary: {
      tr: 'Yüksek tonajlı gemiler için 14 gün önceden geçiş slotu bildirimiyle bekleme süresi 6 saatin altına düşürüldü.',
      en: 'Advance 14-day transit slot reservation reduced high-tonnage anchorage waiting below 6 hours.',
      el: 'Η προκράτηση 14 ημερών μείωσε την αναμονή μεγάλων πλοίων κάτω από 6 ώρες.',
      fr: 'La réservation de créneau 14 jours à l’avance réduit l’attente sous les 6 heures.',
    },
    severity: { tr: 'Bilgi', en: 'Advisory', el: 'Ενημέρωση', fr: 'Information' },
  },
  {
    code: 'METOC-ADVISORY #NATL-2026/29',
    zone: {
      tr: 'Kuzey Atlantik (Rotterdam – New York Büyük Daire Hattı)',
      en: 'North Atlantic (Rotterdam – New York Great Circle)',
      el: 'Βόρειος Ατλαντικός (Rotterdam – New York)',
      fr: 'Atlantique Nord (orthodromie Rotterdam – New York)',
    },
    summary: {
      tr: '48°K kuzeyinde 4.2 m soluğan dalga kuşağı; güney kademe rotasıyla yakıt tüketiminde %4.5 tasarruf sağlanıyor.',
      en: '4.2 m swell belt north of 48°N; southern tactical deviation yields ~4.5% fuel savings.',
      el: 'Ζώνη κύματος 4,2 m βόρεια των 48°N· νότια παράκαμψη εξοικονομεί ~4,5% καύσιμο.',
      fr: 'Houle de 4,2 m au nord de 48°N ; la déviation sud économise environ 4,5 % de carburant.',
    },
    severity: { tr: 'Orta Öncelik', en: 'Medium Priority', el: 'Μέτρια Προτεραιότητα', fr: 'Priorité moyenne' },
  },
  {
    code: 'BUNKER-BENCHMARK #SIN-RTM-08',
    zone: {
      tr: 'Singapur / Rotterdam / Fujairah Yakıt Merkezleri',
      en: 'Singapore / Rotterdam / Fujairah Bunker Hubs',
      el: 'Κόμβοι Καυσίμων Σιγκαπούρης / Ρότερνταμ / Φουτζέιρα',
      fr: 'Hubs soutes Singapour / Rotterdam / Fujairah',
    },
    summary: {
      tr: 'Referans düşük kükürtlü deniz yakıtı makası 785–825 €/ton aralığında izlenmektedir.',
      en: 'Reference low-sulfur marine fuel spread stands within 785–825 EUR/ton range.',
      el: 'Το εύρος αναφοράς καυσίμων χαμηλού θείου κυμαίνεται στα 785–825 €/τόνο.',
      fr: 'La fourchette de référence des soutes bas soufre s’établit à 785–825 €/tonne.',
    },
    severity: { tr: 'Bilgi', en: 'Advisory', el: 'Ενημέρωση', fr: 'Information' },
  },
];

const UI_COPY: Record<CaelusLocale, {
  kpis: Array<{ label: string; val: string; sub: string }>;
  chokepointHeading: string;
  referenceBadge: string;
  waitLabel: string;
  currentLabel: string;
  transitsLabel: string;
  hourUnit: string;
  knotsUnit: string;
  noticesHeading: string;
}> = {
  tr: {
    kpis: [
      { label: 'Küresel Stratejik Boğaz Geçişi', val: '625 Gemi/Gün', sub: '8 ana küresel su yolu toplamı (Referans)' },
      { label: 'Kıtalararası Ana Liman Durumu', val: 'Açık & Aktif', sub: '6 kıtada standart gümrük işleyişi' },
      { label: 'Deniz Dizeli Referans Ortalaması', val: '812 €/ton', sub: 'Rotterdam / Singapur baz profili' },
      { label: 'Uluslararası Liman Güvenliği', val: 'Seviye 1', sub: 'ISPS standart küresel liman emniyeti' },
    ],
    chokepointHeading: 'Küresel Stratejik Kanallar, Boğazlar ve Su Yolu İstatistikleri',
    referenceBadge: 'Statik Referans Profili (Çevrimdışı Hazır)',
    waitLabel: 'Giriş / Çıkış Bekleme',
    currentLabel: 'Yüzey Akıntısı',
    transitsLabel: 'Günlük Geçiş',
    hourUnit: 'sa',
    knotsUnit: 'kn',
    noticesHeading: 'Küresel Denizcilik Duyuruları ve Okyanus Hat Etkileri',
  },
  en: {
    kpis: [
      { label: 'Global Chokepoint Transits', val: '625 Vessels/Day', sub: '8 major waterways baseline (Reference)' },
      { label: 'Intercontinental Port Status', val: 'Open & Active', sub: 'Continuous customs across 6 continents' },
      { label: 'Marine Diesel Reference Avg', val: '812 €/ton', sub: 'Rotterdam / Singapore benchmark' },
      { label: 'ISPS Maritime Security', val: 'Level 1', sub: 'Standard global port security posture' },
    ],
    chokepointHeading: 'Global Strategic Canals, Straits & Waterway Metrics',
    referenceBadge: 'Static Reference Profile (Offline Ready)',
    waitLabel: 'Inbound / Outbound Wait',
    currentLabel: 'Surface Current',
    transitsLabel: 'Daily Transits',
    hourUnit: 'h',
    knotsUnit: 'kn',
    noticesHeading: 'Global Maritime Notices & Ocean Corridor Impacts',
  },
  el: {
    kpis: [
      { label: 'Διελεύσεις Στρατηγικών Στενών', val: '625 Πλοία/Ημ.', sub: 'Σύνολο 8 κύριων διαδρόμων (Αναφορά)' },
      { label: 'Κατάσταση Κύριων Λιμένων', val: 'Ανοιχτοί & Ενεργοί', sub: 'Συνεχής τελωνειακή ροή' },
      { label: 'Μέσος Όρος Ναυτικού Ντίζελ', val: '812 €/τόνο', sub: 'Βάση Ρότερνταμ / Σιγκαπούρης' },
      { label: 'Διεθνής Ασφάλεια Λιμένων', val: 'Επίπεδο 1', sub: 'Πρότυπη ασφάλεια ISPS' },
    ],
    chokepointHeading: 'Παγκόσμιοι Στρατηγικοί Δίαυλοι, Στενά & Στατιστικά',
    referenceBadge: 'Στατικό Προφίλ Αναφοράς (Εκτός Σύνδεσης)',
    waitLabel: 'Αναμονή Εισόδου / Εξόδου',
    currentLabel: 'Επιφανειακό Ρεύμα',
    transitsLabel: 'Ημερήσιες Διελεύσεις',
    hourUnit: 'ω',
    knotsUnit: 'κόμβοι',
    noticesHeading: 'Παγκόσμιες Ναυτιλιακές Αγγελίες & Επιπτώσεις Γραμμών',
  },
  fr: {
    kpis: [
      { label: 'Transits des détroits stratégiques', val: '625 Nav./Jour', sub: 'Total 8 voies majeures (Référence)' },
      { label: 'Statut des ports intercontinentaux', val: 'Ouverts & Actifs', sub: 'Flux douanier continu sur 6 continents' },
      { label: 'Moyenne de référence gazole marin', val: '812 €/tonne', sub: 'Indice Rotterdam / Singapour' },
      { label: 'Sûreté portuaire internationale', val: 'Niveau 1', sub: 'Posture ISPS standard' },
    ],
    chokepointHeading: 'Canaux stratégiques mondiaux, détroits et statistiques de trafic',
    referenceBadge: 'Profil de référence statique (Prêt hors ligne)',
    waitLabel: 'Attente entrée / sortie',
    currentLabel: 'Courant de surface',
    transitsLabel: 'Transits quotidiens',
    hourUnit: 'h',
    knotsUnit: 'nd',
    noticesHeading: 'Avis maritimes mondiaux et impacts océaniques',
  },
};

export const WorldMonitorTab: React.FC = () => {
  const { locale } = useI18n();
  const ui = UI_COPY[locale] ?? UI_COPY.tr;

  return (
    <div
      data-testid="worldmonitor-tab"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
        paddingBottom: '28px',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))',
          gap: '14px',
        }}
      >
        {ui.kpis.map((kpi, idx) => (
          <div
            key={idx}
            className="caelus-frosted-panel"
            style={{
              borderRadius: '12px',
              padding: '16px 18px',
            }}
          >
            <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>{kpi.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--caelus-ink-primary)', margin: '6px 0 4px' }}>
              {kpi.val}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--caelus-accent-cyan)' }}>{kpi.sub}</div>
          </div>
        ))}
      </div>

      <div
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '9px', marginBottom: '14px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <Activity size={18} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {ui.chokepointHeading}
            </span>
          </div>
          <span
            style={{
              fontSize: '10.5px',
              padding: '3px 9px',
              borderRadius: '999px',
              border: '1px solid var(--caelus-border-subtle)',
              color: 'var(--caelus-ink-muted)',
            }}
          >
            {ui.referenceBadge}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
          {GLOBAL_CHOKEPOINTS_REFERENCE.map((st) => (
            <div
              key={st.id}
              style={{
                background: 'rgba(11, 20, 38, 0.78)',
                border: '1px solid var(--caelus-border-subtle)',
                borderLeft: `4px solid ${
                  st.riskLevel === 'high'
                    ? '#F87171'
                    : st.riskLevel === 'elevated'
                      ? '#FBBF24'
                      : '#38BDF8'
                }`,
                borderRadius: '10px',
                padding: '14px 16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>{pickText(st.name, locale)}</div>
                  <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>{pickText(st.region, locale)}</div>
                </div>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background:
                      st.riskLevel === 'high'
                        ? 'rgba(239, 68, 68, 0.16)'
                        : 'rgba(56, 189, 248, 0.14)',
                    color: st.riskLevel === 'high' ? '#F87171' : '#7DD3FC',
                  }}
                >
                  {pickText(st.trafficStatus, locale)}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '8px',
                  margin: '12px 0',
                  fontSize: '12px',
                }}
              >
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>{ui.waitLabel}</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                    {st.waitHoursNorthbound} {ui.hourUnit} / {st.waitHoursSouthbound} {ui.hourUnit}
                  </div>
                </div>
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>{ui.currentLabel}</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>{`${st.surfaceCurrentKnots} ${ui.knotsUnit}`}</div>
                </div>
                <div style={{ background: 'rgba(15, 25, 45, 0.72)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
                  <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>{ui.transitsLabel}</div>
                  <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 700 }}>{st.dailyTransits}</div>
                </div>
              </div>

              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)', lineHeight: 1.5 }}>{pickText(st.note, locale)}</div>
            </div>
          ))}
        </div>
      </div>

      <div
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', marginBottom: '12px' }}>
          <ShieldAlert size={18} color="var(--caelus-accent-cyan)" />
          <span style={{ fontSize: '15.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
            {ui.noticesHeading}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {GLOBAL_MARITIME_NOTICES.map((al) => (
            <div
              key={al.code}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                background: 'rgba(11, 20, 38, 0.78)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '9px',
                padding: '12px 15px',
              }}
            >
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
                  {al.code} • <span style={{ color: 'var(--caelus-ink-primary)' }}>{pickText(al.zone, locale)}</span>
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)', marginTop: '3px' }}>{pickText(al.summary, locale)}</div>
              </div>
              <span
                style={{
                  whiteSpace: 'nowrap',
                  fontSize: '11px',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  background: 'rgba(56, 189, 248, 0.14)',
                  color: '#7DD3FC',
                }}
              >
                {pickText(al.severity, locale)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
