import { straitDisplayName, type GazetteSection } from '../../services/marketIntel';

export interface MarketWatchCopy {
  listenItem: string;
  brand: string;
  stageName: string;
  editionLabel: string;
  issueLabel: string;
  live: string;
  cachedLive: string;
  loading: string;
  loadFailed: string;
  retry: string;
  refresh: string;
  fxHeading: string;
  fxNote: string;
  straitsHeading: string;
  straitsQueue: string;
  straitsTransit: string;
  straitsNoCoverage: string;
  openStraits: string;
  leadLabel: string;
  alsoIn: string;
  flashHeading: string;
  flashAlert: string;
  bulletinHeading: string;
  bulletinSub: string;
  bulletinPlay: string;
  bulletinPause: string;
  bulletinResume: string;
  bulletinPrev: string;
  bulletinNext: string;
  bulletinStop: string;
  bulletinRate: string;
  bulletinNow: string;
  bulletinIdle: string;
  bulletinUnsupported: string;
  bulletinIntro: string;
  bulletinSourcePrefix: string;
  bulletinOutro: string;
  bulletinVoice: string;
  searchPlaceholder: string;
  filterAll: string;
  sections: Record<GazetteSection, string>;
  sectionBlurbs: Record<GazetteSection, string>;
  archivePhoto: string;
  openSource: string;
  official: string;
  empty: string;
  emptyHint: string;
  sourcesHeading: string;
  sourceOk: string;
  sourceFail: string;
  rightsNote: string;
  age: { min: string; hour: string; day: string; now: string };
  socialHeading: string;
  regulationHeading: string;
}

const tr: MarketWatchCopy = {
  listenItem: 'Dinle',
  brand: 'CAELUS GAZETE',
  stageName: 'Piyasa Takibi',
  editionLabel: 'Canlı baskı',
  issueLabel: 'Sayı',
  live: 'CANLI',
  cachedLive: 'SON CANLI KAYIT',
  loading: 'Kaynaklar taranıyor',
  loadFailed: 'Gazete kaynaklarına ulaşılamadı',
  retry: 'Yeniden dene',
  refresh: 'Yenile',
  fxHeading: 'Kurlar',
  fxNote: 'Avrupa Merkez Bankası referans kurları',
  straitsHeading: 'Boğazlar',
  straitsQueue: 'demirde',
  straitsTransit: 'geçişte',
  straitsNoCoverage: 'AIS kapsamı yok',
  openStraits: 'Boğaz sayfasını aç',
  leadLabel: 'Günün haberi',
  alsoIn: 'Ayrıca',
  flashHeading: 'Son dakika',
  flashAlert: 'Uyarı',
  bulletinHeading: 'Sesli bülten',
  bulletinSub: 'Günün öne çıkan haberlerini sesli dinleyin',
  bulletinPlay: 'Bülteni oku',
  bulletinPause: 'Duraklat',
  bulletinResume: 'Sürdür',
  bulletinPrev: 'Önceki haber',
  bulletinNext: 'Sonraki haber',
  bulletinStop: 'Durdur',
  bulletinRate: 'Hız',
  bulletinNow: 'Şimdi okunuyor',
  bulletinIdle: 'Hazır',
  bulletinUnsupported: 'Bu tarayıcıda konuşma motoru yok',
  bulletinIntro: 'CAELUS Gazete, {{date}} baskısı. Günün öne çıkan {{count}} haberi.',
  bulletinSourcePrefix: 'Kaynak:',
  bulletinOutro: 'Bülten sona erdi. Haberlerin tamamı sayfadadır.',
  bulletinVoice: 'Ses',
  searchPlaceholder: 'Haber, kurum veya konu ara',
  filterAll: 'Tümü',
  sections: {
    mevzuat: 'Mevzuat ve kararlar',
    piyasa: 'Piyasa ve navlun',
    bogaz: 'Boğazlar ve güvenlik',
    sosyal: 'Sosyal medya',
    sektor: 'Sektör',
  },
  sectionBlurbs: {
    mevzuat: 'Resmî Gazete, IMO, AB ve sahil güvenlik düzenlemeleri',
    piyasa: 'Navlun, kiralama, yakıt ve gemi alım satım',
    bogaz: 'Boğazlar, kanallar ve deniz güvenliği',
    sosyal: 'Denizcilik toplulukları ve açık sosyal akışlar',
    sektor: 'Armatörler, limanlar ve teknoloji',
  },
  archivePhoto: 'arşiv görseli',
  openSource: 'Kaynağı aç',
  official: 'Resmî',
  empty: 'Bu filtreyle eşleşen haber yok',
  emptyHint: 'Aramayı temizleyin veya başka bir bölüm seçin.',
  sourcesHeading: 'Kaynak durumu',
  sourceOk: 'çalışıyor',
  sourceFail: 'yanıt vermedi',
  rightsNote:
    'Haber metinleri kaynaklarına aittir. Burada yalnızca başlık, kısa özet ve bağlantı gösterilir; tam metin için kaynağı açın.',
  age: { min: 'dk önce', hour: 'sa önce', day: 'gün önce', now: 'şimdi' },
  socialHeading: 'Sosyal medyada denizcilik',
  regulationHeading: 'Mevzuat ve kararlar',
};

