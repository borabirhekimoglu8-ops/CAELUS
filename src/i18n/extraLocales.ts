/**
 * The languages added after the first four. Their words are fetched when the language is chosen, and what
 * isn't translated yet is shown in English.
 */
export const EXTRA_LOCALES = ['es', 'de', 'it', 'pl', 'nb', 'hr', 'ru', 'uk', 'zh', 'ar'] as const;
export type ExtraLocale = (typeof EXTRA_LOCALES)[number];

export const EXTRA_METADATA: Record<ExtraLocale, { bcp47: string; nativeLabel: string }> = {
  es: { bcp47: 'es-ES', nativeLabel: 'Español' },
  de: { bcp47: 'de-DE', nativeLabel: 'Deutsch' },
  it: { bcp47: 'it-IT', nativeLabel: 'Italiano' },
  pl: { bcp47: 'pl-PL', nativeLabel: 'Polski' },
  nb: { bcp47: 'nb-NO', nativeLabel: 'Norsk' },
  hr: { bcp47: 'hr-HR', nativeLabel: 'Hrvatski' },
  ru: { bcp47: 'ru-RU', nativeLabel: 'Русский' },
  uk: { bcp47: 'uk-UA', nativeLabel: 'Українська' },
  zh: { bcp47: 'zh-CN', nativeLabel: '中文' },
  ar: { bcp47: 'ar-AE', nativeLabel: 'العربية' },
};

export const isExtraLocale = (code: string): code is ExtraLocale => Object.hasOwn(EXTRA_METADATA, code);

export interface ExtraWords {
  ftl: string;
  /** Part of the app dictionary, in its own shape. */
  dictionary: Record<string, Record<string, string>>;
}

const LOADERS: Record<ExtraLocale, () => Promise<{ words: ExtraWords }>> = {
  es: () => import('./extra/es'),
  de: () => import('./extra/de'),
  it: () => import('./extra/it'),
  pl: () => import('./extra/pl'),
  nb: () => import('./extra/nb'),
  hr: () => import('./extra/hr'),
  ru: () => import('./extra/ru'),
  uk: () => import('./extra/uk'),
  zh: () => import('./extra/zh'),
  ar: () => import('./extra/ar'),
};

export const loadExtraWords = async (code: ExtraLocale): Promise<ExtraWords> => (await LOADERS[code]()).words;
