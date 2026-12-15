/**
 * CAELUS Task 11 PR 1 — Global World Port Photography Gallery & MapLibre Globe Pins
 *
 * Replaces any single-region hero with verified multi-continent world port photography
 * served strictly from local `public/assets/` (zero external browser requests) with explicit
 * author & open licence attribution on every card.
 */
import type { CaelusLocale } from '../i18n';

export interface WorldPortPhotoEntry {
  readonly unlocode: string;
  readonly portName: string;
  readonly continent: Record<CaelusLocale, string>;
  readonly roleSummary: Record<CaelusLocale, string>;
  readonly lat: number;
  readonly lon: number;
  readonly imageSrc: string;
  readonly author: string;
  readonly license: string;
  readonly sourceUrl: string;
}

export const WORLD_PORT_GALLERY: readonly WorldPortPhotoEntry[] = [
  {
    unlocode: 'NLRTM',
    portName: 'Rotterdam',
    continent: { tr: 'Avrupa · Kuzey Denizi', en: 'Europe · North Sea', el: 'Ευρώπη · Βόρεια Θάλασσα', fr: 'Europe · Mer du Nord' },
    roleSummary: {
      tr: 'Derin su konteyner ve enerji kapısı',
      en: 'Deep-water container and energy gateway',
      el: 'Πύλη εμπορευματοκιβωτίων και ενέργειας βαθέων υδάτων',
      fr: 'Porte conteneurs et énergie en eau profonde',
    },
    lat: 51.9225,
    lon: 4.4792,
    imageSrc: '/assets/ports/rotterdam-nlrtm.jpg',
    author: 'VileGecko',
    license: 'CC BY-SA 3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:RCT_Sunset.jpg',
  },
  {
    unlocode: 'SGSIN',
    portName: 'Singapore',
    continent: { tr: 'Asya · Singapur Boğazı', en: 'Asia · Singapore Strait', el: 'Ασία · Στενό Σιγκαπούρης', fr: 'Asie · Détroit de Singapour' },
    roleSummary: {
      tr: 'Küresel aktarma ve yakıt ikmal merkezi',
      en: 'Global transshipment and bunkering hub',
      el: 'Παγκόσμιος κόμβος μεταφόρτωσης και ανεφοδιασμού',
      fr: 'Hub mondial de transbordement et soutage',
    },
    lat: 1.2644,
    lon: 103.822,
    imageSrc: '/assets/ports/singapore-sgsin.jpg',
    author: 'Aaaatu',
    license: 'CC BY-SA 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Port_of_Singapore.jpg',
  },
  {
    unlocode: 'USHOU',
    portName: 'Houston',
    continent: { tr: 'Amerika · Meksika Körfezi', en: 'Americas · Gulf Coast', el: 'Αμερική · Κόλπος του Μεξικού', fr: 'Amériques · Golfe du Mexique' },
    roleSummary: {
      tr: 'Enerji, kimyasal ve dökme yük kanalı',
      en: 'Energy, chemical and bulk ship channel',
      el: 'Δίαυλος ενέργειας, χημικών και χύδην φορτίου',
      fr: 'Chenal énergie, chimie et vrac',
    },
    lat: 29.7265,
    lon: -95.2669,
    imageSrc: '/assets/ports/houston-ushou.jpg',
    author: 'formulanone',
    license: 'CC BY-SA 2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:GreensPortIndustrialPakr-BuffaloBayou_(34933182210).jpg',
  },
  {
    unlocode: 'EGPSD',
    portName: 'Port Said · Suez',
    continent: { tr: 'Afrika · Süveyş Kanalı', en: 'Africa · Suez Canal', el: 'Αφρική · Διώρυγα του Σουέζ', fr: 'Afrique · Canal de Suez' },
    roleSummary: {
      tr: 'Akdeniz – Kızıldeniz transit konvoy koridoru',
      en: 'Mediterranean to Red Sea transit convoy corridor',
      el: 'Διάδρομος διέλευσης Μεσογείου – Ερυθράς Θάλασσας',
      fr: 'Corridor de transit Méditerranée – Mer Rouge',
    },
    lat: 31.2653,
    lon: 32.3019,
    imageSrc: '/assets/v6/suez-iss.jpg',
    author: 'NASA Johnson Space Center',
    license: 'Public Domain',
    sourceUrl: 'https://eol.jsc.nasa.gov/',
  },
];

