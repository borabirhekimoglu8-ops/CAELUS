/** Words of the 3-Minute Guided Demo page (K5.30), in the app's first four languages. */
import type { CaelusLocale } from '../../i18n';

export interface DemoCopy {
  readonly titleIdle: string;
  readonly titleRunning: (step: number, total: number) => string;
  readonly lead: string;
  readonly start: string;
  readonly pause: string;
  readonly resume: string;
  readonly stop: string;
  readonly chaptersHeading: string;
  readonly chaptersNote: string;
  readonly jumpTo: string;
  readonly durationLabel: (sec: number) => string;
  readonly honestyHeading: string;
  readonly honestyBody: string;
}

const tr: DemoCopy = {
  titleIdle: 'Üç dakikalık canlı sunum',
  titleRunning: (step, total) => `Sunum çalışıyor · Bölüm ${step} / ${total}`,
  lead: 'Uygulamayı dokuz bölümde, gerçek ekranlar ve formüller üzerinden baştan sona izleyin.',
  start: 'Üç dakikalık sunumu başlat',
  pause: 'Duraklat',
  resume: 'Devam et',
  stop: 'Sunumu durdur',
  chaptersHeading: 'Dokuz bölüm (180 saniye)',
  chaptersNote: 'İstediğiniz bölümden doğrudan başlatabilirsiniz.',
  jumpTo: 'Bu bölümden başlat',
  durationLabel: (sec) => `${sec} sn`,
  honestyHeading: 'Sunumda ne gösterilir',
  honestyBody: 'Anlatılan her adım uygulamadaki gerçek ekranı açar. Bağlı olmayan canlı kaynaklar boş gösterilir; doğrulanmamış sayı veya garanti verilmez.',
};

const en: DemoCopy = {
  titleIdle: 'Three-minute live tour',
  titleRunning: (step, total) => `Tour running · Chapter ${step} of ${total}`,
  lead: 'Follow the application end to end across nine chapters using real screens and formulas.',
  start: 'Start three-minute tour',
  pause: 'Pause',
  resume: 'Resume',
  stop: 'Stop tour',
  chaptersHeading: 'Nine chapters (180 seconds)',
  chaptersNote: 'Start from the beginning or jump directly to any chapter.',
  jumpTo: 'Start from this chapter',
  durationLabel: (sec) => `${sec} s`,
  honestyHeading: 'What the tour shows',
  honestyBody: 'Every step opens the real screen in the application. Disconnected live sources remain empty and no unverified figure or guarantee is claimed.',
};

const el: DemoCopy = {
  titleIdle: 'Ζωντανή παρουσίαση τριών λεπτών',
  titleRunning: (step, total) => `Παρουσίαση σε εξέλιξη · Κεφάλαιο ${step} / ${total}`,
  lead: 'Παρακολουθήστε την εφαρμογή από την αρχή ως το τέλος σε εννέα κεφάλαια με πραγματικές οθόνες και τύπους.',
  start: 'Έναρξη παρουσίασης τριών λεπτών',
  pause: 'Παύση',
  resume: 'Συνέχεια',
  stop: 'Διακοπή',
  chaptersHeading: 'Εννέα κεφάλαια (180 δευτερόλεπτα)',
  chaptersNote: 'Ξεκινήστε από την αρχή ή μεταβείτε απευθείας σε οποιοδήποτε κεφάλαιο.',
  jumpTo: 'Έναρξη από εδώ',
  durationLabel: (sec) => `${sec} δ.`,
  honestyHeading: 'Τι δείχνει η παρουσίαση',
  honestyBody: 'Κάθε βήμα ανοίγει την πραγματική οθόνη της εφαρμογής. Οι αποσυνδεδεμένες πηγές μένουν κενές χωρίς ανεπιβεβαίωτους αριθμούς.',
};

const fr: DemoCopy = {
  titleIdle: 'Visite guidée en trois minutes',
  titleRunning: (step, total) => `Visite en cours · Chapitre ${step} / ${total}`,
  lead: 'Parcourez l’application de bout en bout en neuf chapitres sur les écrans et calculs réels.',
  start: 'Lancer la visite de trois minutes',
  pause: 'Pause',
  resume: 'Reprendre',
  stop: 'Arrêter la visite',
  chaptersHeading: 'Neuf chapitres (180 secondes)',
  chaptersNote: 'Lancez depuis le début ou démarrez directement sur le chapitre de votre choix.',
  jumpTo: 'Démarrer à ce chapitre',
  durationLabel: (sec) => `${sec} s`,
  honestyHeading: 'Ce que montre la visite',
  honestyBody: 'Chaque étape ouvre l’écran réel de l’application. Les sources non connectées restent vides ; aucun chiffre ni garantie non vérifié n’est avancé.',
};

export const DEMO_COPY: Record<CaelusLocale, DemoCopy> = { tr, en, el, fr };
