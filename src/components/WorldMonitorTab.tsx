import React, { useEffect, useState } from 'react';
import { ShieldAlert, Activity, Edit3, RotateCcw, CheckCircle2, Radio } from 'lucide-react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { useI18n, type CaelusLocale } from '../i18n';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import { CAELUS_DAEMON_ORIGIN, resolveDaemonAuthHeaders } from '../core/daemonBridgeClient';
import { sha256HexSync } from '../core/provenance';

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

export interface ChokepointOperatorOverride {
  id: string;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  noteText: string;
  sourceUri: string;
  sha256Hex: string;
  updatedAtIso: string;
}

interface LiveDaemonFeedOverlay {
  sourceEndpoint: string;
  fetchedAtIso: string;
  vaultHeadBlake3?: string;
  feedCount: number;
  chokepointPatches: Record<
    string,
    Partial<{
      waitHoursNorthbound: number;
      waitHoursSouthbound: number;
      surfaceCurrentKnots: number;
      dailyTransits: number;
      riskLevel: 'normal' | 'elevated' | 'high';
      noteText: string;
    }>
  >;
}

const IDB_CHOKEPOINT_OVERRIDES_KEY = 'caelus:worldmonitor_chokepoint_overrides:v1';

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

const UI_COPY: Record<
  CaelusLocale,
  {
    kpis: Array<{ label: string; val: string; sub: string }>;
    chokepointHeading: string;
    referenceBadge: string;
    liveFeedBadge: string;
    operatorEditBadge: string;
    editBtn: string;
    resetBtn: string;
    saveProofBtn: string;
    cancelBtn: string;
    sourceLabel: string;
    sourcePlaceholder: string;
    noteLabel: string;
    waitNbLabel: string;
    waitSbLabel: string;
    waitLabel: string;
    currentLabel: string;
    transitsLabel: string;
    riskLabel: string;
    hourUnit: string;
    knotsUnit: string;
    noticesHeading: string;
    sourceRequiredError: string;
  }
