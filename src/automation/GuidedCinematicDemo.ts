/**
 * CAELUS OS · Dalga 2 · Modül 10a (Neon)
 * Tek Tıkla "3-Dk Sinematik Jüri Sunum Modu" (GuidedCinematicDemo)
 *
 * NATO DIANA & Lloyd's Lab jürisi için 180 saniyelik, otomatik ekran/kamera/çekmece
 * geçişli ve 4 dilde (TR / EN / EL / FR) anlatımlı canlı sinematik demo kontrolcüsü.
 */

import type { PassageDrawerId, SceneViewMode } from '../theme/caelusPalette';
import type { BridgeLightingMode } from '../theme/ecdisPalettes';
import type { BriefingLocale } from './EndOfDayVarianceBot';

export type DemoActionStepKind =
  | 'home_intro'
  | 'launch_3d_corridor'
  | 'select_vessel_and_safety'
  | 'open_red_team'
  | 'open_whitespace_finder'
  | 'open_ed25519_logbook'
  | 'open_eod_variance_and_watchlist'
  | 'toggle_offline_airplane_test'
  | 'open_ship_studio_360';

export interface GuidedDemoChapter {
  index: number;
  id: DemoActionStepKind;
  durationSec: number;
  startSec: number;
  endSec: number;
  titleByLocale: Record<BriefingLocale, string>;
  narrationByLocale: Record<BriefingLocale, string>;
  targetScreen: 'home' | 'passage';
  targetViewMode?: SceneViewMode;
  targetDrawer?: PassageDrawerId;
  targetWave2Tab?: 'red_team' | 'whitespace' | 'eod_variance' | 'meeting_vhf' | 'competitor_parser';
  targetLighting?: BridgeLightingMode;
  enableOfflineMode?: boolean;
  showWatchlist?: boolean;
  selectDefaultCorridor?: [string, string];
  selectVesselImo?: string;
}

