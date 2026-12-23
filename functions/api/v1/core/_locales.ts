/**
 * Shared 14-language locale utilities for CAELUS Core (`functions/api/v1/core/*`).
 *
 * Covers the original 4 languages (`tr`, `en`, `el`, `fr`) plus the 10 languages added in N1
 * (`es`, `de`, `it`, `pl`, `nb`, `hr`, `ru`, `uk`, `zh`, `ar`).
 *
 * When a request omits `language` (empty/undefined), `parseCoreLocale` preserves `'tr'` so
 * existing callers and contracts remain unchanged. Unrecognized non-empty language tags fall
 * back to `'en'`.
 */

export const CORE_LOCALES = [
  'tr',
  'en',
  'el',
  'fr',
  'es',
  'de',
  'it',
  'pl',
  'nb',
  'hr',
  'ru',
  'uk',
  'zh',
  'ar',
] as const;

export type CoreLocale = (typeof CORE_LOCALES)[number];

const CORE_LOCALE_SET: ReadonlySet<string> = new Set(CORE_LOCALES);

export const CORE_LOCALE_ENGLISH_NAME: Record<CoreLocale, string> = {
  tr: 'Turkish',
  en: 'English',
  el: 'Greek',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  pl: 'Polish',
  nb: 'Norwegian Bokmål',
  hr: 'Croatian',
  ru: 'Russian',
  uk: 'Ukrainian',
  zh: 'Simplified Chinese',
  ar: 'Arabic',
};

export const CORE_LOCALE_INTL: Record<CoreLocale, string> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
  es: 'es-ES',
  de: 'de-DE',
  it: 'it-IT',
  pl: 'pl-PL',
  nb: 'nb-NO',
  hr: 'hr-HR',
  ru: 'ru-RU',
  uk: 'uk-UA',
  zh: 'zh-CN',
  ar: 'ar-AE',
};

export function parseCoreLocale(raw: unknown): CoreLocale {
  if (raw === undefined || raw === null) return 'tr';
  const cleaned = String(raw).trim().toLowerCase();
  if (!cleaned) return 'tr';
  const primary = cleaned.split(/[-_]/)[0] ?? '';
  if (primary === 'no' || primary === 'nn') return 'nb';
  if (CORE_LOCALE_SET.has(primary)) return primary as CoreLocale;
  return 'en';
}
