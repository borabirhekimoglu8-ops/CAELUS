/** Words of the Exports & Marketing Studio page (K5.28), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';

export type MarketingToolId =
  | 'poster'
  | 'b2b'
  | 'calendar'
  | 'journey'
  | 'deck'
  | 'persona'
  | 'flash'
  | 'storyboard'
  | 'retention';

export interface ExportsCopy {
  readonly title: string;
  readonly lead: string;
  readonly quickHeading: string;
  readonly quickNote: string;
  readonly printA4: string;
  readonly printAuthority: string;
  readonly copySummary: string;
  readonly copiedNote: string;
  readonly openStudio3d: string;
  readonly downloadSbom: string;
  readonly dataRoomHeading: string;
  readonly dataRoomNote: string;
  readonly marketingHeading: string;
  readonly marketingNote: string;
  readonly tools: Record<MarketingToolId, string>;
}

const tr: ExportsCopy = {
  title: 'Hangi paketi dışa aktaracaksınız?',
  lead: 'Tek sayfalık A4 rapor, otorite sürümü, NATO DIANA veri odası ve pazarlama araçları bir arada.',
  quickHeading: 'Hızlı dışa aktarım',
  quickNote: 'Bulunduğunuz sefer veya filonun çıktısını iki tıklamadan az sürede alın.',
  printA4: 'Beyaz A4 PDF yazdır',
  printAuthority: 'Karartılmış otorite çıktısı',
  copySummary: '5 satırlık özeti kopyala',
  copiedNote: 'Özet panoya kopyalandı.',
  openStudio3d: '3B Gemi Stüdyosunu aç',
  downloadSbom: 'İmzalı SBOM indir (.cdx.json)',
  dataRoomHeading: 'NATO DIANA, Lloyd’s sunumu ve veri odası',
  dataRoomNote: 'Gerçek depo TRL kanıtı ve SBOM metrikleriyle PDF ve ZIP paketi.',
  marketingHeading: 'Ticari ve pazarlama stüdyosu',
  marketingNote: 'Kampanya afişi, B2B teklif, takvim, güverte geliri ve elde tutma araçları.',
  tools: {
    poster: 'Kampanya afişi',
    b2b: 'B2B acente teklifi',
    calendar: 'Promosyon takvimi',
    journey: 'Yolcu deneyimi',
    deck: 'Güverte gelir haritası',
    persona: 'Alıcı profili',
    flash: 'Hızlı doluluk kurtarma',
    storyboard: 'Yönetici hikâyesi',
    retention: 'Elde tutma radarı',
  },
};

const en: ExportsCopy = {
  title: 'Which package do you want to export?',
  lead: 'Single-page A4 report, authority edition, NATO DIANA data room and commercial studio in one place.',
  quickHeading: 'Quick exports',
  quickNote: 'Produce the current voyage or fleet output in one click.',
  printA4: 'Print white A4 PDF',
  printAuthority: 'Redacted authority copy',
  copySummary: 'Copy 5-line summary',
  copiedNote: 'Summary copied to clipboard.',
  openStudio3d: 'Open 3D Ship Studio',
  downloadSbom: 'Download signed SBOM (.cdx.json)',
  dataRoomHeading: 'NATO DIANA, Lloyd’s pitch and data room',
  dataRoomNote: 'PDF and ZIP packages built from real repository TRL evidence and SBOM counts.',
  marketingHeading: 'Commercial and marketing studio',
  marketingNote: 'Campaign poster, B2B proposal, promo calendar, deck yield and retention tools.',
  tools: {
    poster: 'Campaign poster',
    b2b: 'B2B agency proposal',
    calendar: 'Promo calendar',
    journey: 'Passenger journey',
    deck: 'Deck yield heatmap',
    persona: 'Buyer persona',
    flash: 'Flash yield recovery',
    storyboard: 'Executive storyboard',
    retention: 'Retention leak radar',
  },
};

const el: ExportsCopy = {
  title: 'Ποιο πακέτο θέλετε να εξαγάγετε;',
  lead: 'Μονοσέλιδη έκθεση A4, έκδοση αρχών, δωμάτιο δεδομένων NATO DIANA και εμπορικό στούντιο σε ένα σημείο.',
  quickHeading: 'Γρήγορες εξαγωγές',
  quickNote: 'Λάβετε το έγγραφο του τρέχοντος πλου ή στόλου με ένα κλικ.',
  printA4: 'Εκτύπωση λευκού A4 PDF',
  printAuthority: 'Αντίγραφο αρχών με απόκρυψη',
  copySummary: 'Αντιγραφή σύνοψης 5 γραμμών',
  copiedNote: 'Η σύνοψη αντιγράφηκε.',
  openStudio3d: 'Άνοιγμα Στούντιο Πλοίου 3D',
  downloadSbom: 'Λήψη υπογεγραμμένου SBOM (.cdx.json)',
  dataRoomHeading: 'NATO DIANA, παρουσίαση Lloyd’s και αίθουσα δεδομένων',
  dataRoomNote: 'Πακέτα PDF και ZIP με πραγματικά τεκμήρια TRL και στοιχεία SBOM.',
  marketingHeading: 'Εμπορικό και στούντιο μάρκετινγκ',
  marketingNote: 'Αφίσα καμπάνιας, πρόταση B2B, ημερολόγιο προσφορών, απόδοση καταστρώματος και διατήρηση.',
  tools: {
    poster: 'Αφίσα καμπάνιας',
    b2b: 'Πρόταση B2B',
    calendar: 'Ημερολόγιο προσφορών',
    journey: 'Διαδρομή επιβάτη',
    deck: 'Απόδοση καταστρώματος',
    persona: 'Προφίλ αγοραστή',
    flash: 'Άμεση ανάκτηση πληρότητας',
    storyboard: 'Σενάριο διοίκησης',
    retention: 'Ραντάρ διαρροής',
  },
};

const fr: ExportsCopy = {
  title: 'Quel dossier voulez-vous exporter ?',
  lead: 'Rapport A4, version autorités, salle de données NATO DIANA et studio commercial réunis.',
  quickHeading: 'Exports rapides',
  quickNote: 'Produisez le document du voyage ou de la flotte en un clic.',
  printA4: 'Imprimer le PDF A4 blanc',
  printAuthority: 'Copie masquée autorités',
  copySummary: 'Copier le résumé en 5 lignes',
  copiedNote: 'Résumé copié dans le presse-papiers.',
  openStudio3d: 'Ouvrir le studio navire 3D',
  downloadSbom: 'Télécharger le SBOM signé (.cdx.json)',
  dataRoomHeading: 'NATO DIANA, pitch Lloyd’s et salle de données',
  dataRoomNote: 'Dossiers PDF et ZIP fondés sur les preuves TRL et les données SBOM réelles.',
  marketingHeading: 'Studio commercial et marketing',
  marketingNote: 'Affiche de campagne, offre B2B, calendrier promo, rendement pont et fidélisation.',
  tools: {
    poster: 'Affiche de campagne',
    b2b: 'Offre agence B2B',
    calendar: 'Calendrier promo',
    journey: 'Parcours passager',
    deck: 'Rendement pont',
    persona: 'Profil acheteur',
    flash: 'Récupération rapide',
    storyboard: 'Récit direction',
    retention: 'Radar de rétention',
  },
};

export const EXPORTS_COPY: Record<CaelusLocale, ExportsCopy> = { tr, en, el, fr };
