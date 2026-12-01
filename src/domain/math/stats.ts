/**
 * CAELUS OS · Dalga 2 · Deterministik istatistik yardımcıları
 */

/**
 * Sıralı dizide doğrusal enterpolasyonlu yüzdelik (Hyndman & Fan Tip 7 —
 * NumPy `percentile` ve Excel `PERCENTILE.INC` varsayılanı).
 * @param sorted Artan sıralı sayılar
 * @param p 0..1 aralığında olasılık
 */
export function percentileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return Number.NaN;
  if (p <= 0) return sorted[0];
  if (p >= 1) return sorted[n - 1];
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export function mean(values: ArrayLike<number>): number {
  if (values.length === 0) return Number.NaN;
  // Kahan toplamı — 10.000+ örnekte kayan nokta sürüklenmesini sınırlar.
  let sum = 0;
  let comp = 0;
  for (let i = 0; i < values.length; i++) {
    const y = values[i] - comp;
    const t = sum + y;
    comp = t - sum - y;
    sum = t;
  }
  return sum / values.length;
}

export function stdDev(values: ArrayLike<number>): number {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  let acc = 0;
  for (let i = 0; i < n; i++) acc += (values[i] - m) * (values[i] - m);
  return Math.sqrt(acc / (n - 1));
}

export function roundTo(value: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round(value * f) / f;
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}