> = {
  tr: {
    kpis: [
      { label: 'Küresel Stratejik Boğaz Geçişi', val: '625 Gemi/Gün', sub: 'Çevrimdışı Referans Tabanı' },
      { label: 'Kıtalararası Ana Liman Durumu', val: 'Açık & Aktif', sub: '6 kıtada standart gümrük işleyişi' },
      { label: 'Deniz Dizeli Referans Ortalaması', val: '812 €/ton', sub: 'Rotterdam / Singapur baz profili' },
      { label: 'Uluslararası Liman Güvenliği', val: 'Seviye 1', sub: 'ISPS standart küresel liman emniyeti' },
    ],
    chokepointHeading: 'Küresel Stratejik Kanallar, Boğazlar ve Su Yolu İstatistikleri',
    referenceBadge: 'Çevrimdışı Referans Tabanı',
    liveFeedBadge: 'Canlı İstasyon Akışı Aktif',
    operatorEditBadge: 'Yerel Kasa Düzenlemesi',
    editBtn: 'Kaynaklı Düzenle',
    resetBtn: 'Referansa Sıfırla',
    saveProofBtn: 'SHA-256 Kanıtla Kaydet',
    cancelBtn: 'Vazgeç',
    sourceLabel: 'KAYNAK ADRESİ / BÜLTEN KODU (ZORUNLU)',
    sourcePlaceholder: 'Örn. navtex://TR-2026-041 veya https://...',
    noteLabel: 'OPERASYONEL NOT',
    waitNbLabel: 'Giriş (sa)',
    waitSbLabel: 'Çıkış (sa)',
    waitLabel: 'Giriş / Çıkış Bekleme',
    currentLabel: 'Yüzey Akıntısı',
    transitsLabel: 'Günlük Geçiş',
    riskLabel: 'Risk',
    hourUnit: 'sa',
    knotsUnit: 'kn',
    noticesHeading: 'Küresel Denizcilik Duyuruları ve Okyanus Hat Etkileri',
    sourceRequiredError: 'Kaynak adresi veya resmi bülten kodu zorunludur.',
  },
  en: {
    kpis: [
      { label: 'Global Chokepoint Transits', val: '625 Vessels/Day', sub: 'Offline Reference Baseline' },
      { label: 'Intercontinental Port Status', val: 'Open & Active', sub: 'Continuous customs across 6 continents' },
      { label: 'Marine Diesel Reference Avg', val: '812 €/ton', sub: 'Rotterdam / Singapore benchmark' },
      { label: 'ISPS Maritime Security', val: 'Level 1', sub: 'Standard global port security posture' },
    ],
    chokepointHeading: 'Global Strategic Canals, Straits & Waterway Metrics',
    referenceBadge: 'Offline Reference Baseline',
    liveFeedBadge: 'Live Station Feed Active',
    operatorEditBadge: 'Local Vault Override',
    editBtn: 'Edit with Proof',
    resetBtn: 'Reset to Baseline',
    saveProofBtn: 'Save with SHA-256 Proof',
    cancelBtn: 'Cancel',
    sourceLabel: 'SOURCE URI / BULLETIN CODE (REQUIRED)',
    sourcePlaceholder: 'e.g. navtex://TR-2026-041 or https://...',
    noteLabel: 'OPERATIONAL NOTE',
    waitNbLabel: 'Inbound (h)',
    waitSbLabel: 'Outbound (h)',
    waitLabel: 'Inbound / Outbound Wait',
    currentLabel: 'Surface Current',
    transitsLabel: 'Daily Transits',
    riskLabel: 'Risk',
    hourUnit: 'h',
    knotsUnit: 'kn',
    noticesHeading: 'Global Maritime Notices & Ocean Corridor Impacts',
    sourceRequiredError: 'Source URI or official bulletin reference is required.',
  },
  el: {
    kpis: [
      { label: 'Διελεύσεις Στρατηγικών Στενών', val: '625 Πλοία/Ημ.', sub: 'Βάση Αναφοράς Εκτός Σύνδεσης' },
      { label: 'Κατάσταση Κύριων Λιμένων', val: 'Ανοιχτοί & Ενεργοί', sub: 'Συνεχής τελωνειακή ροή' },
      { label: 'Μέσος Όρος Ναυτικού Ντίζελ', val: '812 €/τόνο', sub: 'Βάση Ρότερνταμ / Σιγκαπούρης' },
      { label: 'Διεθνής Ασφάλεια Λιμένων', val: 'Επίπεδο 1', sub: 'Πρότυπη ασφάλεια ISPS' },
    ],
    chokepointHeading: 'Παγκόσμιοι Στρατηγικοί Δίαυλοι, Στενά & Στατιστικά',
    referenceBadge: 'Βάση Αναφοράς Εκτός Σύνδεσης',
    liveFeedBadge: 'Ζωντανή Ροή Σταθμού',
    operatorEditBadge: 'Τοπική Ενημέρωση Θυρίδας',
    editBtn: 'Επεξεργασία με Πηγή',
    resetBtn: 'Επαναφορά',
    saveProofBtn: 'Αποθήκευση SHA-256',
    cancelBtn: 'Άκυρο',
    sourceLabel: 'ΠΗΓΗ / ΚΩΔΙΚΟΣ ΑΓΓΕΛΙΑΣ (ΥΠΟΧΡΕΩΤΙΚΟ)',
    sourcePlaceholder: 'π.χ. navtex://GR-2026-14',
    noteLabel: 'ΕΠΙΧΕΙΡΗΣΙΑΚΗ ΣΗΜΕΙΩΣΗ',
    waitNbLabel: 'Είσοδος (ω)',
    waitSbLabel: 'Έξοδος (ω)',
    waitLabel: 'Αναμονή Εισόδου / Εξόδου',
    currentLabel: 'Επιφανειακό Ρεύμα',
    transitsLabel: 'Ημερήσιες Διελεύσεις',
    riskLabel: 'Κίνδυνος',
    hourUnit: 'ω',
    knotsUnit: 'κόμβοι',
    noticesHeading: 'Παγκόσμιες Ναυτιλιακές Αγγελίες & Επιπτώσεις Γραμμών',
    sourceRequiredError: 'Απαιτείται πηγή ή κωδικός αγγελίας.',
  },
  fr: {
    kpis: [
      { label: 'Transits des détroits stratégiques', val: '625 Nav./Jour', sub: 'Base de référence hors ligne' },
      { label: 'Statut des ports intercontinentaux', val: 'Ouverts & Actifs', sub: 'Flux douanier continu sur 6 continents' },
      { label: 'Moyenne de référence gazole marin', val: '812 €/tonne', sub: 'Indice Rotterdam / Singapour' },
      { label: 'Sûreté portuaire internationale', val: 'Niveau 1', sub: 'Posture ISPS standard' },
    ],
    chokepointHeading: 'Canaux stratégiques mondiaux, détroits et statistiques de trafic',
    referenceBadge: 'Base de référence hors ligne',
    liveFeedBadge: 'Flux station locale actif',
    operatorEditBadge: 'Mise à jour coffre local',
    editBtn: 'Modifier avec preuve',
    resetBtn: 'Réinitialiser',
    saveProofBtn: 'Enregistrer SHA-256',
    cancelBtn: 'Annuler',
    sourceLabel: 'URI SOURCE / CODE AVIS (OBLIGATOIRE)',
    sourcePlaceholder: 'ex. navtex://FR-2026-09',
    noteLabel: 'NOTE OPÉRATIONNELLE',
    waitNbLabel: 'Entrée (h)',
    waitSbLabel: 'Sortie (h)',
    waitLabel: 'Attente entrée / sortie',
    currentLabel: 'Courant de surface',
    transitsLabel: 'Transits quotidiens',
    riskLabel: 'Risque',
    hourUnit: 'h',
    knotsUnit: 'nd',
    noticesHeading: 'Avis maritimes mondiaux et impacts océaniques',
    sourceRequiredError: 'Une source officielle est obligatoire.',
  },
};

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined';
}

