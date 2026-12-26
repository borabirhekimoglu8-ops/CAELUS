/**
 * Depth and length limits of a port. Most ports of the world directory carry no such figure, so an
 * unknown limit stays null: it is shown as unknown and never counts as deep or long enough.
 */
import { getActiveLocale, resolveCoreReplyLocale, type ActiveLocaleCode, type ActiveUiLocaleCode } from '../../i18n/activeLocale';

const UNKNOWN: Record<ActiveUiLocaleCode, string> = {
  tr: 'bilinmiyor',
  en: 'unknown',
  el: 'άγνωστο',
  fr: 'inconnu',
  de: 'unbekannt',
  es: 'desconocido',
  it: 'sconosciuto',
  hr: 'nepoznato',
  pl: 'nieznane',
  nb: 'ukjent',
  ru: 'неизвестно',
  uk: 'невідомо',
  ar: 'غير معروف',
  zh: '未知',
};

export function unknownWord(locale: ActiveLocaleCode = getActiveLocale()): string {
  return UNKNOWN[resolveCoreReplyLocale(locale)];
}

/** "14.5 m", or "unknown" when no source gives the figure. */
export function metresOrUnknown(value: number | null | undefined, unit = 'm', locale?: ActiveLocaleCode): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value} ${unit}` : unknownWord(locale);
}

/** The smaller of the limits; unknown as soon as one of them is unknown. */
export function tightestLimit(...limits: ReadonlyArray<number | null>): number | null {
  let least = Infinity;
  for (const limit of limits) {
    if (limit === null) return null;
    least = Math.min(least, limit);
  }
  return Number.isFinite(least) ? least : null;
}

const YOURS: Record<ActiveUiLocaleCode, string> = {
  tr: 'sizin değeriniz',
  en: 'your figure',
  el: 'δική σας τιμή',
  fr: 'votre valeur',
  de: 'dein Wert',
  es: 'valor tuyo',
  it: 'valore tuo',
  hr: 'vaš podatak',
  pl: 'Twoja wartość',
  nb: 'ditt tall',
  ru: 'ваше значение',
  uk: 'ваше значення',
  ar: 'قيمتك',
  zh: '您的数值',
};

/** " (your figure)" after a number that rests on limits the user wrote, else nothing. */
export function yourFigureMark(...ports: ReadonlyArray<{ readonly ownLimits?: boolean }>): string {
  return ports.some((p) => p.ownLimits) ? ` (${YOURS[resolveCoreReplyLocale(getActiveLocale())]})` : '';
}
