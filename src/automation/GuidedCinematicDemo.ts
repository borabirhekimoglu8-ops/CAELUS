/**
 * CAELUS OS · Dalga 2 · Modül 10a (Neon)
 * Tek Tıkla "3-Dk Sinematik Jüri Sunum Modu" (GuidedCinematicDemo)
 *
 * Yatırımcı ve jüri sunumları için 180 saniyelik, otomatik ekran/kamera/çekmece
 * geçişli ve 4 dilde (TR / EN / EL / FR) anlatımlı canlı demo kontrolcüsü.
 * Anlatımdaki her iddia koddaki bir özelliğe dayanır; doğrulanamayan sayı ve garanti yoktur.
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
      tr: '1. Ana Ekran: Bugün, Seferler ve Veri Durumu',
      en: '1. Home: Today, Voyages and Data Status',
      el: '1. Αρχική: Σήμερα, Ταξίδια και Κατάσταση Δεδομένων',
      fr: '1. Accueil : aujourd’hui, voyages et état des données',
    },
    narrationByLocale: {
      tr: 'Ana ekran günün planıyla açılır: hava eşikleri, açık seferler ve son karar tek bantta. Her kararın yanında kaynağı ve saati görünür, veri yoksa ekran bunu açıkça söyler. İskelede saha modu aynı bilgiyi büyük düğmelerle verir.',
      en: 'The home screen opens on today’s plan: weather limits, open voyages and the latest decision in one band. Each decision shows its source and time, and when data is missing the screen says so plainly. On the quay, field mode gives the same picture with large buttons.',
      el: 'Η αρχική οθόνη ανοίγει με το πλάνο της ημέρας: όρια καιρού, ανοιχτά ταξίδια και την τελευταία απόφαση σε μία ζώνη. Κάθε απόφαση δείχνει την πηγή και την ώρα της, και όταν λείπουν δεδομένα η οθόνη το λέει καθαρά. Στην προβλήτα, η λειτουργία πεδίου δίνει την ίδια εικόνα με μεγάλα κουμπιά.',
      fr: 'L’écran d’accueil s’ouvre sur le plan du jour : seuils météo, voyages ouverts et dernière décision dans un seul bandeau. Chaque décision affiche sa source et son heure, et l’écran signale clairement les données manquantes. Sur le quai, le mode terrain donne la même vue avec de grands boutons.',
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
      tr: '2. 3B Deniz Haritası ve Rota',
      en: '2. 3D Sea Map and Route',
      el: '2. Τρισδιάστατος Ναυτικός Χάρτης και Διαδρομή',
      fr: '2. Carte marine 3D et route',
    },
    narrationByLocale: {
      tr: 'Sığacık – Samos hattını tek tıkla açıyoruz. Harita ekranın büyük bölümünü kaplar ve tek bir grafik bağlamı kullanır. Rüzgâr katmanı, çevrimiçi veri izni açıkken canlı hava verisini gösterir.',
      en: 'Opening the Sigacik – Samos route in one click. The map takes most of the screen and uses a single graphics context. The wind layer shows live weather when online data is allowed.',
      el: 'Ανοίγουμε τη γραμμή Σιγατζίκ – Σάμος με ένα κλικ. Ο χάρτης καταλαμβάνει το μεγαλύτερο μέρος της οθόνης και χρησιμοποιεί ένα μόνο γραφικό πλαίσιο. Το επίπεδο ανέμου δείχνει ζωντανό καιρό όταν επιτρέπονται τα διαδικτυακά δεδομένα.',
      fr: 'Nous ouvrons la ligne Sığacık – Samos en un clic. La carte occupe l’essentiel de l’écran et n’utilise qu’un seul contexte graphique. La couche vent affiche la météo en direct lorsque les données en ligne sont autorisées.',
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
      tr: '3. Rota Emniyeti ve Hız Hesabı',
      en: '3. Route Safety and Speed Calculation',
      el: '3. Ασφάλεια Διαδρομής και Υπολογισμός Ταχύτητας',
      fr: '3. Sécurité de route et calcul de vitesse',
    },
    narrationByLocale: {
      tr: 'Seçili katamaran için çökme, omurga altı su derinliği, yakıt, emisyon ve başabaş doluluk formüllerle hesaplanır. Sonuçlar karar desteğidir, son karar kaptan ve operasyon ekibindedir.',
      en: 'For the selected catamaran, squat, under-keel clearance, fuel, emissions and break-even load factor are calculated with standard formulas. The results support the decision, and the final call stays with the master and the operations team.',
      el: 'Για το επιλεγμένο καταμαράν υπολογίζονται με τύπους η καθίζηση, το βάθος κάτω από την τρόπιδα, τα καύσιμα, οι εκπομπές και η πληρότητα νεκρού σημείου. Τα αποτελέσματα υποστηρίζουν την απόφαση, και η τελική κρίση ανήκει στον πλοίαρχο και στην ομάδα επιχειρήσεων.',
      fr: 'Pour le catamaran choisi, le squat, le pied de pilote, le carburant, les émissions et le taux de remplissage d’équilibre sont calculés par formules. Les résultats aident à décider, et la décision finale reste au capitaine et à l’équipe d’exploitation.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'route_safety',
  },
  {
    id: 'open_red_team',
    durationSec: 24,
    titleByLocale: {
      tr: '4. Kırmızı Takım: Plana Karşı En Güçlü 5 İtiraz',
      en: '4. Red Team: The 5 Strongest Objections to the Plan',
      el: '4. Κόκκινη Ομάδα: Οι 5 Ισχυρότερες Αντιρρήσεις στο Σχέδιο',
      fr: '4. Équipe rouge : les 5 objections les plus fortes au plan',
    },
    narrationByLocale: {
      tr: 'Kırmızı Takım; Monte Carlo risk simülasyonu, bileşik şok ve fiyat rekabeti senaryolarını çalıştırıp planı zorlayabilecek en güçlü beş itirazı listeler. Bu bir senaryo aracıdır, tahmin değildir.',
      en: 'Red Team runs a Monte Carlo risk simulation, a compound shock scenario and a price competition scenario, then lists the five strongest objections that could break the plan. It is a scenario tool, not a forecast.',
      el: 'Η Κόκκινη Ομάδα εκτελεί προσομοίωση κινδύνου Monte Carlo, σενάριο σύνθετου σοκ και σενάριο ανταγωνισμού τιμών, και απαριθμεί τις πέντε ισχυρότερες αντιρρήσεις που θα μπορούσαν να ρίξουν το σχέδιο. Είναι εργαλείο σεναρίων, όχι πρόβλεψη.',
      fr: 'L’équipe rouge lance une simulation de risque Monte Carlo, un scénario de choc composé et un scénario de guerre des prix, puis liste les cinq objections les plus fortes contre le plan. C’est un outil de scénarios, pas une prévision.',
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
      tr: '5. Boş Hat Keşifçisi',
      en: '5. White-Space Route Finder',
      el: '5. Εντοπισμός Ανεκμετάλλευτων Γραμμών',
      fr: '5. Recherche de lignes inexploitées',
    },
    narrationByLocale: {
      tr: 'Boş Hat Keşifçisi, geminin su çekimi ve menziline uyan kayıtlı limanları, hava penceresini ve rakip yoğunluğunu birlikte değerlendirir. İncelemeye değer yeni hat adaylarını haritada gösterir.',
      en: 'The White-Space Route Finder weighs the registered ports that fit the vessel’s draft and range, the weather window and competitor density together. It shows new route candidates worth a closer look on the map.',
      el: 'Ο εντοπισμός ανεκμετάλλευτων γραμμών εξετάζει μαζί τα καταχωρημένα λιμάνια που ταιριάζουν στο βύθισμα και στην εμβέλεια του πλοίου, το καιρικό παράθυρο και την πυκνότητα ανταγωνισμού. Δείχνει στον χάρτη νέες υποψήφιες γραμμές που αξίζει να εξεταστούν.',
      fr: 'La recherche de lignes inexploitées croise les ports enregistrés compatibles avec le tirant d’eau et l’autonomie du navire, la fenêtre météo et la densité de concurrents. Elle montre sur la carte de nouvelles lignes candidates à étudier.',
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
      tr: '6. Sesli Seyir Defteri ve Ed25519 İmzası',
      en: '6. Voice Deck Logbook with Ed25519 Signature',
      el: '6. Φωνητικό Ημερολόγιο Γέφυρας με Υπογραφή Ed25519',
      fr: '6. Journal de bord vocal avec signature Ed25519',
    },
    narrationByLocale: {
      tr: 'Köprüüstünde dikte edilen not; saat, koordinat ve hava verisiyle deftere eklenir ve Ed25519 ile imzalanır. Kayıt sonradan değiştirilirse imza doğrulaması bunu gösterir.',
      en: 'A note dictated on the bridge is added to the logbook with time, coordinates and weather, and signed with Ed25519. If the entry is changed later, the signature check shows it.',
      el: 'Μια σημείωση που υπαγορεύεται στη γέφυρα προστίθεται στο ημερολόγιο με ώρα, συντεταγμένες και καιρό, και υπογράφεται με Ed25519. Αν η εγγραφή αλλάξει αργότερα, ο έλεγχος υπογραφής το δείχνει.',
      fr: 'Une note dictée à la passerelle est ajoutée au journal avec l’heure, les coordonnées et la météo, puis signée en Ed25519. Si l’entrée est modifiée ensuite, la vérification de signature le montre.',
    },
    targetScreen: 'passage',
    targetViewMode: 'map3d',
    targetDrawer: 'deck_logbook',
  },
  {
    id: 'open_eod_variance_and_watchlist',
    durationSec: 20,
    titleByLocale: {
      tr: '7. Gün Sonu Özeti ve İzleme Listesi',
      en: '7. End-of-Day Summary and Watchlist',
      el: '7. Σύνοψη Τέλους Ημέρας και Λίστα Παρακολούθησης',
      fr: '7. Bilan de fin de journée et liste de surveillance',
    },
    narrationByLocale: {
      tr: 'Gün sonu özeti, plan ile gerçekleşen arasındaki en büyük üç farkı ve yarın için tek bir aksiyonu çıkarır. İzleme listesi fiyat, gemi, yaptırım ve fırtına uyarıları için kural tutar; uyarılar bağlı veri kaynakları kadar günceldir.',
      en: 'The end-of-day summary picks out the three biggest gaps between plan and actual, plus one action for tomorrow. The watchlist keeps rules for price, vessel, sanctions and storm alerts, and the alerts are only as current as the connected data sources.',
      el: 'Η σύνοψη τέλους ημέρας εντοπίζει τις τρεις μεγαλύτερες αποκλίσεις μεταξύ σχεδίου και πραγματικότητας, και μία ενέργεια για αύριο. Η λίστα παρακολούθησης κρατά κανόνες για ειδοποιήσεις τιμών, πλοίων, κυρώσεων και καταιγίδων, που είναι τόσο επίκαιρες όσο οι συνδεδεμένες πηγές δεδομένων.',
      fr: 'Le bilan de fin de journée relève les trois plus grands écarts entre le plan et le réalisé, ainsi qu’une action pour demain. La liste de surveillance garde des règles d’alerte prix, navires, sanctions et tempêtes, aussi à jour que les sources de données connectées.',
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
      tr: '8. Uçak Modu: Bağlantısız Çalışma',
      en: '8. Airplane Mode: Working Offline',
      el: '8. Λειτουργία Πτήσης: Εργασία Χωρίς Σύνδεση',
      fr: '8. Mode avion : travail hors ligne',
    },
    narrationByLocale: {
      tr: 'Üst çubuktan Uçak Modunu açınca uygulama dış ağ çağrılarını keser. Harita, hesaplar, Kırmızı Takım ve seyir defteri cihazdaki verilerle çalışır; canlı hava ve haberler bağlantı gelene kadar bekler.',
      en: 'Turning on Airplane Mode in the top bar stops external network calls. The map, calculations, Red Team and logbook keep working on the data on the device, while live weather and news wait for the connection.',
      el: 'Με τη Λειτουργία Πτήσης από την επάνω μπάρα, η εφαρμογή σταματά τις εξωτερικές κλήσεις δικτύου. Ο χάρτης, οι υπολογισμοί, η Κόκκινη Ομάδα και το ημερολόγιο συνεχίζουν με τα δεδομένα της συσκευής, ενώ ο ζωντανός καιρός και οι ειδήσεις περιμένουν τη σύνδεση.',
      fr: 'En activant le mode avion depuis la barre du haut, l’application coupe les appels réseau externes. La carte, les calculs, l’équipe rouge et le journal continuent avec les données de l’appareil, tandis que la météo en direct et les actualités attendent la connexion.',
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
      tr: '9. 360° Gemi Stüdyosu ve Kapanış',
      en: '9. 360° Ship Studio and Close',
      el: '9. Στούντιο Πλοίου 360° και Κλείσιμο',
      fr: '9. Studio navire 360° et conclusion',
    },
    narrationByLocale: {
      tr: 'Son adımda harita kapanır ve 360 derece Gemi Stüdyosu açılır. CAELUS OS, liman ve rota kararlarını tek ekranda, kaynağı görünen verilerle hazırlamaya yardım eder.',
      en: 'Finally, the map closes and the 360-degree Ship Studio opens. CAELUS OS helps prepare port and route decisions on one screen, with data whose source is always visible.',
      el: 'Στο τελευταίο βήμα ο χάρτης κλείνει και ανοίγει το Στούντιο Πλοίου 360 μοιρών. Το CAELUS OS βοηθά να προετοιμάζονται αποφάσεις λιμένων και διαδρομών σε μία οθόνη, με δεδομένα που δείχνουν πάντα την πηγή τους.',
      fr: 'Pour finir, la carte se ferme et le studio navire à 360 degrés s’ouvre. CAELUS OS aide à préparer les décisions de port et de route sur un seul écran, avec des données dont la source reste visible.',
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
