import {
  getActiveLocale,
  resolveCoreReplyLocale,
  type ActiveUiLocaleCode,
} from '../i18n/activeLocale';

// Kept apart from the map's own words because App.tsx is in the first download.
const STANDARD_VIEW: Record<ActiveUiLocaleCode, string> = {
  tr: 'Standart görünüm',
  en: 'Standard view',
  el: 'Τυπική προβολή',
  fr: 'Vue standard',
  es: 'Vista estándar',
  de: 'Standardansicht',
  it: 'Vista standard',
  hr: 'Standardni prikaz',
  pl: 'Widok standardowy',
  nb: 'Standardvisning',
  ru: 'Обычный вид',
  uk: 'Звичайний вигляд',
  ar: 'العرض العادي',
  zh: '标准视图',
};

export function standardViewWord(): string {
  return STANDARD_VIEW[resolveCoreReplyLocale(getActiveLocale())];
}
