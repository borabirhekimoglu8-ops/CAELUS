/**
 * Bileşik Şok + Tohumlu Monte Carlo (mulberry32, N=5000) + 2026–2035 IMO CII Yörünge motoru.
 * Saf TypeScript, tamamen deterministik (aynı tohum → birebir aynı P10/P50/P90).
 */

export const SHOCK_ASSUMPTION_NOTE_TR =
  'Monte Carlo dağılımı tohumlu deterministik benzetimdir; CII 2027–2035 azaltım oranları (yıllık +2 puan) IMO kararı kesinleşmediği için açık varsayımdır.';

/* -------------------------------------------------------------------------- */
/*  Tohumlu PRNG (mulberry32) & Box-Muller                                    */
/* -------------------------------------------------------------------------- */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextNormal(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

export interface CompoundShockInput {
  seed: number;
  iterations: number;
  /** Yıllık baz net gelir (€) */
  baseAnnualRevenueEur: number;
  /** Yıllık baz yakıt gideri (€) */
  baseAnnualFuelCostEur: number;
  /** Yıllık diğer sabit giderler (liman, bakım, personel, karbon, €) */
  baseOtherFixedCostEur: number;
  /** Eşzamanlı ortalama şoklar (%) */
  fuelShockMeanPct: number;
  loadShockMeanPct: number;
  fxShockMeanPct: number;
  weatherCancelPct: number;
  /** Volatilite (standart sapma, %) — 0 verilirse deterministik tek nokta */
  volatilityPct: number;
}

export interface HistogramBin {
  fromEur: number;
  toEur: number;
  count: number;
  pct: number;
}

export interface MonteCarloResult {
  seed: number;
  iterations: number;
  baseAnnualMarginEur: number;
  meanEur: number;
  p10Eur: number;
  p50Eur: number;
  p90Eur: number;
  lossProbabilityPct: number;
  bins: HistogramBin[];
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function runCompoundShockMonteCarlo(input: CompoundShockInput): MonteCarloResult {
  const N = Math.max(100, Math.min(20000, Math.round(input.iterations)));
  const rng = mulberry32(input.seed);
  const vol = Math.max(0, input.volatilityPct) / 100;
  const baseMargin = Math.round(
    input.baseAnnualRevenueEur - input.baseAnnualFuelCostEur - input.baseOtherFixedCostEur
  );

  const samples: number[] = new Array(N);
  let sum = 0;
  let lossCount = 0;

  for (let i = 0; i < N; i++) {
    // Ortak makro-denizcilik faktörü (korelasyon ρ ≈ 0.45)
    const common = nextNormal(rng);
    const zFuel = 0.65 * common + 0.76 * nextNormal(rng);
    const zLoad = -0.55 * common + 0.835 * nextNormal(rng);
    const zFx = 0.4 * common + 0.916 * nextNormal(rng);
    const zWeather = nextNormal(rng);

    const fuelMult = Math.max(0.4, 1 + input.fuelShockMeanPct / 100 + vol * zFuel);
    const loadMult = Math.max(0.2, Math.min(1.25, 1 + input.loadShockMeanPct / 100 + vol * 0.75 * zLoad));
    const fxMult = Math.max(0.6, 1 + input.fxShockMeanPct / 100 + vol * 0.5 * zFx);
    const cancelFrac = Math.max(
      0,
      Math.min(0.4, input.weatherCancelPct / 100 + vol * 0.25 * Math.max(0, zWeather))
    );

    const rev = input.baseAnnualRevenueEur * loadMult * (1 - cancelFrac);
    const fuel = input.baseAnnualFuelCostEur * fuelMult * (1 - cancelFrac * 0.85) * fxMult;
    const margin = Math.round(rev - fuel - input.baseOtherFixedCostEur);
    samples[i] = margin;
    sum += margin;
    if (margin < 0) lossCount++;
  }

  samples.sort((a, b) => a - b);
  const minV = samples[0];
  const maxV = samples[N - 1];
  const binCount = 12;
  const span = Math.max(1, maxV - minV);
  const step = span / binCount;
  const counts = new Array<number>(binCount).fill(0);
  for (const s of samples) {
    const idx = Math.min(binCount - 1, Math.floor((s - minV) / step));
    counts[idx]++;
  }

  const bins: HistogramBin[] = counts.map((c, idx) => ({
    fromEur: Math.round(minV + idx * step),
    toEur: Math.round(minV + (idx + 1) * step),
    count: c,
    pct: Number(((c / N) * 100).toFixed(1)),
  }));

  return {
    seed: input.seed,
    iterations: N,
    baseAnnualMarginEur: baseMargin,
    meanEur: Math.round(sum / N),
    p10Eur: Math.round(quantile(samples, 0.1)),
    p50Eur: Math.round(quantile(samples, 0.5)),
    p90Eur: Math.round(quantile(samples, 0.9)),
    lossProbabilityPct: Number(((lossCount / N) * 100).toFixed(1)),
    bins,
  };
}

/* -------------------------------------------------------------------------- */
/*  IMO CII (2026–2035) Yörünge ve Retrofit Motoru                            */
/* -------------------------------------------------------------------------- */

export type CiiGrade = 'A' | 'B' | 'C' | 'D' | 'E';

export interface CiiInput {
  /** Gemi brüt tonajı — MARPOL Annex VI Kural 28 zorunluluk eşiği ≥ 5.000 GT. */
  grossTonnage: number;
  /** Yıllık yakıt tüketimi (ton, MGO/MDO) */
  annualFuelTons: number;
  /** Yıllık toplam seyir mesafesi (NM) */
  annualDistanceNm: number;
  /** Retrofit yakıt tasarrufu (%, 0–30) */
  retrofitSavingPct: number;
  /** Retrofit uygulama yılı (2026–2035) */
  retrofitYear: number;
  /** Retrofit yatırım maliyeti (€) */
  retrofitCapexEur: number;
  /** Yıllık ortalama yakıt fiyatı (€/ton) */
  fuelPriceEurPerTon: number;
  /** 2027 sonrası yıllık ek Z azaltım varsayımı (puan/yıl, varsayılan 2) */
  post2026AnnualStepPct?: number;
}

export interface CiiYearPoint {
  year: number;
  zFactorPct: number;
  zIsAssumption: boolean;
  requiredCii: number;
  attainedBaseline: number;
  attainedWithRetrofit: number;
  gradeBaseline: CiiGrade;
  gradeWithRetrofit: CiiGrade;
}

export interface CiiTrajectoryResult {
  mandatoryByMarpol: boolean;
  effectiveGtForCalc: number;
  referenceCii: number;
  points: CiiYearPoint[];
  retrofitAnnualFuelSavingEur: number;
  retrofitSimplePaybackYears: number | null;
}

// MGO/MDO CO2 emisyon faktörü (MEPC.364(79)): 3.206 tCO2 / t yakıt
const CF_MGO = 3.206;

// MEPC.353(78) Ro-Ro yolcu gemisi (GT bazlı) referans çizgisi parametreleri: a = 7540, c = 0.587
// Derece sınırları (MEPC.354(78) Ro-Ro yolcu): d1=0.76, d2=0.92, d3=1.14, d4=1.30
const CII_REF_A = 7540;
const CII_REF_C = 0.587;
const D1 = 0.76;
const D2 = 0.92;
const D3 = 1.14;
const D4 = 1.3;

export function gradeCii(attained: number, required: number): CiiGrade {
  if (required <= 0) return 'C';
  const ratio = attained / required;
  if (ratio <= D1) return 'A';
  if (ratio <= D2) return 'B';
  if (ratio <= D3) return 'C';
  if (ratio <= D4) return 'D';
  return 'E';
}

export function evaluateCiiTrajectory(input: CiiInput): CiiTrajectoryResult {
  const mandatoryByMarpol = input.grossTonnage >= 5000;
  // 5000 GT altındaki gemiler yasal olarak CII kapsamı dışındadır; göstergesel hesap için en az 5000 GT referans ya da gerçek GT kullanılır
  const effectiveGtForCalc = Math.max(400, input.grossTonnage);
  const referenceCii = Number((CII_REF_A * Math.pow(effectiveGtForCalc, -CII_REF_C)).toFixed(2));
  const dist = Math.max(100, input.annualDistanceNm);
  const baseAttained = Number(((input.annualFuelTons * CF_MGO * 1e6) / (effectiveGtForCalc * dist)).toFixed(2));
  const savingFrac = Math.max(0, Math.min(0.4, input.retrofitSavingPct / 100));
  const retroAttained = Number((baseAttained * (1 - savingFrac)).toFixed(2));
  const step = Math.max(0, input.post2026AnnualStepPct ?? 2);

  const points: CiiYearPoint[] = [];
  for (let year = 2026; year <= 2035; year++) {
    // 2026: IMO MEPC.338(76) resmi Z = %11; 2027+ henüz kesin değil → açık varsayım
    const zFactorPct = year === 2026 ? 11 : Math.min(45, 11 + (year - 2026) * step);
    const requiredCii = Number((referenceCii * (1 - zFactorPct / 100)).toFixed(2));
    const withRetro = year >= input.retrofitYear ? retroAttained : baseAttained;
    points.push({
      year,
      zFactorPct,
      zIsAssumption: year > 2026,
      requiredCii,
      attainedBaseline: baseAttained,
      attainedWithRetrofit: withRetro,
      gradeBaseline: gradeCii(baseAttained, requiredCii),
      gradeWithRetrofit: gradeCii(withRetro, requiredCii),
    });
  }

  const retrofitAnnualFuelSavingEur = Math.round(input.annualFuelTons * savingFrac * input.fuelPriceEurPerTon);
  const retrofitSimplePaybackYears =
    retrofitAnnualFuelSavingEur > 0
      ? Number((input.retrofitCapexEur / retrofitAnnualFuelSavingEur).toFixed(1))
      : null;

  return {
    mandatoryByMarpol,
    effectiveGtForCalc,
    referenceCii,
    points,
    retrofitAnnualFuelSavingEur,
    retrofitSimplePaybackYears,
  };
}
