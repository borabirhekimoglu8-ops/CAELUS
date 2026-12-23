import { daysInMonth, fromDayNumber, toDayNumber } from './dateUtil';

/**
 * Ilıman kuşak yaz sezonu eğrisi (kuzeyde Mayıs–Eylül yüksek, kış düşük; güneyde altı ay kaydırılır).
 * Aylık HAM endeksler CAELUS model varsayımıdır (resmî istatistik değildir); ay ortalarına yerleştirilir,
 * günler arası doğrusal ara değerleme yapılır, yıllık ortalama = 1 olacak şekilde normalize edilir.
 */
export const SEASON_MONTHLY_RAW: readonly number[] = [
  0.45, // Ocak
  0.45, // Şubat
  0.55, // Mart
  0.75, // Nisan
  1.0, // Mayıs
  1.25, // Haziran
  1.5, // Temmuz
  1.55, // Ağustos
  1.25, // Eylül
  0.9, // Ekim
  0.55, // Kasım
  0.5, // Aralık
];

const wrap12 = (n: number): number => ((n % 12) + 12) % 12;

/** Normalize edilmemiş eğri değeri. */
export function rawSeasonAt(dayNumber: number): number {
  const { y, m, d } = fromDayNumber(dayNumber);
  const t = m - 1 + (d - 0.5) / daysInMonth(y, m); // [0,12)
  const x = t - 0.5; // ay-ortasına göre
  const lo = Math.floor(x);
  const frac = x - lo;
  const a = SEASON_MONTHLY_RAW[wrap12(lo)];
  const b = SEASON_MONTHLY_RAW[wrap12(lo + 1)];
  return a + (b - a) * frac;
}

let normCache: number | null = null;

/** Normalizasyon böleni: referans yıl (2027, 365 gün) ham eğri ortalaması. */
export function seasonNormalizer(): number {
  if (normCache !== null) return normCache;
  const start = toDayNumber(2027, 1, 1);
  let sum = 0;
  for (let i = 0; i < 365; i += 1) sum += rawSeasonAt(start + i);
  normCache = sum / 365;
  return normCache;
}

export type SeasonProfile = 'north' | 'south' | 'flat';

const TROPIC_LATITUDE = 23.5;
const HALF_YEAR_DAYS = 182;

/** Seasons only where every port lies in the same temperate belt; otherwise no season is assumed. */
export function seasonProfileForLatitudes(latitudes: readonly number[]): SeasonProfile {
  if (latitudes.length === 0) return 'flat';
  if (latitudes.every((lat) => lat > TROPIC_LATITUDE)) return 'north';
  if (latitudes.every((lat) => lat < -TROPIC_LATITUDE)) return 'south';
  return 'flat';
}

/** Ortalaması 1 olan sezon endeksi. */
export function seasonIndexAt(dayNumber: number, profile: SeasonProfile): number {
  if (profile === 'flat') return 1;
  return rawSeasonAt(profile === 'south' ? dayNumber + HALF_YEAR_DAYS : dayNumber) / seasonNormalizer();
}

/** Ay ortası için normalize endeks (ekranda görünen parametre). */
export function normalizedMonthlyIndex(): { monthIndex: number; raw: number; normalized: number }[] {
  const nz = seasonNormalizer();
  return SEASON_MONTHLY_RAW.map((raw, monthIndex) => ({
    monthIndex,
    raw,
    normalized: raw / nz,
  }));
}
