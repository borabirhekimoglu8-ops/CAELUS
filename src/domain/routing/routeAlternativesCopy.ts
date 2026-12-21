import type { Passage } from 'searoute-ts';
import type { CaelusLocale } from '../../i18n';

export interface RouteAlternativesCopy {
  readonly triggerLabel: string;
  readonly triggerAria: string;
  readonly drawerTitle: string;
  readonly drawerSubtitle: string;
  readonly closeAria: string;
  readonly needPortsHint: string;
  readonly loadingRoutes: string;
  readonly routesFailed: string;
  readonly primaryTitle: string;
  readonly avoidTitlePrefix: string;
  readonly distanceLabel: string;
  readonly timeLabel: string;
  readonly timeUnknown: string;
  readonly extraLabel: string;
  readonly passagesLabel: string;
  readonly noPassages: string;
  readonly speedLabel: string;
  readonly waveLabel: string;
  readonly waveHint: string;
  readonly checkHeading: string;
  readonly checkNotRun: string;
  readonly checkRunning: string;
  readonly checkSafe: string;
  readonly checkViolated: string;
  readonly checkUnverified: string;
  readonly onlyRouteNote: string;
  readonly nm: string;
  readonly hours: string;
  readonly passageNames: Partial<Record<Passage, string>>;
}