const en: MarketWatchCopy = {
  listenItem: 'Listen',
  brand: 'CAELUS GAZETTE',
  stageName: 'Market Watch',
  editionLabel: 'Live edition',
  issueLabel: 'Issue',
  live: 'LIVE',
  cachedLive: 'LAST LIVE RECORD',
  loading: 'Scanning sources',
  loadFailed: 'Could not reach the gazette sources',
  retry: 'Try again',
  refresh: 'Refresh',
  fxHeading: 'FX',
  fxNote: 'European Central Bank reference rates',
  straitsHeading: 'Straits',
  straitsQueue: 'at anchor',
  straitsTransit: 'in transit',
  straitsNoCoverage: 'No AIS coverage',
  openStraits: 'Open the straits page',
  leadLabel: 'Lead story',
  alsoIn: 'Also in',
  flashHeading: 'Breaking',
  flashAlert: 'Alert',
  bulletinHeading: 'Audio bulletin',
  bulletinSub: 'Listen to the day’s top stories',
  bulletinPlay: 'Read the bulletin',
  bulletinPause: 'Pause',
  bulletinResume: 'Resume',
  bulletinPrev: 'Previous story',
  bulletinNext: 'Next story',
  bulletinStop: 'Stop',
  bulletinRate: 'Speed',
  bulletinNow: 'Now reading',
  bulletinIdle: 'Ready',
  bulletinUnsupported: 'This browser has no speech engine',
  bulletinIntro: 'CAELUS Gazette, {{date}} edition. The {{count}} top stories of the day.',
  bulletinSourcePrefix: 'Source:',
  bulletinOutro: 'End of bulletin. Every story is on the page.',
  bulletinVoice: 'Voice',
  searchPlaceholder: 'Search stories, agencies or topics',
  filterAll: 'All',
  sections: {
    mevzuat: 'Rules and decisions',
    piyasa: 'Markets and freight',
    bogaz: 'Straits and security',
    sosyal: 'Social media',
    sektor: 'Industry',
  },
  sectionBlurbs: {
    mevzuat: 'Official Gazette, IMO, EU and coast guard rules',
    piyasa: 'Freight, charters, fuel and ship sales',
    bogaz: 'Straits, canals and maritime security',
    sosyal: 'Maritime communities and open social feeds',
    sektor: 'Owners, ports and technology',
  },
  archivePhoto: 'archive photo',
  openSource: 'Open source',
  official: 'Official',
  empty: 'No stories match this filter',
  emptyHint: 'Clear the search or pick another section.',
  sourcesHeading: 'Source status',
  sourceOk: 'online',
  sourceFail: 'no response',
  rightsNote:
    'Story text belongs to its publishers. Only the headline, a short summary and a link are shown here; open the source for the full text.',
  age: { min: 'min ago', hour: 'h ago', day: 'd ago', now: 'now' },
  socialHeading: 'Maritime on social media',
  regulationHeading: 'Rules and decisions',
};

