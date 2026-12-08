/**
 * Yolcu segmentleri — saf TypeScript, deterministik.
 *
 * Paylar (ağırlıklar) her zaman toplam %100,0 olacak şekilde normalize edilir
 * (0,1 puan çözünürlükte, en büyük kalan yöntemi). Tüm ağırlıklar 0 ise paylar eşit bölünür.
 *
 * Segment özellikleri (varsayılan pay, ödeme istekliliği, ödenen bilet çarpanı, kanal tercihi,
 * mevsim eğrisi) CAELUS referans varsayımıdır; gerçek yolcu anketi ya da satış kaydı değildir.
 */
import { finiteOr } from './mathUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

export type SegmentId =
  | 'local_daily'
  | 'foreign_tourist'
  | 'visa_daytripper'
  | 'diaspora'
  | 'tour_group'
  | 'corporate_official'
  | 'student_senior';

export interface SegmentSpec {
  id: SegmentId;
  nameTr: string;
  defaultWeight: number;
  /** Ödeme istekliliği: ortalama bilete göre çarpan. */
  wtpFactor: number;
  /** Fiilen ödenen bilet: ortalama bilete göre çarpan. */
  paidFactor: number;
  /** Tercih edilen satış kanalının kimliği (`SalesChannelAllocation.id`). */
  preferredChannelId: string;
  /** 12 aylık ham mevsim eğrisi (Ocak…Aralık); normalize edilip ortalaması 1 yapılır. */
  seasonRaw: readonly number[];
}

export const SEGMENT_REFERENCE_NOTE_TR =
  'Segment shares, willingness-to-pay, and seasonal curves are CAELUS reference assumptions, not passenger survey data.';

export const SEGMENTS: readonly SegmentSpec[] = [
  {
    id: 'local_daily',
    get nameTr() {
      return pickLocaleText({ tr: 'Yerel gündelik', en: 'Local commuter' });
    },
    defaultWeight: 22,
    wtpFactor: 1.0,
    paidFactor: 0.95,
    preferredChannelId: 'direct_web',
    seasonRaw: [0.9, 0.9, 0.95, 1.0, 1.05, 1.1, 1.1, 1.1, 1.05, 1.0, 0.95, 0.9],
  },
  {
    id: 'foreign_tourist',
    get nameTr() {
      return pickLocaleText({ tr: 'Yabancı turist', en: 'International tourist' });
    },
    defaultWeight: 24,
    wtpFactor: 1.35,
    paidFactor: 1.1,
    preferredChannelId: 'global_ota',
    seasonRaw: [0.2, 0.25, 0.5, 1.0, 1.6, 2.0, 2.2, 2.2, 1.7, 1.0, 0.4, 0.25],
  },
  {
    id: 'visa_daytripper',
    get nameTr() {
      return pickLocaleText({ tr: 'Kapıda vize günübirlikçi', en: 'Visa-on-arrival day-tripper' });
    },
    defaultWeight: 18,
    wtpFactor: 1.2,
    paidFactor: 1.05,
    preferredChannelId: 'b2b_tursab',
    seasonRaw: [0.2, 0.25, 0.5, 0.9, 1.5, 1.9, 2.2, 2.2, 1.7, 1.0, 0.4, 0.2],
  },
  {
    id: 'diaspora',
    get nameTr() {
      return pickLocaleText({ tr: 'Gurbetçi / diaspora', en: 'Diaspora / VFR' });
    },
    defaultWeight: 10,
    wtpFactor: 1.15,
    paidFactor: 1.0,
    preferredChannelId: 'direct_web',
    seasonRaw: [0.4, 0.4, 0.5, 0.8, 0.9, 1.4, 2.3, 2.4, 1.5, 0.7, 0.5, 0.9],
  },
  {
    id: 'tour_group',
    get nameTr() {
      return pickLocaleText({ tr: 'Tur grubu', en: 'Tour group' });
    },
    defaultWeight: 12,
    wtpFactor: 0.95,
    paidFactor: 0.9,
    preferredChannelId: 'tour_cruise',
    seasonRaw: [0.2, 0.3, 0.7, 1.3, 1.7, 1.7, 1.5, 1.5, 1.7, 1.3, 0.5, 0.2],
  },
  {
    id: 'corporate_official',
    get nameTr() {
      return pickLocaleText({ tr: 'Kurumsal / resmi', en: 'Corporate / official' });
    },
    defaultWeight: 6,
    wtpFactor: 1.05,
    paidFactor: 0.92,
    preferredChannelId: 'corporate_fleet',
    seasonRaw: [1.0, 1.0, 1.05, 1.05, 1.0, 0.95, 0.8, 0.8, 1.05, 1.1, 1.1, 1.0],
  },
  {
    id: 'student_senior',
    get nameTr() {
      return pickLocaleText({ tr: 'Öğrenci / yaşlı', en: 'Student / senior' });
    },
    defaultWeight: 8,
    wtpFactor: 0.8,
    paidFactor: 0.8,
    preferredChannelId: 'port_box_office',
    seasonRaw: [1.1, 1.1, 1.1, 1.0, 0.9, 0.5, 0.4, 0.4, 1.2, 1.3, 1.2, 1.1],
  },
];