export const ROUTE_ALTERNATIVES_COPY: Record<CaelusLocale, RouteAlternativesCopy> = {
  tr: {
    triggerLabel: 'Rota seçenekleri',
    triggerAria: 'Seçili iki liman arasında iki ya da üç rota seçeneğini ve kural kontrolünü göster',
    drawerTitle: 'Rota seçenekleri',
    drawerSubtitle: 'Seçenekler mevcut deniz rota motorundan gelir. Hiçbir rota Z3 kural kontrolü olmadan uygun gösterilmez.',
    closeAria: 'Kapat',
    needPortsHint: 'Önce çıkış ve varış limanını seçin.',
    loadingRoutes: 'Rotalar hesaplanıyor…',
    routesFailed: 'Rotalar hesaplanamadı.',
    primaryTitle: 'En kısa rota',
    avoidTitlePrefix: 'Kaçınılan geçiş:',
    distanceLabel: 'Mesafe',
    timeLabel: 'Süre',
    timeUnknown: 'Hız girilmedi',
    extraLabel: 'En kısaya göre fark',
    passagesLabel: 'Geçilen boğaz ve kanallar',
    noPassages: 'Yok',
    speedLabel: 'Hız',
    waveLabel: 'Beklenen en yüksek dalga (m)',
    waveHint: 'Kural kontrolü için dalga yüksekliğini girin.',
    checkHeading: 'Z3 kural kontrolü',
    checkNotRun: 'Kontrol edilmedi',
    checkRunning: 'Kontrol ediliyor…',
    checkSafe: 'Kurallar sağlandı',
    checkViolated: 'Kural ihlali',
    checkUnverified: 'Doğrulanamadı',
    onlyRouteNote: 'Bu rota hiçbir kanal ya da ana boğazdan geçmediği için başka seçenek yok.',
    nm: 'deniz mili',
    hours: 'saat',
    passageNames: {
      suez: 'Süveyş Kanalı',
      panama: 'Panama Kanalı',
      babelmandeb: 'Babülmendep Boğazı',
      gibraltar: 'Cebelitarık Boğazı',
      bosporus: 'Türk Boğazları',
      ormuz: 'Hürmüz Boğazı',
      malacca: 'Malakka Boğazı',
      sunda: 'Sunda Boğazı',
      dover: 'Dover Boğazı',
      kiel: 'Kiel Kanalı',
      corinth: 'Korint Kanalı',
      magellan: 'Macellan Boğazı',
    },
  },
  en: {
    triggerLabel: 'Route options',
    triggerAria: 'Show two or three route options between the chosen ports and their rule check',
    drawerTitle: 'Route options',
    drawerSubtitle: 'Options come from the existing sea router. No route is shown as safe without the Z3 rule check.',
    closeAria: 'Close',
    needPortsHint: 'Choose a departure and an arrival port first.',
    loadingRoutes: 'Working out routes…',
    routesFailed: 'Routes could not be worked out.',
    primaryTitle: 'Shortest route',
    avoidTitlePrefix: 'Avoids:',
    distanceLabel: 'Distance',
    timeLabel: 'Time',
    timeUnknown: 'No speed set',
    extraLabel: 'Difference from shortest',
    passagesLabel: 'Straits and canals passed',
    noPassages: 'None',
    speedLabel: 'Speed',
    waveLabel: 'Highest expected wave (m)',
    waveHint: 'Enter a wave height to run the rule check.',
    checkHeading: 'Z3 rule check',
    checkNotRun: 'Not checked',
    checkRunning: 'Checking…',
    checkSafe: 'Rules met',
    checkViolated: 'Rule broken',
    checkUnverified: 'Could not be verified',
    onlyRouteNote: 'This route passes no canal or main strait, so there is no other option.',
    nm: 'nm',
    hours: 'h',
    passageNames: {
      suez: 'Suez Canal',
      panama: 'Panama Canal',
      babelmandeb: 'Bab el-Mandeb',
      gibraltar: 'Strait of Gibraltar',
      bosporus: 'Turkish Straits',
      ormuz: 'Strait of Hormuz',
      malacca: 'Strait of Malacca',
      sunda: 'Sunda Strait',
      dover: 'Strait of Dover',
      kiel: 'Kiel Canal',
      corinth: 'Corinth Canal',
      magellan: 'Strait of Magellan',
    },
  },
  el: {
    triggerLabel: 'Επιλογές διαδρομής',
    triggerAria: 'Εμφάνιση δύο ή τριών επιλογών διαδρομής μεταξύ των λιμανιών και του ελέγχου κανόνων τους',
    drawerTitle: 'Επιλογές διαδρομής',
    drawerSubtitle: 'Οι επιλογές προέρχονται από τον υπάρχοντα θαλάσσιο δρομολογητή. Καμία διαδρομή δεν εμφανίζεται ασφαλής χωρίς τον έλεγχο κανόνων Z3.',
    closeAria: 'Κλείσιμο',
    needPortsHint: 'Επιλέξτε πρώτα λιμάνι αναχώρησης και άφιξης.',
    loadingRoutes: 'Υπολογισμός διαδρομών…',
    routesFailed: 'Δεν ήταν δυνατός ο υπολογισμός διαδρομών.',
    primaryTitle: 'Συντομότερη διαδρομή',
    avoidTitlePrefix: 'Αποφεύγει:',
    distanceLabel: 'Απόσταση',
    timeLabel: 'Χρόνος',
    timeUnknown: 'Δεν ορίστηκε ταχύτητα',
    extraLabel: 'Διαφορά από τη συντομότερη',
    passagesLabel: 'Στενά και κανάλια',
    noPassages: 'Κανένα',
    speedLabel: 'Ταχύτητα',
    waveLabel: 'Μέγιστο αναμενόμενο κύμα (m)',
    waveHint: 'Εισαγάγετε ύψος κύματος για να γίνει ο έλεγχος κανόνων.',
    checkHeading: 'Έλεγχος κανόνων Z3',
    checkNotRun: 'Δεν ελέγχθηκε',
    checkRunning: 'Έλεγχος…',
    checkSafe: 'Οι κανόνες τηρούνται',
    checkViolated: 'Παραβίαση κανόνα',
    checkUnverified: 'Δεν επαληθεύτηκε',
    onlyRouteNote: 'Η διαδρομή δεν περνά από κανάλι ή κύριο στενό, οπότε δεν υπάρχει άλλη επιλογή.',
    nm: 'ν.μ.',
    hours: 'ώρ.',
    passageNames: {
      suez: 'Διώρυγα του Σουέζ',
      panama: 'Διώρυγα του Παναμά',
      babelmandeb: 'Μπαμπ ελ-Μαντέμπ',
      gibraltar: 'Στενά του Γιβραλτάρ',
      bosporus: 'Τουρκικά Στενά',
      ormuz: 'Στενά του Ορμούζ',
      malacca: 'Στενά της Μάλακα',
      sunda: 'Στενά της Σούντα',
      dover: 'Στενά του Ντόβερ',
      kiel: 'Διώρυγα του Κιέλου',
      corinth: 'Διώρυγα της Κορίνθου',
      magellan: 'Στενά του Μαγγελάνου',
    },
  },
  fr: {
    triggerLabel: "Options d'itinéraire",
    triggerAria: "Afficher deux ou trois itinéraires entre les ports choisis et leur contrôle des règles",
    drawerTitle: "Options d'itinéraire",
    drawerSubtitle: "Les options viennent du routeur maritime existant. Aucun itinéraire n'est montré comme sûr sans le contrôle des règles Z3.",
    closeAria: 'Fermer',
    needPortsHint: "Choisissez d'abord un port de départ et un port d'arrivée.",
    loadingRoutes: 'Calcul des itinéraires…',
    routesFailed: "Les itinéraires n'ont pas pu être calculés.",
    primaryTitle: 'Itinéraire le plus court',
    avoidTitlePrefix: 'Évite :',
    distanceLabel: 'Distance',
    timeLabel: 'Durée',
    timeUnknown: 'Vitesse non saisie',
    extraLabel: 'Écart avec le plus court',
    passagesLabel: 'Détroits et canaux traversés',
    noPassages: 'Aucun',
    speedLabel: 'Vitesse',
    waveLabel: 'Vague maximale attendue (m)',
    waveHint: 'Saisissez une hauteur de vague pour lancer le contrôle des règles.',
    checkHeading: 'Contrôle des règles Z3',
    checkNotRun: 'Non contrôlé',
    checkRunning: 'Contrôle…',
    checkSafe: 'Règles respectées',
    checkViolated: 'Règle non respectée',
    checkUnverified: 'Non vérifiable',
    onlyRouteNote: "Cet itinéraire ne passe par aucun canal ni détroit majeur ; il n'y a pas d'autre option.",
    nm: 'nq',
    hours: 'h',
    passageNames: {
      suez: 'Canal de Suez',
      panama: 'Canal de Panama',
      babelmandeb: 'Bab el-Mandeb',
      gibraltar: 'Détroit de Gibraltar',
      bosporus: 'Détroits turcs',
      ormuz: "Détroit d'Ormuz",
      malacca: 'Détroit de Malacca',
      sunda: 'Détroit de la Sonde',
      dover: 'Pas de Calais',
      kiel: 'Canal de Kiel',
      corinth: 'Canal de Corinthe',
      magellan: 'Détroit de Magellan',
    },
  },
};
