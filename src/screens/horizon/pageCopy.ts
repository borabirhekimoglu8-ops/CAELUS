/** Words every page of the horizon design shares, in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

interface PageCopy {
  readonly locale: string;
  readonly back: string;
  readonly loading: string;
  /** Where the sea in the picture is, how high it is and who computed it. */
  readonly sea: (where: string, metres: string, roughest: boolean, source: string | null) => string;
}

export const PAGE_COPY: Record<CaelusLocale, PageCopy> = {
  tr: {
    locale: 'tr-TR',
    back: 'Geri',
    loading: 'Açılıyor',
    sea: (where, m, roughest, source) => `${roughest ? `Şu an dünyanın en dalgalı yeri, ${where}` : `${where} önündeki deniz`}: dalga ${m} m${source ? `. Kaynak: ${source}` : ''}`,
  },
  en: {
    locale: 'en-GB',
    back: 'Back',
    loading: 'Opening',
    sea: (where, m, roughest, source) => `${roughest ? `The roughest sea in the world right now, ${where}` : `The sea off ${where}`}: waves of ${m} m${source ? `. Source: ${source}` : ''}`,
  },
  el: {
    locale: 'el-GR',
    back: 'Πίσω',
    loading: 'Ανοίγει',
    sea: (where, m, roughest, source) => `${roughest ? `Η πιο ταραγμένη θάλασσα του κόσμου τώρα, ${where}` : `Η θάλασσα στα ανοιχτά: ${where}`}, κύμα ${m} m${source ? `. Πηγή: ${source}` : ''}`,
  },
  fr: {
    locale: 'fr-FR',
    back: 'Retour',
    loading: 'Ouverture',
    sea: (where, m, roughest, source) => `${roughest ? `La mer la plus agitée du monde en ce moment, ${where}` : `La mer au large de ${where}`} : vagues de ${m} m${source ? `. Source : ${source}` : ''}`,
  },
};