const el: MarketWatchCopy = {
  listenItem: 'Ακρόαση',
  brand: 'CAELUS GAZETTE',
  stageName: 'Παρακολούθηση Αγοράς',
  editionLabel: 'Ζωντανή έκδοση',
  issueLabel: 'Τεύχος',
  live: 'ΖΩΝΤΑΝΑ',
  cachedLive: 'ΤΕΛΕΥΤΑΙΑ ΖΩΝΤΑΝΗ ΚΑΤΑΓΡΑΦΗ',
  loading: 'Σάρωση πηγών',
  loadFailed: 'Δεν ήταν δυνατή η πρόσβαση στις πηγές της εφημερίδας',
  retry: 'Δοκιμάστε ξανά',
  refresh: 'Ανανέωση',
  fxHeading: 'Συνάλλαγμα',
  fxNote: 'Ισοτιμίες αναφοράς της Ευρωπαϊκής Κεντρικής Τράπεζας',
  straitsHeading: 'Στενά',
  straitsQueue: 'σε αγκυροβόληση',
  straitsTransit: 'σε διέλευση',
  straitsNoCoverage: 'Χωρίς κάλυψη AIS',
  openStraits: 'Άνοιγμα της σελίδας στενών',
  leadLabel: 'Κύριο θέμα',
  alsoIn: 'Επίσης σε',
  flashHeading: 'Έκτακτα',
  flashAlert: 'Προειδοποίηση',
  bulletinHeading: 'Φωνητικό δελτίο',
  bulletinSub: 'Ακούστε τα κυριότερα θέματα της ημέρας',
  bulletinPlay: 'Ανάγνωση δελτίου',
  bulletinPause: 'Παύση',
  bulletinResume: 'Συνέχεια',
  bulletinPrev: 'Προηγούμενο θέμα',
  bulletinNext: 'Επόμενο θέμα',
  bulletinStop: 'Διακοπή',
  bulletinRate: 'Ταχύτητα',
  bulletinNow: 'Τώρα διαβάζεται',
  bulletinIdle: 'Έτοιμο',
  bulletinUnsupported: 'Αυτό το πρόγραμμα περιήγησης δεν διαθέτει μηχανή ομιλίας',
  bulletinIntro: 'CAELUS Gazette, έκδοση {{date}}. Τα {{count}} κυριότερα θέματα της ημέρας.',
  bulletinSourcePrefix: 'Πηγή:',
  bulletinOutro: 'Τέλος δελτίου. Κάθε θέμα βρίσκεται στη σελίδα.',
  bulletinVoice: 'Φωνή',
  searchPlaceholder: 'Αναζήτηση θεμάτων, φορέων ή αντικειμένων',
  filterAll: 'Όλα',
  sections: {
    mevzuat: 'Κανόνες και αποφάσεις',
    piyasa: 'Αγορές και ναύλοι',
    bogaz: 'Στενά και ασφάλεια',
    sosyal: 'Κοινωνικά μέσα',
    sektor: 'Κλάδος',
  },
  sectionBlurbs: {
    mevzuat: 'Επίσημη Εφημερίδα, IMO, ΕΕ και κανόνες ακτοφυλακής',
    piyasa: 'Ναύλοι, ναυλώσεις, καύσιμα και πωλήσεις πλοίων',
    bogaz: 'Στενά, κανάλια και ναυτική ασφάλεια',
    sosyal: 'Ναυτιλιακές κοινότητες και ανοιχτές κοινωνικές ροές',
    sektor: 'Πλοιοκτήτες, λιμάνια και τεχνολογία',
  },
  archivePhoto: 'φωτογραφία αρχείου',
  openSource: 'Άνοιγμα πηγής',
  official: 'Επίσημο',
  empty: 'Κανένα θέμα δεν ταιριάζει με αυτό το φίλτρο',
  emptyHint: 'Καθαρίστε την αναζήτηση ή διαλέξτε άλλη ενότητα.',
  sourcesHeading: 'Κατάσταση πηγών',
  sourceOk: 'σε λειτουργία',
  sourceFail: 'χωρίς απάντηση',
  rightsNote:
    'Το κείμενο των θεμάτων ανήκει στους εκδότες τους. Εδώ εμφανίζονται μόνο ο τίτλος, μια σύντομη περίληψη και ένας σύνδεσμος· ανοίξτε την πηγή για το πλήρες κείμενο.',
  age: { min: 'λ πριν', hour: 'ω πριν', day: 'ημ πριν', now: 'τώρα' },
  socialHeading: 'Η ναυτιλία στα κοινωνικά μέσα',
  regulationHeading: 'Κανόνες και αποφάσεις',
};

