/**
 * Tarih yardımcıları — saf, deterministik. Gün numarası = 1970-01-01'den beri geçen takvim günü (UTC).
 * Saat her zaman parametre olarak gelir (`ctx.now()`); burada `Date.now()` kullanılmaz.
 */

export const MS_DAY = 86_400_000;
/** Türkiye kalıcı UTC+3 (TRT). */
const TR_OFFSET_MS = 3 * 3_600_000;

export const MONTH_NAMES_TR: readonly string[] = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

export const MONTH_SHORT_TR: readonly string[] = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

export const WEEKDAY_NAMES_TR: readonly string[] = [
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
  'Pazar',
];

export const WEEKDAY_SHORT_TR: readonly string[] = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

export interface Ymd {
  y: number;
  m: number; // 1-12
  d: number; // 1-31
}

export function toDayNumber(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY);
}

export function fromDayNumber(n: number): Ymd {
  const dt = new Date(n * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

export function isoOfDay(n: number): string {
  const { y, m, d } = fromDayNumber(n);
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** 'YYYY-MM-DD' → gün numarası; geçersizse null. */
export function parseIsoDay(iso: string): number | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!mt) return null;
  const y = Number(mt[1]);
  const m = Number(mt[2]);
  const d = Number(mt[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const n = toDayNumber(y, m, d);
  const back = fromDayNumber(n);
  if (back.y !== y || back.m !== m || back.d !== d) return null;
  return n;
}

/** Verilen anın Türkiye yerel takvim günü (UTC+3). */
export function localDayNumber(now: Date): number {
  return Math.floor((now.getTime() + TR_OFFSET_MS) / MS_DAY);
}

/** Pazartesi = 0 … Pazar = 6. */
export function weekdayMon0(dayNumber: number): number {
  // 1970-01-01 Perşembe (Pzt=0 → 3)
  return (((dayNumber + 3) % 7) + 7) % 7;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function dayOfMonth(n: number): number {
  return fromDayNumber(n).d;
}

/** Ay ekleme (gün taşarsa ayın son gününe kısalır). */
export function addMonthsToDay(n: number, months: number): number {
  const { y, m, d } = fromDayNumber(n);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return toDayNumber(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** "1 Ara 2026" */
export function fmtDayTr(n: number): string {
  const { y, m, d } = fromDayNumber(n);
  return `${d} ${MONTH_SHORT_TR[m - 1]} ${y}`;
}

export function fmtIsoTr(iso: string): string {
  const n = parseIsoDay(iso);
  return n === null ? '—' : fmtDayTr(n);
}