const RAW_CHAPTERS: Array<Omit<GuidedDemoChapter, 'index' | 'startSec' | 'endSec'>> = [
  {
    id: 'home_intro',
    durationSec: 16,
    titleByLocale: {
      tr: '1. Sıfır Sürtünmeli Küresel Denizcilik Komuta Merkezi',
      en: '1. Zero-Friction Global Maritime Command Center',
      el: '1. Παγκόσμιο Κέντρο Ναυτιλιακής Διοίκησης Μηδενικής Τριβής',
      fr: '1. Centre de Commandement Maritime Mondial Sans Friction',
    },
    narrationByLocale: {
      tr: 'CAELUS OS, sıfır varsayılan sahte veriyle 116.000 resmi UN/LOCODE limanında ve 102.000 gerçek IMO gemisinde tamamen çevrimdışı çalışan deterministik karar işletim sistemidir.',
      en: 'CAELUS OS is a 100% offline deterministic maritime command platform spanning 116,000 official UN/LOCODE ports and 102,000 verified IMO vessels with zero synthetic defaults.',
      el: 'Το CAELUS OS είναι ένα 100% εκτός σύνδεσης ντετερμινιστικό σύστημα ναυτιλιακής διοίκησης σε 116.000 λιμένες UN/LOCODE και 102.000 πλοία IMO.',
      fr: 'CAELUS OS est un poste de commandement maritime déterministe 100 % hors ligne couvrant 116 000 ports UN/LOCODE et 102 000 navires IMO vérifiés.',
    },
    targetScreen: 'home',
    targetLighting: 'dusk',
    enableOfflineMode: false,
    showWatchlist: false,
  },
  {
    id: 'launch_3d_corridor',
    durationSec: 22,
    titleByLocale: {
      tr: '2. 3B Deniz Haritası, Batimetri UKC ve Canlı Rüzgâr Akışı',
      en: '2. 3D Sea Map, Bathymetry UKC & Live Wind Flow',
      el: '2. Τρισδιάστατος Χάρτης, Βαθυμετρία UKC & Ροή Ανέμου',
      fr: '2. Carte Marine 3D, Bathymétrie UKC et Flux de Vent',
    },
    narrationByLocale: {
      tr: 'Sığacık – Samos hattını tek tıkla açıyoruz. Sahnenin yüzde 85’inden fazlası kesintisiz 3B haritaya ayrılır; tekil grafik bağlamıyla Intel Iris Xe üzerinde akıcı performans korunur.',
      en: 'Opening the Sigacik–Samos corridor in one click. Over 85% of the viewport stays open for the 3D maritime stage while maintaining a strict single graphics context budget.',
      el: 'Ανοίγουμε τη γραμμή Σιγατζίκ–Σάμος με ένα κλικ. Πάνω από το 85% της οθόνης παραμένει ανοιχτό για τον τρισδιάστατο χάρτη.',
      fr: 'Ouverture du corridor Sigacik–Samos en un clic. Plus de 85 % de l’écran reste dégagé pour la scène maritime 3D avec un contexte graphique unique.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: null,
    targetLighting: 'dusk',
    selectDefaultCorridor: ['TRSEF', 'GRSMI'],
    selectVesselImo: '8607933',
  },
  {
    id: 'select_vessel_and_safety',
    durationSec: 20,
    titleByLocale: {
      tr: '3. Deterministik Rota Emniyeti ve Hız Optimizasyonu',
      en: '3. Deterministic Route Safety & Speed Optimization',
      el: '3. Ντετερμινιστική Ασφάλεια Διαδρομής & Βελτιστοποίηση Ταχύτητας',
      fr: '3. Sécurité Déterministe de Route et Optimisation de Vitesse',
    },
    narrationByLocale: {
      tr: 'Seçili yüksek hızlı katamaran için çökme, omurga altı su derinliği, yakıt, karbon ve başabaş doluluk kesin matematikle doğrulanır; sıfır halüsinasyon garanti edilir.',
      en: 'For the selected high-speed catamaran, squat, under-keel clearance, fuel burn, emissions, and break-even load factor are proven mathematically with zero hallucination.',
      el: 'Για το επιλεγμένο ταχύπλοο καταμαράν υπολογίζονται με ακρίβεια το UKC, τα καύσιμα, οι εκπομπές και το νεκρό σημείο πληρότητας.',
      fr: 'Pour le catamaran rapide sélectionné, le dégagement sous quille, la consommation, les émissions et le seuil de rentabilité sont vérifiés sans hallucination.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'route_safety',
  },
  {
    id: 'open_red_team',
    durationSec: 24,
    titleByLocale: {
      tr: '4. Uygulama İçi "Kırmızı Takım" (En Sert 5 Karşı-Argüman)',
      en: '4. In-App Red Team Devil’s Advocate (Top 5 Counter-Arguments)',
      el: '4. Εσωτερική «Κόκκινη Ομάδα» (5 Ισχυρότερα Αντεπιχειρήματα)',
      fr: '4. « Équipe Rouge » Intégrée (5 Contre-Arguments Chiffrés)',
    },
    narrationByLocale: {
      tr: 'Kırmızı Takım tek tıkla Monte Carlo kuyruk riski, 4 eşzamanlı krizli bileşik şok ve rakip fiyat savaşı motorlarını çalıştırıp bu planı batırabilecek en sert 5 veri-destekli karşı-argümanı çıkarır.',
      en: 'With one click, Red Team executes Monte Carlo tail risk, four-crisis compound shock, and game-theoretic price-war models to surface the five hardest data-backed counter-arguments.',
      el: 'Με ένα κλικ η Κόκκινη Ομάδα εκτελεί Monte Carlo, σύνθετο σοκ και θεωρία παιγνίων, αναδεικνύοντας τα 5 ισχυρότερα τεκμηριωμένα αντεπιχειρήματα.',
      fr: 'En un clic, l’Équipe Rouge lance Monte Carlo, les chocs composés et l’équilibre concurrentiel pour exposer les 5 contre-arguments les plus sévères.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'autonomous_wave2',
    targetWave2Tab: 'red_team',
  },
  {
    id: 'open_whitespace_finder',
    durationSec: 22,
    titleByLocale: {
      tr: '5. Küresel Boş Hat Keşifçisi (White-Space Corridor Finder)',
      en: '5. Global White-Space Corridor Finder',
      el: '5. Παγκόσμιος Ανιχνευτής Νέων Ακάλυπτων Γραμμών',
      fr: '5. Détecteur Mondial de Nouveaux Corridors Maritimes',
    },
    narrationByLocale: {
      tr: 'Boş Hat Keşifçisi, geminin su çekimi ve menziline göre küresel liman ağını, hava penceresini ve rakip yoğunluğunu tarayıp yüksek kârlı bakir koridorları haritada önerir.',
      en: 'The White-Space Corridor Finder scans global ports, weather operability windows, and competitor density for the vessel draft and range to recommend underserved high-yield routes.',
      el: 'Ο ανιχνευτής σαρώνει παγκόσμιους λιμένες, καιρικά παράθυρα και ανταγωνισμό προτείνοντας νέες γραμμές υψηλής απόδοσης.',
      fr: 'Le détecteur analyse les ports mondiaux, les fenêtres météo et la densité concurrentielle pour proposer de nouvelles routes rentables et peu desservies.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'autonomous_wave2',
    targetWave2Tab: 'whitespace',
  },
  {
    id: 'open_ed25519_logbook',
    durationSec: 20,
    titleByLocale: {
      tr: '6. Çevrimdışı Sesli Seyir Defteri (Ed25519 Kriptografik İmza)',
      en: '6. Offline Voice Deck Logbook (Ed25519 Cryptographic Signature)',
      el: '6. Ημερολόγιο Γέφυρας Φωνής Εκτός Σύνδεσης (Υπογραφή Ed25519)',
      fr: '6. Journal de Bord Vocal Hors Ligne (Signature Ed25519)',
    },
    narrationByLocale: {
      tr: 'Köprüüstünde dikte edilen her operasyonel not; zaman damgası, aktif koordinat, hava verisi ve değiştirilemez Ed25519 kriptografik imzasıyla resmi seyir defterine işlenir.',
      en: 'Every dictated bridge note is enriched with timestamp, live coordinates, weather, and a tamper-evident Ed25519 cryptographic signature inside the official deck logbook.',
      el: 'Κάθε φωνητική καταχώριση γέφυρας σφραγίζεται με συντεταγμένες, καιρό και κρυπτογραφική υπογραφή Ed25519.',
      fr: 'Chaque note dictée à la passerelle est horodatée, enrichie des coordonnées et météo, puis scellée par signature cryptographique Ed25519.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'deck_logbook',
  },
  {
    id: 'open_eod_variance_and_watchlist',
    durationSec: 20,
    titleByLocale: {
      tr: '7. 60 Sn Gün Sonu Sapma Brifingi & Proaktif Watchlist Alarmları',
      en: '7. 60-Sec End-of-Day Variance Briefing & Proactive Watchlist',
      el: '7. Ενημέρωση Απόκλισης 60″ & Προληπτικές Ειδοποιήσεις',
      fr: '7. Briefing d’Écart 60 s & Alertes Proactives de Surveillance',
    },
    narrationByLocale: {
      tr: 'Gün sonu botu planlanan ve gerçekleşen farktan en büyük 3 sapma nedenini ve yarın için tek somut aksiyonu 60 saniyede özetlerken Watchlist fiyat, AIS, yaptırım ve fırtına alarmlarını anında iletir.',
      en: 'The End-of-Day Variance Bot isolates the top 3 profit variance drivers and one concrete action for tomorrow in 60 seconds, while Watchlist monitors pricing, AIS, sanctions, and storms.',
      el: 'Η ενημέρωση ημέρας εντοπίζει τις 3 βασικές αποκλίσεις και 1 δράση για αύριο, ενώ οι ειδοποιήσεις παρακολουθούν τιμές, AIS, κυρώσεις και καιρό.',
      fr: 'Le module de clôture isole les 3 causes majeures d’écart et une action concrète pour demain en 60 secondes, complété par les alertes prix, AIS, sanctions et tempête.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'autonomous_wave2',
    targetWave2Tab: 'eod_variance',
    showWatchlist: true,
  },
  {
    id: 'toggle_offline_airplane_test',
    durationSec: 16,
    titleByLocale: {
      tr: '8. Canlı Uçak Modu Doğrulaması (%100 Hava Boşluklu Savunma Hazırlığı)',
      en: '8. Live Airplane Mode Verification (100% Air-Gapped Readiness)',
      el: '8. Ζωντανή Επιβεβαίωση Λειτουργίας Εκτός Σύνδεσης',
      fr: '8. Vérification Mode Avion en Direct (Autonomie 100 % Hors Ligne)',
    },
    narrationByLocale: {
      tr: 'Üst çubuktan Uçak Modunu açarak tüm harici ağ çağrılarını kesiyoruz. NATO DIANA ve açık deniz görevlerinde harita, CAELUS Çekirdek, Kırmızı Takım ve defter sıfır kesintiyle çalışmaya devam eder.',
      en: 'Activating Airplane Mode blocks all external network calls. For NATO DIANA and open-sea missions, mapping, voice command, Red Team, and logbook run with zero interruption.',
      el: 'Ενεργοποιώντας τη Λειτουργία Πτήσης διακόπτεται κάθε εξωτερική κλήση — όλα τα συστήματα λειτουργούν αδιάλειπτα εκτός σύνδεσης.',
      fr: 'L’activation du Mode Avion coupe tout appel réseau externe : carte, commande vocale, Équipe Rouge et journal fonctionnent sans interruption.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: null,
    enableOfflineMode: true,
    showWatchlist: false,
  },
  {
    id: 'open_ship_studio_360',
    durationSec: 20,
    titleByLocale: {
      tr: '9. 360° Gemi Stüdyosu & Tekil Grafik Bütçesi Kapanışı',
      en: '9. 360° Ship Studio & Single Graphics Context Finale',
      el: '9. Στούντιο Πλοίου 360° & Ολοκλήρωση Παρουσίασης',
      fr: '9. Studio Navire 360° & Final à Contexte Graphique Unique',
    },
    narrationByLocale: {
      tr: 'Son adımda 3B harita bağlamı temizce serbest bırakılıp 360 derece Gemi İnceleme Stüdyosuna geçiliyor. CAELUS OS, gerçek mühendislik verisiyle denizcilik karar süreçlerini saniyelere indirir.',
      en: 'Finally, the 3D map context is cleanly released before opening the 360-degree Ship Studio. CAELUS OS compresses weeks of maritime engineering analysis into deterministic seconds.',
      el: 'Στο τελευταίο βήμα μεταβαίνουμε στο Στούντιο Πλοίου 360° με ασφαλή διαχείριση γραφικών. Το CAELUS OS συμπυκνώνει εβδομάδες ανάλυσης σε δευτερόλεπτα.',
      fr: 'Enfin, le contexte de la carte 3D est libéré proprement pour ouvrir le Studio Navire 360°. CAELUS OS transforme des semaines d’études en secondes déterministes.',
    },
    targetScreen: 'passage',
    targetViewMode: 'ship360',
    targetDrawer: null,
    enableOfflineMode: true,
    showWatchlist: false,
  },
];

let cursorSec = 0;
export const CINEMATIC_DEMO_CHAPTERS: readonly GuidedDemoChapter[] = RAW_CHAPTERS.map((ch, idx) => {
  const startSec = cursorSec;
  cursorSec += ch.durationSec;
  return {
    ...ch,
    index: idx,
    startSec,
    endSec: cursorSec,
  };
});

export const TOTAL_GUIDED_DEMO_DURATION_SEC = cursorSec; // 180 seconds (3 minutes exact)

export interface GuidedDemoState {
  running: boolean;
  paused: boolean;
  chapterIndex: number;
  elapsedSec: number;
  totalDurationSec: number;
  speedMultiplier: number;
}

export function getDemoChapterAtSecond(elapsedSec: number): GuidedDemoChapter {
  const clamped = Math.max(0, Math.min(TOTAL_GUIDED_DEMO_DURATION_SEC - 0.01, elapsedSec));
  return (
    CINEMATIC_DEMO_CHAPTERS.find((ch) => clamped >= ch.startSec && clamped < ch.endSec) ??
    CINEMATIC_DEMO_CHAPTERS[CINEMATIC_DEMO_CHAPTERS.length - 1]
  );
}

export function formatDemoTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