const fr: MarketWatchCopy = {
  listenItem: 'Écouter',
  brand: 'CAELUS GAZETTE',
  stageName: 'Veille marché',
  editionLabel: 'Édition en direct',
  issueLabel: 'Numéro',
  live: 'EN DIRECT',
  cachedLive: 'DERNIER ENREGISTREMENT EN DIRECT',
  loading: 'Analyse des sources',
  loadFailed: 'Impossible de joindre les sources de la gazette',
  retry: 'Réessayer',
  refresh: 'Actualiser',
  fxHeading: 'Change',
  fxNote: 'Taux de référence de la Banque centrale européenne',
  straitsHeading: 'Détroits',
  straitsQueue: 'au mouillage',
  straitsTransit: 'en transit',
  straitsNoCoverage: 'Pas de couverture AIS',
  openStraits: 'Ouvrir la page des détroits',
  leadLabel: 'À la une',
  alsoIn: 'Aussi dans',
  flashHeading: 'Dernière minute',
  flashAlert: 'Alerte',
  bulletinHeading: 'Bulletin audio',
  bulletinSub: 'Écoutez les principaux sujets du jour',
  bulletinPlay: 'Lire le bulletin',
  bulletinPause: 'Pause',
  bulletinResume: 'Reprendre',
  bulletinPrev: 'Sujet précédent',
  bulletinNext: 'Sujet suivant',
  bulletinStop: 'Arrêter',
  bulletinRate: 'Vitesse',
  bulletinNow: 'En cours de lecture',
  bulletinIdle: 'Prêt',
  bulletinUnsupported: 'Ce navigateur n’a pas de moteur vocal',
  bulletinIntro: 'CAELUS Gazette, édition du {{date}}. Les {{count}} principaux sujets du jour.',
  bulletinSourcePrefix: 'Source :',
  bulletinOutro: 'Fin du bulletin. Chaque sujet figure sur la page.',
  bulletinVoice: 'Voix',
  searchPlaceholder: 'Rechercher des sujets, des organismes ou des thèmes',
  filterAll: 'Tout',
  sections: {
    mevzuat: 'Règles et décisions',
    piyasa: 'Marchés et fret',
    bogaz: 'Détroits et sûreté',
    sosyal: 'Réseaux sociaux',
    sektor: 'Secteur',
  },
  sectionBlurbs: {
    mevzuat: 'Journal officiel, OMI, UE et règles des garde-côtes',
    piyasa: 'Fret, affrètements, carburant et ventes de navires',
    bogaz: 'Détroits, canaux et sûreté maritime',
    sosyal: 'Communautés maritimes et flux sociaux ouverts',
    sektor: 'Armateurs, ports et technologie',
  },
  archivePhoto: 'photo d’archive',
  openSource: 'Ouvrir la source',
  official: 'Officiel',
  empty: 'Aucun sujet ne correspond à ce filtre',
  emptyHint: 'Effacez la recherche ou choisissez une autre rubrique.',
  sourcesHeading: 'État des sources',
  sourceOk: 'en ligne',
  sourceFail: 'sans réponse',
  rightsNote:
    'Le texte des articles appartient à leurs éditeurs. Seuls le titre, un bref résumé et un lien sont affichés ici ; ouvrez la source pour le texte complet.',
  age: { min: 'min', hour: 'h', day: 'j', now: 'à l’instant' },
  socialHeading: 'Le maritime sur les réseaux sociaux',
  regulationHeading: 'Règles et décisions',
};

/** Arayüz diline göre gazete metinleri. */
export function marketWatchCopyFor(locale: string): MarketWatchCopy {
  return locale === 'tr' ? tr : locale === 'el' ? el : locale === 'fr' ? fr : en;
}

const FEED_SOURCE_NAMES: Readonly<Record<string, Readonly<Record<'en' | 'el' | 'fr', string>>>> = {
  'gn-mevzuat': { en: 'Official Gazette & regulations', el: 'Επίσημη Εφημερίδα & κανονισμοί', fr: 'Journal officiel & règlements' },
  'gn-kegm': { en: 'Coastal Safety (KEGM) notices', el: 'Ανακοινώσεις Ακτοφυλακής (KEGM)', fr: 'Avis de sécurité côtière (KEGM)' },
  'gn-bogaz': { en: 'Turkish Straits news', el: 'Νέα των Στενών', fr: 'Nouvelles des détroits' },
  'gn-piyasa-tr': { en: 'Maritime market (TR)', el: 'Ναυτιλιακή αγορά (TR)', fr: 'Marché maritime (TR)' },
  'gn-imo': { en: 'IMO & EU regulations', el: 'Κανονισμοί IMO & ΕΕ', fr: 'Règlements OMI & UE' },
  'gn-security': { en: 'Maritime security', el: 'Ναυτική ασφάλεια', fr: 'Sûreté maritime' },
  'gn-freight': { en: 'Freight & dry bulk', el: 'Ναύλοι & ξηρό φορτίο', fr: 'Fret & vrac sec' },
  fedreg: { en: 'Federal Register (US Coast Guard)', el: 'Federal Register (Ακτοφυλακή ΗΠΑ)', fr: 'Federal Register (Garde-côtes É.-U.)' },
};

