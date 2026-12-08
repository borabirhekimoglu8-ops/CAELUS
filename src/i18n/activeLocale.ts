/**
 * CAELUS OS — Shared Active Locale Runtime Signal (Default: English `'en'`)
 *
 * Allows non-React engines, formatters, registries, exports, and live feed
 * adapters to read the active user locale deterministically without coupling
 * to React context. Synced automatically by `I18nProvider`.
 */

export type ActiveLocaleCode = 'tr' | 'en' | 'el' | 'fr';

const INTL_LOCALE_BY_CODE: Record<ActiveLocaleCode, string> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
};

let currentActiveLocale: ActiveLocaleCode = 'en';

export function getActiveLocale(): ActiveLocaleCode {
  return currentActiveLocale;
}

export function setActiveLocale(next: ActiveLocaleCode): void {
  currentActiveLocale = next;
}

export function getActiveIntlLocale(locale?: ActiveLocaleCode): string {
  return INTL_LOCALE_BY_CODE[locale ?? currentActiveLocale] ?? 'en-US';
}

export function pickLocaleText<T>(
  map: { tr: T; en: T; el?: T; fr?: T },
  locale?: ActiveLocaleCode
): T {
  const loc = locale ?? currentActiveLocale;
  if (loc === 'tr') return map.tr;
  if (loc === 'el') return map.el ?? map.en;
  if (loc === 'fr') return map.fr ?? map.en;
  return map.en;
}
