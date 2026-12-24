/** Words every page of the horizon design shares, in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

interface PageCopy {
  readonly locale: string;
  readonly back: string;
  readonly loading: string;
  /** A screen that works out a voyage, before there is one. */
  readonly route: { readonly title: string; readonly lead: string; readonly choose: string };
  /** Where the sea in the picture is, how high it is and who computed it. */
  readonly sea: (where: string, metres: string, roughest: boolean, source: string | null) => string;
}

export const PAGE_COPY: Record<CaelusLocale, PageCopy> = {
  tr: {
    locale: 'tr-TR',
    back: 'Geri',
    loading: 'Açılıyor',
    route: { title: 'Önce rotanızı seçin', lead: 'Bu hesap kalkış ve varış limanına göre yapılır.', choose: 'Limanları seç' },
    sea: (where, m, roughest, source) => `${roughest ? `Şu an dünyanın en dalgalı yeri, ${where}` : `${where} önündeki deniz`}: dalga ${m} m${source ? `. Kaynak: ${source}` : ''}`,
  },
  en: {
    locale: 'en-GB',
    back: 'Back',
    loading: 'Opening',
    route: { title: 'Choose a route first', lead: 'This is worked out from the ports you leave and reach.', choose: 'Choose the ports' },
    sea: (where, m, roughest, source) => `${roughest ? `The roughest sea in the world right now, ${where}` : `The sea off ${where}`}: waves of ${m} m${source ? `. Source: ${source}` : ''}`,
  },
  el: {
    locale: 'el-GR',
    back: 'Πίσω',
    loading: 'Ανοίγει',
    route: { title: 'Επιλέξτε πρώτα διαδρομή', lead: 'Ο υπολογισμός γίνεται από τα λιμάνια αναχώρησης και άφιξης.', choose: 'Επιλογή λιμανιών' },
    sea: (where, m, roughest, source) => `${roughest ? `Η πιο ταραγμένη θάλασσα του κόσμου τώρα, ${where}` : `Η θάλασσα στα ανοιχτά: ${where}`}, κύμα ${m} m${source ? `. Πηγή: ${source}` : ''}`,
  },
  fr: {
    locale: 'fr-FR',
    back: 'Retour',
    loading: 'Ouverture',
    route: { title: 'Choisissez d’abord une route', lead: 'Le calcul part des ports de départ et d’arrivée.', choose: 'Choisir les ports' },
    sea: (where, m, roughest, source) => `${roughest ? `La mer la plus agitée du monde en ce moment, ${where}` : `La mer au large de ${where}`} : vagues de ${m} m${source ? `. Source : ${source}` : ''}`,
  },
};