const MONTHS_SHORT_BY_LOCALE: Record<'tr' | 'en' | 'el' | 'fr', readonly string[]> = {
  tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  el: ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'],
  fr: ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'],
};

export const MONTHS_SHORT_TR: readonly string[] = new Proxy(
  MONTHS_SHORT_BY_LOCALE.en as unknown as string[],
  {
    get(_target, prop) {
      const arr = pickLocaleText(MONTHS_SHORT_BY_LOCALE);
      const val = Reflect.get(arr, prop, arr);
      return typeof val === 'function' ? val.bind(arr) : val;
    },
    ownKeys() {
      return Reflect.ownKeys(pickLocaleText(MONTHS_SHORT_BY_LOCALE));
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(pickLocaleText(MONTHS_SHORT_BY_LOCALE), prop);
    },
  }
);

export function defaultSegmentWeights(): Record<SegmentId, number> {
  const out = {} as Record<SegmentId, number>;
  for (const s of SEGMENTS) out[s.id] = s.defaultWeight;
  return out;
}

/** Mevsim eğrisini ortalaması 1 olacak şekilde ölçekler. */
export function seasonIndex(spec: SegmentSpec): number[] {
  const mean = spec.seasonRaw.reduce((a, b) => a + b, 0) / spec.seasonRaw.length;
  return spec.seasonRaw.map((v) => (mean > 0 ? v / mean : 1));
}

/** En yoğun 3 ay (takvim sırasıyla) ve zirve/ortalama oranı. */
export function seasonPeak(spec: SegmentSpec): { monthsTr: string; peakIndex: number } {
  const idx = seasonIndex(spec);
  const top = idx
    .map((v, m) => ({ v, m }))
    .sort((a, b) => b.v - a.v || a.m - b.m)
    .slice(0, 3)
    .sort((a, b) => a.m - b.m);
  return {
    monthsTr: top.map((t) => MONTHS_SHORT_TR[t.m]).join(' · '),
    peakIndex: Math.max(...idx),
  };
}

/** Ağırlıkları 0,1 puan çözünürlükle toplamı tam 100,0 olan paylara çevirir. */
export function normalizeShares(weights: Readonly<Record<string, number>>, ids: readonly string[]): Record<string, number> {
  const w = ids.map((id) => Math.max(0, finiteOr(weights[id], 0)));
  let sum = w.reduce((a, b) => a + b, 0);
  const useEqual = sum <= 0;
  const eff = useEqual ? ids.map(() => 1) : w;
  sum = eff.reduce((a, b) => a + b, 0);
  const exact = eff.map((x) => (x / sum) * 1000);
  const floors = exact.map(Math.floor);
  let left = 1000 - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) floors[order[k].i] += 1;
  const out: Record<string, number> = {};
  ids.forEach((id, i) => {
    out[id] = floors[i] / 10;
  });
  return out;
}

export interface SegmentRow {
  id: SegmentId;
  nameTr: string;
  weight: number;
  sharePct: number;
  passengers: number;
  wtpEur: number;
  paidFareEur: number;
  revenueEur: number;
  preferredChannelId: string;
  peakMonthsTr: string;
  peakIndex: number;
}

export interface SegmentsResult {
  totalPassengers: number;
  avgFareEur: number;
  rows: SegmentRow[];
  sharePctSum: number;
  passengersSum: number;
  revenueSumEur: number;
  /** Gelir ağırlıklı ortalama ödeme istekliliği */
  avgWtpEur: number;
}

export function computeSegments(params: {
  totalAnnualPassengers: number;
  avgFareEur: number;
  weights?: Readonly<Record<string, number>>;
}): SegmentsResult {
  const total = Math.max(0, Math.round(finiteOr(params.totalAnnualPassengers, 0)));
  const fare = Math.max(0, finiteOr(params.avgFareEur, 0));
  const weights = params.weights ?? defaultSegmentWeights();
  const shares = normalizeShares(
    weights,
    SEGMENTS.map((s) => s.id)
  );
  const rows: SegmentRow[] = SEGMENTS.map((s) => {
    const sharePct = shares[s.id];
    const passengers = Math.round((total * sharePct) / 100);
    const paidFareEur = Number((fare * s.paidFactor).toFixed(2));
    const peak = seasonPeak(s);
    return {
      id: s.id,
      nameTr: s.nameTr,
      weight: Math.max(0, finiteOr(weights[s.id], 0)),
      sharePct,
      passengers,
      wtpEur: Number((fare * s.wtpFactor).toFixed(2)),
      paidFareEur,
      revenueEur: Math.round(passengers * paidFareEur),
      preferredChannelId: s.preferredChannelId,
      peakMonthsTr: peak.monthsTr,
      peakIndex: peak.peakIndex,
    };
  });
  const passengersSum = rows.reduce((a, r) => a + r.passengers, 0);
  const revenueSumEur = rows.reduce((a, r) => a + r.revenueEur, 0);
  return {
    totalPassengers: total,
    avgFareEur: fare,
    rows,
    sharePctSum: Number(rows.reduce((a, r) => a + r.sharePct, 0).toFixed(1)),
    passengersSum,
    revenueSumEur,
    avgWtpEur:
      passengersSum > 0 ? rows.reduce((a, r) => a + r.wtpEur * r.passengers, 0) / passengersSum : 0,
  };
}
