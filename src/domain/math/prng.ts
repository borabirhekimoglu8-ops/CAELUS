/**
 * CAELUS OS · Dalga 2 · Deterministik sözde-rastgele sayı üreteci (PRNG)
 *
 * Algoritma: xoshiro128** 1.1 (Blackman & Vigna, 2018) — 128 bit durum, 32 bit çıktı.
 * Tohumlama: splitmix32 karıştırıcısı ile tek 32 bit tohumdan 4 durum kelimesi türetilir.
 *
 * Bu modül kriptografik DEĞİLDİR; yalnızca tekrarlanabilir (seed → aynı dizi)
 * Monte Carlo / özellik tabanlı test senaryoları içindir. Kriptografik rastgelelik
 * için `crypto.getRandomValues` kullanılır (bkz. crypto-pqc-vault.ts).
 */

import { pickLocaleText } from '../../i18n/activeLocale';

const TWO_POW_32 = 4294967296;

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

/** splitmix32 — tek tohumdan iyi dağılmış 32 bit kelimeler üretir. */
export function splitmix32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) | 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    z ^= z >>> 15;
    return z >>> 0;
  };
}

export interface SeededRng {
  /** Ham 32 bit işaretsiz tam sayı. */
  nextUint32(): number;
  /** [0, 1) aralığında tekdüze. */
  next(): number;
  /** (0, 1) aralığında tekdüze — log/ters-CDF için sıfır dışlanır. */
  nextOpen(): number;
  /** Standart normal N(0,1) — Box–Muller (çift üretim, önbellekli). */
  nextNormal(): number;
  /** Gamma(shape, 1) — Marsaglia & Tsang (2000). */
  nextGamma(shape: number): number;
  /** Beta(α, β) — iki Gamma oranı. */
  nextBeta(alpha: number, beta: number): number;
  /** Weibull(k, λ) — ters CDF: λ·(−ln U)^(1/k). */
  nextWeibull(shape: number, scale: number): number;
  /** [0, n) tam sayı. */
  nextInt(n: number): number;
}

export function createSeededRng(seed: number): SeededRng {
  const sm = splitmix32(seed);
  let s0 = sm();
  let s1 = sm();
  let s2 = sm();
  let s3 = sm();
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1; // Tüm-sıfır durum yasaktır.

  let spareNormal: number | null = null;

  const nextUint32 = (): number => {
    const result = Math.imul(rotl(Math.imul(s1, 5), 7), 9);
    const t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = rotl(s3, 11);
    return result >>> 0;
  };

  const next = (): number => nextUint32() / TWO_POW_32;
  const nextOpen = (): number => (nextUint32() + 0.5) / TWO_POW_32;

  const nextNormal = (): number => {
    if (spareNormal !== null) {
      const v = spareNormal;
      spareNormal = null;
      return v;
    }
    const u1 = nextOpen();
    const u2 = next();
    const r = Math.sqrt(-2 * Math.log(u1));
    const theta = 2 * Math.PI * u2;
    spareNormal = r * Math.sin(theta);
    return r * Math.cos(theta);
  };

  const nextGamma = (shape: number): number => {
    if (!(shape > 0)) throw new RangeError(pickLocaleText({ tr: 'Gamma shape > 0 olmalıdır', en: 'Gamma shape must be > 0' }));
    if (shape < 1) {
      // Boost: Gamma(a) = Gamma(a+1) · U^(1/a)
      return nextGamma(shape + 1) * Math.pow(nextOpen(), 1 / shape);
    }
    const d = shape - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      let x: number;
      let v: number;
      do {
        x = nextNormal();
        v = 1 + c * x;
      } while (v <= 0);
      v = v * v * v;
      const u = nextOpen();
      if (u < 1 - 0.0331 * x * x * x * x) return d * v;
      if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
  };

  const nextBeta = (alpha: number, beta: number): number => {
    const x = nextGamma(alpha);
    const y = nextGamma(beta);
    return x / (x + y);
  };

  const nextWeibull = (shape: number, scale: number): number =>
    scale * Math.pow(-Math.log(nextOpen()), 1 / shape);

  const nextInt = (n: number): number => Math.floor(next() * n);

  return { nextUint32, next, nextOpen, nextNormal, nextGamma, nextBeta, nextWeibull, nextInt };
}
