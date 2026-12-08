import type { SheetCell } from '../platform/types';
import { getActiveIntlLocale, pickLocaleText } from '../i18n/activeLocale';

/**
 * Board pack formatting helpers — no React/DOM dependencies (runs in Node too).
 */

export const TR_TIME_ZONE = 'Europe/Istanbul';

const safe = (n: number): number => (Object.is(n, -0) ? 0 : n);

export const fmtIntTr = (n: number): string =>
  Number.isFinite(n) ? safe(Math.round(n)).toLocaleString(getActiveIntlLocale()) : '—';

export const fmtNumTr = (n: number, digits = 1): string =>
  Number.isFinite(n)
    ? safe(n).toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '—';

export const fmtEurTr = (n: number): string => (Number.isFinite(n) ? `${fmtIntTr(n)} €` : '—');

export const fmtPctTr = (n: number, digits = 1): string => {
  if (!Number.isFinite(n)) return '—';
  const body = fmtNumTr(n, digits);
  return pickLocaleText({ tr: `%${body}`, en: `${body}%` });
};

/** Hücrenin gösterilecek değeri (formülse önbellek sonucu). */
export function cellResult(c: SheetCell): string | number {
  return typeof c === 'object' && c !== null ? c.result : c;
}

export function cellFormula(c: SheetCell): string | null {
  return typeof c === 'object' && c !== null ? c.formula.replace(/^=/, '') : null;
}

function decimalsOf(fmt: string): number {
  const m = /\.(0+)/.exec(fmt);
  return m ? m[1].length : 0;
}

/** Excel sayı biçimini (ör. '#,##0.00', '0.0%') okunur Türkçe metne çevirir. */
export function formatCellText(c: SheetCell, fmt?: string): string {
  const v = cellResult(c);
  if (typeof v === 'string') return v;
  if (!Number.isFinite(v)) return '—';
  if (!fmt) return Number.isInteger(v) ? fmtIntTr(v) : fmtNumTr(v, 2);
  const d = decimalsOf(fmt);
  if (fmt.includes('%')) return fmtPctTr(v * 100, d);
  const body = fmtNumTr(v, d);
  return fmt.includes('€') ? `${body} €` : body;
}

/** YYYY-MM-DD (İstanbul saati). */
export function isoDateTr(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: TR_TIME_ZONE });
}

export function dateTimeLabelTr(d: Date): string {
  return new Intl.DateTimeFormat(getActiveIntlLocale(), {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: TR_TIME_ZONE,
  }).format(d);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Excel sayfa adı: ≤31 karakter, geçersiz karakterler yok, benzersiz. */
export function sanitizeSheetName(raw: string, taken: Set<string>, fallback: string): string {
  let base = raw
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim();
  if (!base) base = fallback;
  if (base.toLowerCase() === 'history') base = `${base} 2`;
  let name = base.slice(0, 31).trim();
  let n = 2;
  while (taken.has(name.toLowerCase())) {
    const suffix = ` (${n++})`;
    name = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

/** Formül içinde kullanılacak sayfa başvurusu: 'Sayfa Adı'! */
export function sheetRef(name: string): string {
  return `'${name.replace(/'/g, "''")}'!`;
}
