/** Words of the Design System page (K5.32), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';

export interface DesignSystemCopy {
  readonly title: string;
  readonly lead: string;
  readonly openSettings: string;
  readonly colorsHeading: string;
  readonly colorsNote: string;
  readonly typeHeading: string;
  readonly typeNote: string;
  readonly fontFamilyLabel: string;
  readonly fontWeightLight: string;
  readonly fontWeightRegular: string;
  readonly fontWeightMedium: string;
  readonly fontCondensed: string;
  readonly fontMono: string;
  readonly sample: string;
  readonly controlsHeading: string;
  readonly controlsNote: string;
  readonly primaryBtn: string;
  readonly secondaryBtn: string;
  readonly switchLabel: string;
  readonly switchNote: string;
  readonly geometryHeading: string;
  readonly geometryRows: ReadonlyArray<readonly [string, string]>;
  readonly statusHeading: string;
  readonly statusNote: string;
  readonly cleared: string;
  readonly advisory: string;
  readonly halt: string;
}

const tr: DesignSystemCopy = {
  title: 'Tasarım sistemi',
  lead: 'Renkler, yazı tipi, keskin 0 px geometri ve dokunma ölçüleri. Değerler o anki temadan canlı okunur.',
  openSettings: 'Görünüm ayarlarını aç',
  colorsHeading: 'Renk değişkenleri',
  colorsNote: 'Çalışma anında etkin CSS değişkenlerinden okunur.',
  typeHeading: 'Yazı tipi · IBM Plex Sans',
  typeNote: 'Yerel barındırılan (OFL-1.1, sıfır CDN) IBM Plex Sans, tablo rakamları ve >= 14 px tabanı.',
  fontFamilyLabel: 'Etkin yazı ailesi',
  fontWeightLight: '300 · Başlık',
  fontWeightRegular: '400 · Gövde (17 px)',
  fontWeightMedium: '500 · Eylem ve vurgu',
  fontCondensed: 'IBM Plex Sans Condensed · Sayılar',
  fontMono: 'Eşit genişlik · Teknik kod',
  sample: 'Çeşme → Sakız · 9 NM · 14 kn · 00:39',
  controlsHeading: 'Düğmeler ve denetimler',
  controlsNote: 'Altın renk her ekranda yalnızca tek bir kararda kullanılır; tüm hedefler >= 44 px.',
  primaryBtn: 'Tek karar düğmesi',
  secondaryBtn: 'İkincil bağlantı düğmesi',
  switchLabel: 'Anahtar örneği',
  switchNote: 'Etkinleştirme / kapatma denetimi',
  geometryHeading: 'Geometri ve erişilebilirlik',
  geometryRows: [
    ['Köşe yarıçapı', '0 px (keskin)'],
    ['En küçük yazı boyutu', '>= 14 px'],
    ['Kontrast oranı', '>= 4,5 : 1 (WCAG AA)'],
    ['Standart dokunma hedefi', '>= 44 px'],
    ['Saha modu hedefi', '>= 48 px'],
    ['Dış yazı tipi CDN', 'Yok (public/fonts/)'],
  ],
  statusHeading: 'Durum rozetleri',
  statusNote: 'Renk körlüğüne uygun kipte renkler otomatik uyarlanır.',
  cleared: 'Uygun',
  advisory: 'Dikkat',
  halt: 'Dur',
};

const en: DesignSystemCopy = {
  title: 'Design system',
  lead: 'Colours, typeface, sharp 0 px geometry and touch dimensions. Every token is read live from the active theme.',
  openSettings: 'Open appearance settings',
  colorsHeading: 'Colour tokens',
  colorsNote: 'Read live from the active document CSS custom properties.',
  typeHeading: 'Typography · IBM Plex Sans',
  typeNote: 'Self-hosted OFL-1.1 IBM Plex Sans (zero CDN), tabular numerals and a >= 14 px floor.',
  fontFamilyLabel: 'Active font stack',
  fontWeightLight: '300 · Display heading',
  fontWeightRegular: '400 · Body copy (17 px)',
  fontWeightMedium: '500 · Action and emphasis',
  fontCondensed: 'IBM Plex Sans Condensed · Figures',
  fontMono: 'Monospace · Technical identifiers',
  sample: 'Cesme → Chios · 9 NM · 14 kn · 00:39',
  controlsHeading: 'Buttons and controls',
  controlsNote: 'Gold is reserved for the single decision on a screen; every target is >= 44 px.',
  primaryBtn: 'Single decision button',
  secondaryBtn: 'Secondary word button',
  switchLabel: 'Switch example',
  switchNote: 'Binary on/off control',
  geometryHeading: 'Geometry and accessibility',
  geometryRows: [
    ['Corner radius', '0 px (sharp)'],
    ['Minimum font size', '>= 14 px'],
    ['Contrast ratio', '>= 4.5 : 1 (WCAG AA)'],
    ['Standard touch target', '>= 44 px'],
    ['Field mode target', '>= 48 px'],
    ['External font CDN', 'None (public/fonts/)'],
  ],
  statusHeading: 'Status indicators',
  statusNote: 'Automatically adapts in colour-blind-safe mode.',
  cleared: 'Cleared',
  advisory: 'Advisory',
  halt: 'Halt',
};

const el: DesignSystemCopy = {
  title: 'Σύστημα σχεδίασης',
  lead: 'Χρώματα, γραμματοσειρά, αυστηρή γεωμετρία 0 px και στόχοι αφής. Οι τιμές διαβάζονται ζωντανά από το ενεργό θέμα.',
  openSettings: 'Άνοιγμα ρυθμίσεων εμφάνισης',
  colorsHeading: 'Μεταβλητές χρωμάτων',
  colorsNote: 'Ζωντανή ανάγνωση από τις ιδιότητες CSS του εγγράφου.',
  typeHeading: 'Τυπογραφία · IBM Plex Sans',
  typeNote: 'Τοπικά φιλοξενούμενη IBM Plex Sans (OFL-1.1, μηδέν CDN) και ελάχιστο μέγεθος >= 14 px.',
  fontFamilyLabel: 'Ενεργή οικογένεια γραμματοσειρών',
  fontWeightLight: '300 · Τίτλος',
  fontWeightRegular: '400 · Κύριο κείμενο (17 px)',
  fontWeightMedium: '500 · Ενέργεια και έμφαση',
  fontCondensed: 'IBM Plex Sans Condensed · Αριθμοί',
  fontMono: 'Σταθερού πλάτους · Κωδικοί',
  sample: 'Τσεσμέ → Χίος · 9 NM · 14 kn · 00:39',
  controlsHeading: 'Κουμπιά και χειριστήρια',
  controlsNote: 'Το χρυσό χρησιμοποιείται μόνο στη μοναδική απόφαση της οθόνης· κάθε στόχος >= 44 px.',
  primaryBtn: 'Κουμπί μοναδικής απόφασης',
  secondaryBtn: 'Δευτερεύον κουμπί',
  switchLabel: 'Παράδειγμα διακόπτη',
  switchNote: 'Έλεγχος ενεργοποίησης / απενεργοποίησης',
  geometryHeading: 'Γεωμετρία και προσβασιμότητα',
  geometryRows: [
    ['Ακτίνα γωνίας', '0 px (αιχμηρή)'],
    ['Ελάχιστο μέγεθος κειμένου', '>= 14 px'],
    ['Λόγος αντίθεσης', '>= 4,5 : 1 (WCAG AA)'],
    ['Τυπικός στόχος αφής', '>= 44 px'],
    ['Στόχος λειτουργίας πεδίου', '>= 48 px'],
    ['Εξωτερικό CDN γραμματοσειρών', 'Κανένα (public/fonts/)'],
  ],
  statusHeading: 'Ενδείξεις κατάστασης',
  statusNote: 'Προσαρμόζονται αυτόματα στη λειτουργία αχρωματοψίας.',
  cleared: 'Κατάλληλο',
  advisory: 'Προσοχή',
  halt: 'Διακοπή',
};

const fr: DesignSystemCopy = {
  title: 'Système de design',
  lead: 'Couleurs, typographie, géométrie 0 px et zones tactiles. Chaque valeur est lue en direct depuis le thème actif.',
  openSettings: 'Ouvrir les paramètres d’apparence',
  colorsHeading: 'Variables de couleur',
  colorsNote: 'Lues en direct depuis les propriétés CSS actives du document.',
  typeHeading: 'Typographie · IBM Plex Sans',
  typeNote: 'IBM Plex Sans auto-hébergée (OFL-1.1, zéro CDN), chiffres tabulaires et plancher >= 14 px.',
  fontFamilyLabel: 'Pile typographique active',
  fontWeightLight: '300 · Titre',
  fontWeightRegular: '400 · Corps (17 px)',
  fontWeightMedium: '500 · Action et accent',
  fontCondensed: 'IBM Plex Sans Condensed · Chiffres',
  fontMono: 'Chasse fixe · Identifiants techniques',
  sample: 'Cesme → Chios · 9 NM · 14 kn · 00:39',
  controlsHeading: 'Boutons et contrôles',
  controlsNote: 'L’or est réservé à l’unique décision d’un écran ; chaque cible fait >= 44 px.',
  primaryBtn: 'Bouton de décision unique',
  secondaryBtn: 'Bouton secondaire',
  switchLabel: 'Exemple d’interrupteur',
  switchNote: 'Contrôle marche / arrêt',
  geometryHeading: 'Géométrie et accessibilité',
  geometryRows: [
    ['Rayon d’angle', '0 px (net)'],
    ['Taille minimale de texte', '>= 14 px'],
    ['Contraste', '>= 4,5 : 1 (WCAG AA)'],
    ['Cible tactile standard', '>= 44 px'],
    ['Cible mode terrain', '>= 48 px'],
    ['CDN externe de police', 'Aucun (public/fonts/)'],
  ],
  statusHeading: 'Indicateurs d’état',
  statusNote: 'S’adaptent automatiquement en mode daltonisme.',
  cleared: 'Autorisé',
  advisory: 'Vigilance',
  halt: 'Arrêt',
};

export const DESIGN_SYSTEM_COPY: Record<CaelusLocale, DesignSystemCopy> = { tr, en, el, fr };
