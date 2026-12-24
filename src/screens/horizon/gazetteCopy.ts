/** Words only the gazette page of the horizon design has; the rest it shares with the old market screen. */
import type { CaelusLocale } from '../../i18n';

export interface GazetteCopy {
  readonly loading: string;
  readonly failed: string;
  readonly failedNote: string;
  /** The lead story's source and time, and how many stories came with it. */
  readonly lead: (source: string, when: string, stories: string) => string;
  readonly fresh: (at: string, date: string, issue: string) => string;
  readonly kept: (at: string) => string;
  readonly listen: string;
  readonly read: string;
  readonly straits: string;
  readonly straitsNote: string;
  readonly strait: (waiting: string, passing: string) => string;
  readonly news: string;
  readonly newsNote: string;
  readonly rest: (stories: string) => string;
  readonly queue: string;
  readonly change: (percent: string) => string;
  readonly stories: (count: string) => string;
}

const tr: GazetteCopy = {
  loading: 'Haberler geliyor',
  failed: 'Haber kaynaklarına ulaşılamadı',
  failedNote: 'Bağlantınızı kontrol edip yeniden deneyin.',
  lead: (source, when, n) => `Günün haberi, ${source}, ${when}. Bu baskıda ${n} haber var.`,
  fresh: (at, date, issue) => `${date}, sayı ${issue}. Saat ${at} itibarıyla.`,
  kept: (at) => `Kaynaklara şu an ulaşılamıyor. Gördüğünüz, ${at} tarihli son kayıt.`,
  listen: 'Bülteni dinle',
  read: 'Haberi oku',
  straits: 'Boğazlarda şu an',
  straitsNote: 'Boğaz haberini okurken trafiği de görün.',
  strait: (waiting, passing) => `${waiting} gemi demirde, ${passing} gemi geçişte`,
  news: 'Haberler',
  newsNote: 'Başlıklar kaynağın kendi dilinde. Uygulama açıkken yenilenir.',
  rest: (n) => `Kalan ${n} haber`,
  queue: 'Bültende sıradakiler',
  change: (p) => `Önceki güne göre ${p}`,
  stories: (n) => `${n} haber`,
};

const en: GazetteCopy = {
  loading: 'The news is on its way',
  failed: 'The news sources could not be reached',
  failedNote: 'Check your connection and try again.',
  lead: (source, when, n) => `Story of the day, ${source}, ${when}. This edition has ${n} stories.`,
  fresh: (at, date, issue) => `${date}, issue ${issue}. As of ${at}.`,
  kept: (at) => `The sources cannot be reached now. This is the last record, from ${at}.`,
  listen: 'Listen to the bulletin',
  read: 'Read the story',
  straits: 'In the straits now',
  straitsNote: 'See the traffic while you read about it.',
  strait: (waiting, passing) => `${waiting} at anchor, ${passing} in transit`,
  news: 'News',
  newsNote: 'Headlines are in the language of their source. They refresh while the app is open.',
  rest: (n) => (n === '1' ? '1 more story' : `The other ${n} stories`),
  queue: 'In the bulletin',
  change: (p) => `${p} on the day before`,
  stories: (n) => (n === '1' ? '1 story' : `${n} stories`),
};

const el: GazetteCopy = {
  loading: 'Τα νέα έρχονται',
  failed: 'Οι πηγές των νέων δεν απαντούν',
  failedNote: 'Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.',
  lead: (source, when, n) => `Το θέμα της ημέρας, ${source}, ${when}. Η έκδοση έχει ${n} νέα.`,
  fresh: (at, date, issue) => `${date}, φύλλο ${issue}. Ώρα ${at}.`,
  kept: (at) => `Οι πηγές δεν απαντούν τώρα. Βλέπετε την τελευταία καταγραφή, ${at}.`,
  listen: 'Ακούστε το δελτίο',
  read: 'Διαβάστε το θέμα',
  straits: 'Στα στενά τώρα',
  straitsNote: 'Δείτε την κίνηση ενώ διαβάζετε γι’ αυτήν.',
  strait: (waiting, passing) => `${waiting} στο αγκυροβόλιο, ${passing} σε διέλευση`,
  news: 'Νέα',
  newsNote: 'Οι τίτλοι είναι στη γλώσσα της πηγής τους. Ανανεώνονται όσο η εφαρμογή είναι ανοιχτή.',
  rest: (n) => (n === '1' ? '1 ακόμη θέμα' : `Τα υπόλοιπα ${n} νέα`),
  queue: 'Στο δελτίο',
  change: (p) => `${p} σε σχέση με την προηγούμενη ημέρα`,
  stories: (n) => (n === '1' ? '1 θέμα' : `${n} νέα`),
};

const fr: GazetteCopy = {
  loading: 'Les nouvelles arrivent',
  failed: 'Les sources sont injoignables',
  failedNote: 'Vérifiez votre connexion et réessayez.',
  lead: (source, when, n) => `Le sujet du jour, ${source}, ${when}. Cette édition compte ${n} sujets.`,
  fresh: (at, date, issue) => `${date}, numéro ${issue}. Relevé à ${at}.`,
  kept: (at) => `Les sources sont injoignables pour l’instant. Voici le dernier relevé, du ${at}.`,
  listen: 'Écouter le bulletin',
  read: 'Lire le sujet',
  straits: 'Dans les détroits en ce moment',
  straitsNote: 'Voyez le trafic en lisant les nouvelles.',
  strait: (waiting, passing) => `${waiting} au mouillage, ${passing} en transit`,
  news: 'Nouvelles',
  newsNote: 'Les titres sont dans la langue de leur source. Ils se mettent à jour tant que l’application est ouverte.',
  rest: (n) => (n === '1' ? '1 autre sujet' : `Les ${n} autres sujets`),
  queue: 'Dans le bulletin',
  change: (p) => `${p} par rapport à la veille`,
  stories: (n) => (n === '1' ? '1 sujet' : `${n} sujets`),
};

export const GAZETTE_COPY: Record<CaelusLocale, GazetteCopy> = { tr, en, el, fr };