export function buildChokepointOverrideRecord(params: {
  id: string;
  waitHoursNorthbound: number;
  waitHoursSouthbound: number;
  surfaceCurrentKnots: number;
  dailyTransits: number;
  riskLevel: 'normal' | 'elevated' | 'high';
  noteText: string;
  sourceUri: string;
}): ChokepointOperatorOverride {
  const updatedAtIso = new Date().toISOString();
  const canonical = JSON.stringify({
    id: params.id,
    waitHoursNorthbound: params.waitHoursNorthbound,
    waitHoursSouthbound: params.waitHoursSouthbound,
    surfaceCurrentKnots: params.surfaceCurrentKnots,
    dailyTransits: params.dailyTransits,
    riskLevel: params.riskLevel,
    noteText: params.noteText.trim(),
    sourceUri: params.sourceUri.trim(),
    updatedAtIso,
  });
  return {
    ...params,
    noteText: params.noteText.trim(),
    sourceUri: params.sourceUri.trim(),
    sha256Hex: sha256HexSync(canonical),
    updatedAtIso,
  };
}

export const WorldMonitorTab: React.FC = () => {
  const { locale , t } = useI18n();
  const daemonState = useCarbonDaemonStore();
  const ui = UI_COPY[locale] ?? UI_COPY.tr;

  const [overrides, setOverrides] = useState<Record<string, ChokepointOperatorOverride>>({});
  const [liveFeed, setLiveFeed] = useState<LiveDaemonFeedOverlay | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNb, setDraftNb] = useState('');
  const [draftSb, setDraftSb] = useState('');
  const [draftCurrent, setDraftCurrent] = useState('');
  const [draftTransits, setDraftTransits] = useState('');
  const [draftRisk, setDraftRisk] = useState<'normal' | 'elevated' | 'high'>('normal');
  const [draftNote, setDraftNote] = useState('');
  const [draftSource, setDraftSource] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (hasIdb()) {
      idbGet<Record<string, ChokepointOperatorOverride>>(IDB_CHOKEPOINT_OVERRIDES_KEY)
        .then((stored) => {
          if (active && stored && typeof stored === 'object') {
            setOverrides(stored);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!daemonState.connected) {
      setLiveFeed(null);
      return;
    }
    let active = true;
    const ctrl = new AbortController();

    async function fetchDaemonFeeds(): Promise<void> {
      const headers = resolveDaemonAuthHeaders();
      const endpoints = [
        `${CAELUS_DAEMON_ORIGIN}/api/v1/ingest/feeds/snapshot`,
        `${CAELUS_DAEMON_ORIGIN}/api/v1/snapshot`,
      ];
      for (const ep of endpoints) {
        try {
          const resp = await fetch(ep, { headers, signal: ctrl.signal, cache: 'no-store' });
          if (!resp.ok) continue;
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('json')) continue;
          const data = (await resp.json()) as Record<string, unknown>;
          const patches: LiveDaemonFeedOverlay['chokepointPatches'] = {};
          const rawChokepoints = Array.isArray(data.chokepoints)
            ? (data.chokepoints as Array<Record<string, unknown>>)
            : [];
          for (const item of rawChokepoints) {
            const id = typeof item.id === 'string' ? item.id : null;
            if (!id) continue;
            patches[id] = {
              waitHoursNorthbound:
                typeof item.waitHoursNorthbound === 'number' ? item.waitHoursNorthbound : undefined,
              waitHoursSouthbound:
                typeof item.waitHoursSouthbound === 'number' ? item.waitHoursSouthbound : undefined,
              surfaceCurrentKnots:
                typeof item.surfaceCurrentKnots === 'number' ? item.surfaceCurrentKnots : undefined,
              dailyTransits:
                typeof item.dailyTransits === 'number' ? item.dailyTransits : undefined,
              noteText: typeof item.note === 'string' ? item.note : undefined,
            };
          }
          if (active) {
            setLiveFeed({
              sourceEndpoint: ep.replace(CAELUS_DAEMON_ORIGIN, ''),
              fetchedAtIso:
                typeof data.timestamp_utc === 'string'
                  ? data.timestamp_utc
                  : new Date().toISOString(),
              vaultHeadBlake3:
                typeof data.vault_head_blake3 === 'string' ? data.vault_head_blake3 : undefined,
              feedCount:
                rawChokepoints.length ||
                (typeof data.verified_records === 'number' ? data.verified_records : 0),
              chokepointPatches: patches,
            });
          }
          return;
        } catch {
          // Try next endpoint cleanly
        }
      }
    }

    void fetchDaemonFeeds();
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [daemonState.connected]);

  const startEditing = (base: GlobalChokepointCard) => {
    const ov = overrides[base.id];
    const feedPatch = liveFeed?.chokepointPatches[base.id];
    setEditingId(base.id);
    setDraftNb(String(ov?.waitHoursNorthbound ?? feedPatch?.waitHoursNorthbound ?? base.waitHoursNorthbound));
    setDraftSb(String(ov?.waitHoursSouthbound ?? feedPatch?.waitHoursSouthbound ?? base.waitHoursSouthbound));
    setDraftCurrent(String(ov?.surfaceCurrentKnots ?? feedPatch?.surfaceCurrentKnots ?? base.surfaceCurrentKnots));
    setDraftTransits(String(ov?.dailyTransits ?? feedPatch?.dailyTransits ?? base.dailyTransits));
    setDraftRisk(ov?.riskLevel ?? feedPatch?.riskLevel ?? base.riskLevel);
    setDraftNote(ov?.noteText ?? feedPatch?.noteText ?? pickText(base.note, locale));
    setDraftSource(ov?.sourceUri ?? '');
    setFormError(null);
  };

  const handleSaveOverride = async (id: string) => {
    if (!draftSource.trim()) {
      setFormError(ui.sourceRequiredError);
      return;
    }
    const record = buildChokepointOverrideRecord({
      id,
      waitHoursNorthbound: Math.max(0, Number(draftNb) || 0),
      waitHoursSouthbound: Math.max(0, Number(draftSb) || 0),
      surfaceCurrentKnots: Math.max(0, Number(draftCurrent) || 0),
      dailyTransits: Math.max(0, Math.round(Number(draftTransits) || 0)),
      riskLevel: draftRisk,
      noteText: draftNote,
      sourceUri: draftSource,
    });
    const next = { ...overrides, [id]: record };
    setOverrides(next);
    setEditingId(null);
    setFormError(null);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

  const handleResetOverride = async (id: string) => {
    const next = { ...overrides };
    delete next[id];
    setOverrides(next);
    if (hasIdb()) {
      await idbSet(IDB_CHOKEPOINT_OVERRIDES_KEY, next).catch(() => {});
    }
  };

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
            <div
              style={{
                fontSize: '22px',
                fontWeight: 700,
                color: 'var(--caelus-ink-primary)',
                margin: '6px 0 4px',
              }}
            >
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
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '9px',
            marginBottom: '14px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <Activity size={18} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {ui.chokepointHeading}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              data-testid="worldmonitor-reference-badge"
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
            {liveFeed && (
              <span
                data-testid="worldmonitor-live-feed-badge"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '10.5px',
                  padding: '3px 9px',
                  borderRadius: '999px',
                  border: '1px solid rgba(52, 211, 153, 0.45)',
                  background: 'rgba(16, 185, 129, 0.14)',
                  color: '#34D399',
                  fontWeight: 600,
                }}
              >
                <Radio size={11} />
                <span>
                  {`${ui.liveFeedBadge} (${liveFeed.sourceEndpoint}${liveFeed.vaultHeadBlake3 ? ` • ${liveFeed.vaultHeadBlake3.slice(0, 8)}` : ''})`}
                </span>
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
          {GLOBAL_CHOKEPOINTS_REFERENCE.map((st) => {
            const feedPatch = liveFeed?.chokepointPatches[st.id];
            const ov = overrides[st.id];
            const waitNb = ov?.waitHoursNorthbound ?? feedPatch?.waitHoursNorthbound ?? st.waitHoursNorthbound;
            const waitSb = ov?.waitHoursSouthbound ?? feedPatch?.waitHoursSouthbound ?? st.waitHoursSouthbound;
            const currentKt = ov?.surfaceCurrentKnots ?? feedPatch?.surfaceCurrentKnots ?? st.surfaceCurrentKnots;
            const transits = ov?.dailyTransits ?? feedPatch?.dailyTransits ?? st.dailyTransits;
            const risk = ov?.riskLevel ?? feedPatch?.riskLevel ?? st.riskLevel;
            const noteText = ov?.noteText ?? feedPatch?.noteText ?? pickText(st.note, locale);
            const isEditing = editingId === st.id;

            return (
              <div
                key={st.id}
                data-testid={`chokepoint-card-${st.id}`}
                style={{
                  background: 'rgba(11, 20, 38, 0.78)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderLeft: `4px solid ${
                    risk === 'high' ? '#F87171' : risk === 'elevated' ? '#FBBF24' : '#38BDF8'
                  }`,
                  borderRadius: '10px',
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                      {pickText(st.name, locale)}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>
                      {pickText(st.region, locale)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background:
                          risk === 'high'
                            ? 'rgba(239, 68, 68, 0.16)'
                            : 'rgba(56, 189, 248, 0.14)',
                        color: risk === 'high' ? '#F87171' : '#7DD3FC',
                      }}
                    >
                      {pickText(st.trafficStatus, locale)}
                    </span>
                    <button
                      type="button"
                      data-testid={`chokepoint-edit-btn-${st.id}`}
                      onClick={() => (isEditing ? setEditingId(null) : startEditing(st))}
                      title={ui.editBtn}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--caelus-border-strong)',
                        background: 'rgba(15, 25, 45, 0.85)',
                        color: '#CBD5E1',
                        fontSize: '10px',
                        cursor: 'pointer',
                      }}
                    >
                      <Edit3 size={11} />
                      <span>{ui.editBtn}</span>
                    </button>
                  </div>
                </div>

                {ov && (
                  <div
                    data-testid={`chokepoint-provenance-${st.id}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(52, 211, 153, 0.35)',
                      borderRadius: '6px',
                      padding: '5px 8px',
                      fontSize: '10px',
                      color: '#6EE7B7',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <CheckCircle2 size={11} />
                      <span>{`${ui.operatorEditBadge} • ${ov.sourceUri} • SHA-256: ${ov.sha256Hex.slice(0, 12)}…`}</span>
                    </span>
                    <button
                      type="button"
                      data-testid={`chokepoint-reset-btn-${st.id}`}
                      onClick={() => void handleResetOverride(st.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        background: 'transparent',
                        border: 'none',
                        color: '#FCD34D',
                        fontSize: '10px',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <RotateCcw size={10} />
                      <span>{ui.resetBtn}</span>
                    </button>
                  </div>
                )}

                {isEditing ? (
                  <div
                    data-testid={`chokepoint-edit-form-${st.id}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      background: 'rgba(15, 25, 45, 0.9)',
                      border: '1px solid var(--caelus-border-strong)',
                      borderRadius: '8px',
                      padding: '10px',
                    }}
                  >
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.waitNbLabel}
                        <input
                          type="number"
                          step="0.1"
                          value={draftNb}
                          onChange={(e) => setDraftNb(e.target.value)}
                          className="caelus-input"
                          style={{ width: '100%', padding: '4px 6px', fontSize: '11px', marginTop: '2px' }}
                        />
                      </label>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.waitSbLabel}
                        <input
                          type="number"
                          step="0.1"
                          value={draftSb}
                          onChange={(e) => setDraftSb(e.target.value)}
                          className="caelus-input"
                          style={{ width: '100%', padding: '4px 6px', fontSize: '11px', marginTop: '2px' }}
                        />
                      </label>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.currentLabel}
                        <input
                          type="number"
                          step="0.1"
                          value={draftCurrent}
                          onChange={(e) => setDraftCurrent(e.target.value)}
                          className="caelus-input"
                          style={{ width: '100%', padding: '4px 6px', fontSize: '11px', marginTop: '2px' }}
                        />
                      </label>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.transitsLabel}
                        <input
                          type="number"
                          value={draftTransits}
                          onChange={(e) => setDraftTransits(e.target.value)}
                          className="caelus-input"
                          style={{ width: '100%', padding: '4px 6px', fontSize: '11px', marginTop: '2px' }}
                        />
                      </label>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 0.7fr', gap: '6px' }}>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.sourceLabel}
                        <input
                          type="text"
                          data-testid={`chokepoint-source-input-${st.id}`}
                          value={draftSource}
                          onChange={(e) => setDraftSource(e.target.value)}
                          placeholder={ui.sourcePlaceholder}
                          className="caelus-input"
                          style={{ width: '100%', padding: '5px 7px', fontSize: '11px', marginTop: '2px' }}
                        />
                      </label>
                      <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                        {ui.riskLabel}
                        <select
                          value={draftRisk}
                          onChange={(e) =>
                            setDraftRisk(e.target.value as 'normal' | 'elevated' | 'high')
                          }
                          className="caelus-input"
                          style={{ width: '100%', padding: '5px 7px', fontSize: '11px', marginTop: '2px' }}
                        >
                          <option value="normal">{t('ui.riskNormal')}</option>
                          <option value="elevated">{t('ui.riskElevated')}</option>
                          <option value="high">{t('ui.riskHigh')}</option>
                        </select>
                      </label>
                    </div>
                    <label style={{ fontSize: '10px', color: '#94A3B8' }}>
                      {ui.noteLabel}
                      <input
                        type="text"
                        value={draftNote}
                        onChange={(e) => setDraftNote(e.target.value)}
                        className="caelus-input"
                        style={{ width: '100%', padding: '5px 7px', fontSize: '11px', marginTop: '2px' }}
                      />
                    </label>
                    {formError && (
                      <div style={{ fontSize: '10.5px', color: '#F87171' }}>{formError}</div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="caelus-btn-ghost"
                        style={{ padding: '4px 9px', fontSize: '11px', cursor: 'pointer' }}
                      >
                        {ui.cancelBtn}
                      </button>
                      <button
                        type="button"
                        data-testid={`chokepoint-save-btn-${st.id}`}
                        onClick={() => void handleSaveOverride(st.id)}
                        className="caelus-btn-primary"
                        style={{ padding: '4px 10px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        {ui.saveProofBtn}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '8px',
                        fontSize: '12px',
                      }}
                    >
                      <div
                        style={{
                          background: 'rgba(15, 25, 45, 0.72)',
                          border: '1px solid var(--caelus-border-subtle)',
                          padding: '7px 9px',
                          borderRadius: '7px',
                        }}
                      >
                        <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>
                          {ui.waitLabel}
                        </div>
                        <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                          {`${waitNb} ${ui.hourUnit} / ${waitSb} ${ui.hourUnit}`}
                        </div>
                      </div>
                      <div
                        style={{
                          background: 'rgba(15, 25, 45, 0.72)',
                          border: '1px solid var(--caelus-border-subtle)',
                          padding: '7px 9px',
                          borderRadius: '7px',
                        }}
                      >
                        <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>
                          {ui.currentLabel}
                        </div>
                        <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 600 }}>
                          {`${currentKt} ${ui.knotsUnit}`}
                        </div>
                      </div>
                      <div
                        style={{
                          background: 'rgba(15, 25, 45, 0.72)',
                          border: '1px solid var(--caelus-border-subtle)',
                          padding: '7px 9px',
                          borderRadius: '7px',
                        }}
                      >
                        <div style={{ fontSize: '10.5px', color: 'var(--caelus-ink-muted)' }}>
                          {ui.transitsLabel}
                        </div>
                        <div style={{ color: 'var(--caelus-ink-primary)', fontWeight: 700 }}>
                          {transits}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--caelus-ink-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {noteText}
                    </div>
                  </>
                )}
              </div>
            );
          })}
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
                  {`${al.code} • `}
                  <span style={{ color: 'var(--caelus-ink-primary)' }}>{pickText(al.zone, locale)}</span>
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--caelus-ink-secondary)', marginTop: '3px' }}>
                  {pickText(al.summary, locale)}
                </div>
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
