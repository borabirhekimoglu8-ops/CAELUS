/** DOM-free locale-aware numeric formatters for engine/evidence layers. */
import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';

export const nInt = (n: number): string =>
  Number.isFinite(n) ? Math.round(n).toLocaleString(getActiveIntlLocale()) : '—';

export const nDec = (n: number, digits = 1): string =>
  Number.isFinite(n)
    ? n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '—';

export const nEur = (n: number): string => (Number.isFinite(n) ? `${nInt(n)} €` : '—');

export const nSignedEur = (n: number): string =>
  !Number.isFinite(n) ? '—' : n < 0 ? `−${nInt(Math.abs(n))} €` : `${nInt(n)} €`;

export const nPct = (n: number, digits = 1): string => {
  if (!Number.isFinite(n)) return '—';
  const body = nDec(n, digits);
  return pickLocaleText({ tr: `%${body}`, en: `${body}%` });
};

export const round1 = (n: number): number => Math.round(n * 10) / 10;