export interface GlobalGlobePin {
  readonly code: string;
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
}

export const GLOBAL_HERO_GLOBE_PINS: readonly GlobalGlobePin[] = [
  { code: 'NLRTM', name: 'Rotterdam', lon: 4.4792, lat: 51.9225 },
  { code: 'SGSIN', name: 'Singapore', lon: 103.822, lat: 1.2644 },
  { code: 'USHOU', name: 'Houston', lon: -95.2669, lat: 29.7265 },
  { code: 'EGPSD', name: 'Port Said', lon: 32.3019, lat: 31.2653 },
  { code: 'GRPIR', name: 'Piraeus', lon: 23.646, lat: 37.942 },
  { code: 'BRSSZ', name: 'Santos', lon: -46.31, lat: -23.96 },
  { code: 'JPTOK', name: 'Tokyo', lon: 139.77, lat: 35.61 },
  { code: 'TRIST', name: 'Istanbul', lon: 28.98, lat: 41.01 },
];

export interface WorldHeroCopy {
  readonly stageEyebrow: string;
  readonly galleryHeading: string;
  readonly factPortsLabel: string;
  readonly factFleetLabel: string;
  readonly factWatchLabel: string;
  readonly focusPortAriaPrefix: string;
  readonly globeAria: string;
}

export const WORLD_HERO_COPY: Record<CaelusLocale, WorldHeroCopy> = {
  tr: {
    stageEyebrow: 'KÜRESEL DENİZ SAHNESİ · 5 KITA',
    galleryHeading: 'Dünya Limanları',
    factPortsLabel: 'Doğrulanmış liman',
    factFleetLabel: 'Kayıtlı gemi',
    factWatchLabel: 'Küresel kaynak',
    focusPortAriaPrefix: 'Küre ve sefer formunda limanı seç',
    globeAria: 'Canlı küresel MapLibre v5 denizcilik küresi',
  },
  en: {
    stageEyebrow: 'GLOBAL MARITIME STAGE · 5 CONTINENTS',
    galleryHeading: 'World Ports',
    factPortsLabel: 'Verified ports',
    factFleetLabel: 'Fleet ships',
    factWatchLabel: 'Live feeds',
    focusPortAriaPrefix: 'Focus port on globe and route launcher',
    globeAria: 'Live global MapLibre v5 maritime globe',
  },
  el: {
    stageEyebrow: 'ΠΑΓΚΟΣΜΙΑ ΝΑΥΤΙΛΙΑΚΗ ΣΚΗΝΗ · 5 ΗΠΕΙΡΟΙ',
    galleryHeading: 'Παγκόσμιοι Λιμένες',
    factPortsLabel: 'Επαληθευμένοι λιμένες',
    factFleetLabel: 'Πλοία στόλου',
    factWatchLabel: 'Ζωντανές ροές',
    focusPortAriaPrefix: 'Εστίαση λιμένα στην υδρόγειο και στον σχεδιασμό',
    globeAria: 'Ζωντανή παγκόσμια υδρόγειος MapLibre v5',
  },
  fr: {
    stageEyebrow: 'SCÈNE MARITIME MONDIALE · 5 CONTINENTS',
    galleryHeading: 'Ports du Monde',
    factPortsLabel: 'Ports vérifiés',
    factFleetLabel: 'Navires en flotte',
    factWatchLabel: 'Flux en direct',
    focusPortAriaPrefix: 'Centrer le port sur le globe et le planificateur',
    globeAria: 'Globe maritime mondial MapLibre v5 en direct',
  },
};
