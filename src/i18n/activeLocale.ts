/**
 * CAELUS OS — Shared Active Locale Runtime Signal (Default: English `'en'`)
 *
 * Allows non-React engines, formatters, registries, exports, and live feed
 * adapters to read the active user locale deterministically without coupling
 * to React context. Synced automatically by `I18nProvider`.
 */
import { EXTRA_METADATA, isExtraLocale, type ExtraLocale } from './extraLocales';

export type ActiveLocaleCode = 'tr' | 'en' | 'el' | 'fr';
export type ActiveUiLocaleCode = ActiveLocaleCode | ExtraLocale;

const INTL_LOCALE_BY_CODE: Record<ActiveLocaleCode, string> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
};

let currentActiveLocale: ActiveLocaleCode = 'en';
let currentActiveUiLocale: ActiveUiLocaleCode = 'en';

export function getActiveLocale(): ActiveLocaleCode {
  return currentActiveLocale;
}

export function setActiveLocale(next: ActiveLocaleCode): void {
  currentActiveLocale = next;
  if (!isExtraLocale(currentActiveUiLocale) || next !== 'en') {
    currentActiveUiLocale = next;
  }
}

export function getActiveUiLocale(): ActiveUiLocaleCode {
  return currentActiveUiLocale;
}

export function setActiveUiLocale(next: ActiveUiLocaleCode): void {
  currentActiveUiLocale = next;
}

/**
 * Resolves the 14-locale reply language for CAELUS Core when a screen passes the 4-language
 * base `locale` (`'en'` for all 10 extra languages). Preserves explicit `'tr' | 'el' | 'fr'`.
 */
export function resolveCoreReplyLocale(
  language: ActiveLocaleCode,
  uiLocale: ActiveUiLocaleCode = currentActiveUiLocale
): ActiveUiLocaleCode {
  if (language === 'en' && isExtraLocale(uiLocale)) {
    return uiLocale;
  }
  return language;
}

export function getActiveIntlLocale(locale?: ActiveUiLocaleCode): string {
  const loc = locale ?? currentActiveUiLocale;
  if (isExtraLocale(loc)) {
    return EXTRA_METADATA[loc].bcp47;
  }
  return INTL_LOCALE_BY_CODE[loc] ?? 'en-US';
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