const FEED_ID_BY_TR_NAME: Readonly<Record<string, string>> = {
  'Resmî Gazete ve mevzuat': 'gn-mevzuat',
  'Kıyı Emniyeti duyuruları': 'gn-kegm',
  'Boğaz haberleri': 'gn-bogaz',
  'Denizcilik piyasası': 'gn-piyasa-tr',
  'IMO ve AB düzenlemeleri': 'gn-imo',
  'Deniz güvenliği': 'gn-security',
  'Navlun ve kuru yük': 'gn-freight',
  'Federal Register (ABD Sahil Güvenlik)': 'fedreg',
};

const FEDREG_PREFIX: Readonly<Record<'en' | 'el' | 'fr', string>> = {
  en: 'US Federal Register',
  el: 'Federal Register ΗΠΑ',
  fr: 'Federal Register (É.-U.)',
};

const EXTRA_STRAIT_NAMES: Readonly<Record<string, Readonly<Record<'en' | 'el' | 'fr', string>>>> = {
  hormuz: { en: 'Strait of Hormuz', el: 'Στενά του Ορμούζ', fr: 'Détroit d’Ormuz' },
  suez: { en: 'Suez Canal', el: 'Διώρυγα του Σουέζ', fr: 'Canal de Suez' },
  bab_el_mandeb: { en: 'Bab el-Mandeb', el: 'Μπαμπ ελ-Μαντέμπ', fr: 'Bab el-Mandeb' },
  malacca: { en: 'Strait of Malacca', el: 'Στενά της Μαλάκκας', fr: 'Détroit de Malacca' },
  panama: { en: 'Panama Canal', el: 'Διώρυγα του Παναμά', fr: 'Canal de Panama' },
  gibraltar: { en: 'Strait of Gibraltar', el: 'Στενά του Γιβραλτάρ', fr: 'Détroit de Gibraltar' },
};

const nonTrLang = (locale: string): 'en' | 'el' | 'fr' => (locale === 'el' || locale === 'fr' ? locale : 'en');

/** Localizes Turkish-named gazette feed definitions in EN/EL/FR while preserving international brand names. */
export function localizeGazetteSource(source: { id: string; name: string }, locale: string): string {
  if (locale === 'tr') return source.name;
  const lang = nonTrLang(locale);
  return FEED_SOURCE_NAMES[source.id]?.[lang] ?? localizeGazettePublisher(source.name, locale);
}

/** Localizes a story's publisher label only when it falls back to a Turkish feed name or Turkish Federal Register prefix. */
export function localizeGazettePublisher(name: string, locale: string): string {
  if (locale === 'tr') return name;
  const lang = nonTrLang(locale);
  const feedId = FEED_ID_BY_TR_NAME[name];
  if (feedId) return FEED_SOURCE_NAMES[feedId]?.[lang] ?? name;
  if (name.startsWith('ABD Federal Register')) {
    return name.replace('ABD Federal Register', FEDREG_PREFIX[lang]);
  }
  return name;
}

/** Localizes strait names shown in the gazette, including world chokepoints beyond Bosphorus/Dardanelles. */
export function localizeGazetteStrait(strait: { id: string; name: string }, locale: string): string {
  if (locale === 'tr') return strait.name;
  const lang = nonTrLang(locale);
  return EXTRA_STRAIT_NAMES[strait.id]?.[lang] ?? straitDisplayName(strait, locale);
}

/** Haber öğesi görseli yoksa kullanılan gerçek arşiv fotoğrafları (yerel, `public/assets/v6`). */
export const ARCHIVE_PHOTOS: Record<GazetteSection, string> = {
  bogaz: '/assets/v7/bosphorus-photo-art.webp',
  piyasa: '/assets/v6/hero-container-ship.jpg',
  mevzuat: '/assets/v6/vessel-bridge.jpg',
  sosyal: '/assets/v7/bosphorus-photo-art.webp',
  sektor: '/assets/v6/hero-container-ship.jpg',
};
