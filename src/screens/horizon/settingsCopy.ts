/** Words of the settings page, in the app's first four languages; the choices themselves come from the old settings strip. */
import type { CaelusLocale } from '../../i18n';
import type { AppThemeMode } from '../../styles/themeMode';
import type { ResolvedLightingTheme } from '../../theme/caelusPalette';

type Named = readonly [name: string, what: string];

export interface SettingsCopy {
  /** The light that is on now. */
  readonly titles: Record<ResolvedLightingTheme | 'auto' | 'red', string>;
  readonly lead: string;
  readonly look: string;
  readonly light: string;
  readonly withSun: string;
  readonly colours: string;
  readonly themes: Record<AppThemeMode, string>;
  readonly largeText: Named;
  readonly colourBlind: Named;
  readonly bell: Named;
  readonly field: string;
  readonly language: string;
  readonly role: Named;
  readonly roleGauges: string;
  readonly sharing: string;
  readonly offline: Named;
  readonly technical: Named;
  readonly station: Named;
  readonly answers: string;
  readonly silent: string;
  readonly age: string;
  readonly network: string;
  readonly closed: string;
  readonly open: string;
  readonly unknown: string;
  readonly memory: Named;
  readonly frames: string;
  readonly meter: Named;
  readonly evidence: string;
  readonly checks: string;
  readonly features: string;
}

const tr: SettingsCopy = {
  titles: { auto: 'Işık güneşi izler', day: 'Gündüz ışığı', dusk: 'Alacakaranlık', night: 'Gece ışığı', red: 'Köprüüstü gecesi' },
  lead: 'Buradaki her değişiklik hemen uygulanır.',
  look: 'Görünüm',
  light: 'Işık',
  withSun: 'Güneşle',
  colours: 'Renkler',
  themes: { color: 'Renkli', 'mono-light': 'Siyah beyaz, açık', 'mono-dark': 'Siyah beyaz, koyu' },
  largeText: ['Büyük yazı', 'Her sayfada'],
  colourBlind: ['Renk körlüğüne uygun', 'Durumlar yalnız renkle ayrılmaz'],
  bell: ['Gemi çanı', 'Yalnız kritik uyarılarda, kısa bir çan'],
  field: 'Saha modu, eldivenle kullanım',
  language: 'Dil ve birim',
  role: ['Rolünüz', 'Hiçbir ekran kaybolmaz, yalnız size en çok gerekenler öne gelir.'],
  roleGauges: 'Göstergeleri aç',
  sharing: 'Bağlantı ve gizlilik',
  offline: ['Çevrimdışı çalış', 'Dışarıya istek gitmez, son gerçek veri saatiyle görünür'],
  technical: ['Teknik bilgi', 'Destek isterken bu bölüm işe yarar.'],
  station: ['Gemi istasyonu', 'Gemideki bilgisayarda çalışan CAELUS'],
  answers: 'bağlı',
  silent: 'bağlı değil',
  age: 'Verisinin yaşı',
  network: 'İstasyonun dış ağı',
  closed: 'kapalı',
  open: 'açık',
  unknown: 'bilinmiyor',
  memory: ['Ekran belleği', 'Çizilen sahneden tahmin edilir'],
  frames: 'Saniyedeki kare',
  meter: ['Ölçüm penceresi', 'Bellek ve kare sayısı ekranın üstünde kalır'],
  evidence: 'İstasyon verisinin kanıtı',
  checks: 'Doğrulama ve yazılım envanteri',
  features: 'Açık özellikler',
};

const en: SettingsCopy = {
  titles: { auto: 'The light follows the sun', day: 'Daylight', dusk: 'Dusk', night: 'Night light', red: 'Bridge at night' },
  lead: 'Every change here takes effect at once.',
  look: 'Appearance',
  light: 'Light',
  withSun: 'With the sun',
  colours: 'Colours',
  themes: { color: 'In colour', 'mono-light': 'Black and white, light', 'mono-dark': 'Black and white, dark' },
  largeText: ['Large text', 'On every page'],
  colourBlind: ['Safe for colour blindness', 'States are never told apart by colour alone'],
  bell: ['Ship’s bell', 'A short bell, only for critical alerts'],
  field: 'Field mode, for gloves',
  language: 'Language and units',
  role: ['Your role', 'No screen goes away; the ones you need most come first.'],
  roleGauges: 'Open the gauges',
  sharing: 'Connection and privacy',
  offline: ['Work offline', 'Nothing is asked from outside; the last real data shows with its time'],
  technical: ['Technical details', 'Useful when you ask for support.'],
  station: ['Ship’s station', 'CAELUS running on a computer on board'],
  answers: 'connected',
  silent: 'not connected',
  age: 'Age of its data',
  network: 'The station’s outside network',
  closed: 'closed',
  open: 'open',
  unknown: 'unknown',
  memory: ['Graphics memory', 'Estimated from the scene being drawn'],
  frames: 'Frames a second',
  meter: ['Measuring window', 'Keeps memory and frames on top of the screen'],
  evidence: 'Evidence for the station’s data',
  checks: 'Verification and software inventory',
  features: 'Features switched on',
};

const el: SettingsCopy = {
  titles: { auto: 'Το φως ακολουθεί τον ήλιο', day: 'Φως ημέρας', dusk: 'Λυκόφως', night: 'Φως νύχτας', red: 'Γέφυρα τη νύχτα' },
  lead: 'Κάθε αλλαγή εδώ ισχύει αμέσως.',
  look: 'Εμφάνιση',
  light: 'Φως',
  withSun: 'Με τον ήλιο',
  colours: 'Χρώματα',
  themes: { color: 'Έγχρωμο', 'mono-light': 'Ασπρόμαυρο, ανοιχτό', 'mono-dark': 'Ασπρόμαυρο, σκούρο' },
  largeText: ['Μεγάλα γράμματα', 'Σε κάθε σελίδα'],
  colourBlind: ['Κατάλληλο για αχρωματοψία', 'Οι καταστάσεις δεν ξεχωρίζουν μόνο με χρώμα'],
  bell: ['Καμπάνα πλοίου', 'Σύντομος ήχος, μόνο για κρίσιμες ειδοποιήσεις'],
  field: 'Λειτουργία πεδίου, για γάντια',
  language: 'Γλώσσα και μονάδες',
  role: ['Ο ρόλος σας', 'Καμία οθόνη δεν χάνεται· προηγούνται όσες χρειάζεστε περισσότερο.'],
  roleGauges: 'Άνοιγμα δεικτών',
  sharing: 'Σύνδεση και απόρρητο',
  offline: ['Εργασία εκτός σύνδεσης', 'Δεν ζητείται τίποτα από έξω· τα τελευταία πραγματικά δεδομένα φαίνονται με την ώρα τους'],
  technical: ['Τεχνικά στοιχεία', 'Χρήσιμα όταν ζητάτε υποστήριξη.'],
  station: ['Σταθμός πλοίου', 'Το CAELUS σε υπολογιστή του πλοίου'],
  answers: 'συνδεδεμένος',
  silent: 'μη συνδεδεμένος',
  age: 'Ηλικία των δεδομένων του',
  network: 'Εξωτερικό δίκτυο του σταθμού',
  closed: 'κλειστό',
  open: 'ανοιχτό',
  unknown: 'άγνωστο',
  memory: ['Μνήμη γραφικών', 'Εκτίμηση από τη σκηνή που σχεδιάζεται'],
  frames: 'Καρέ ανά δευτερόλεπτο',
  meter: ['Παράθυρο μετρήσεων', 'Κρατά μνήμη και καρέ πάνω στην οθόνη'],
  evidence: 'Τεκμήρια των δεδομένων του σταθμού',
  checks: 'Επαλήθευση και κατάλογος λογισμικού',
  features: 'Ενεργές λειτουργίες',
};

const fr: SettingsCopy = {
  titles: { auto: 'La lumière suit le soleil', day: 'Lumière du jour', dusk: 'Crépuscule', night: 'Lumière de nuit', red: 'Passerelle de nuit' },
  lead: 'Chaque changement prend effet tout de suite.',
  look: 'Apparence',
  light: 'Lumière',
  withSun: 'Avec le soleil',
  colours: 'Couleurs',
  themes: { color: 'En couleur', 'mono-light': 'Noir et blanc, clair', 'mono-dark': 'Noir et blanc, sombre' },
  largeText: ['Grands caractères', 'Sur chaque page'],
  colourBlind: ['Adapté au daltonisme', 'Les états ne se distinguent jamais par la seule couleur'],
  bell: ['Cloche de bord', 'Un son bref, pour les alertes critiques seulement'],
  field: 'Mode terrain, avec des gants',
  language: 'Langue et unités',
  role: ['Votre rôle', 'Aucun écran ne disparaît ; les plus utiles pour vous passent devant.'],
  roleGauges: 'Ouvrir les indicateurs',
  sharing: 'Connexion et confidentialité',
  offline: ['Travailler hors ligne', 'Rien n’est demandé à l’extérieur ; les dernières données réelles s’affichent avec leur heure'],
  technical: ['Détails techniques', 'Utiles quand vous demandez de l’aide.'],
  station: ['Station du navire', 'CAELUS sur un ordinateur du bord'],
  answers: 'connectée',
  silent: 'non connectée',
  age: 'Âge de ses données',
  network: 'Réseau extérieur de la station',
  closed: 'fermé',
  open: 'ouvert',
  unknown: 'inconnu',
  memory: ['Mémoire graphique', 'Estimée d’après la scène dessinée'],
  frames: 'Images par seconde',
  meter: ['Fenêtre de mesure', 'Garde la mémoire et les images au-dessus de l’écran'],
  evidence: 'Preuves des données de la station',
  checks: 'Vérification et inventaire logiciel',
  features: 'Fonctions activées',
};

export const SETTINGS_COPY: Record<CaelusLocale, SettingsCopy> = { tr, en, el, fr };
