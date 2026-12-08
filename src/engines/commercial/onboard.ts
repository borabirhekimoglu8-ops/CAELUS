/**
 * Gemi içi yan gelir (RevPAX) optimizatörü — saf TypeScript, deterministik.
 *
 * Kalemler: duty-free (gümrüksüz satış), kafe/büfe, VIP salon, fast-track (hızlı geçiş).
 *
 *  Brüt yolcu başı gelir   = Penetrasyon × Sepet
 *  Net yolcu başı (RevPAX) = Penetrasyon × Sepet × Brüt marj
 *  Toplam net yan gelir    = RevPAX × Yolcu sayısı
 *
 * Optimizasyon (kalem bağımsız, 1 puan adımlı tarama):
 *  Fiyat değişimi x ∈ [−20 %, +azami artış].
 *  Penetrasyon' = min(Penetrasyon × (1 + x)^(−ε), alan sınırı)      (ε: kalem esnekliği)
 *  Birim maliyet = Sepet × (1 − marj) sabit kalır → net = Penetrasyon' × (Sepet × (1 + x) − maliyet)
 *  Kısıtlar: (1) müşteri memnuniyeti → fiyat artışı tavanı, (2) alan → salon/hat kapasitesi
 *  penetrasyonu sınırlar.
 *
 * Penetrasyon, sepet, marj, esneklik ve alan sınırları CAELUS VARSAYIMIDIR (ölçülmüş satış
 * verisi değildir); kullanıcı kendi verisiyle değiştirmelidir.
 */
import { clamp, finiteOr } from './mathUtil';
import type { SegmentRow } from './segments';
import { pickLocaleText } from '../../i18n/activeLocale';

export type OnboardItemId = 'duty_free' | 'cafe' | 'vip_lounge' | 'fast_track';

export interface OnboardItemSpec {
  id: OnboardItemId;
  nameTr: string;
  /** Alan/kapasite nedeniyle ulaşılabilecek azami penetrasyon (%) — varsayım. */
  maxPenetrationPct: number;
  /** Fiyat esnekliği ε — varsayım. */
  elasticity: number;
  defaults: { penetrationPct: number; basketEur: number; grossMarginPct: number };
}

export const ONBOARD_ASSUMPTION_LABEL_TR = 'Assumption — replace with your own data';
export const ONBOARD_ASSUMPTION_NOTE_TR =
  'Penetration, basket, margin, elasticity, and space limits are CAELUS assumptions, not measured sales data.';
/** Existing ancillary revenue per passenger assumption (€) used in the 6-channel model. */
export const EXISTING_MODEL_ANCILLARY_PER_PAX_EUR = 3.4;

export const ONBOARD_ITEMS: readonly OnboardItemSpec[] = [
  {
    id: 'duty_free',
    get nameTr() {
      return pickLocaleText({ tr: 'Duty-free (gümrüksüz satış)', en: 'Duty-free retail' });
    },
    maxPenetrationPct: 35,
    elasticity: 1.3,
    defaults: { penetrationPct: 18, basketEur: 22, grossMarginPct: 35 },
  },
  {
    id: 'cafe',
    get nameTr() {
      return pickLocaleText({ tr: 'Kafe / büfe', en: 'Cafe / snack bar' });
    },
    maxPenetrationPct: 70,
    elasticity: 0.8,
    defaults: { penetrationPct: 45, basketEur: 6, grossMarginPct: 55 },
  },
  {
    id: 'vip_lounge',
    get nameTr() {
      return pickLocaleText({ tr: 'VIP salon', en: 'VIP lounge' });
    },
    maxPenetrationPct: 5,
    elasticity: 0.5,
    defaults: { penetrationPct: 3, basketEur: 25, grossMarginPct: 70 },
  },
  {
    id: 'fast_track',
    get nameTr() {
      return pickLocaleText({ tr: 'Fast-track (hızlı geçiş)', en: 'Fast-track boarding' });
    },
    maxPenetrationPct: 12,
    elasticity: 0.7,
    defaults: { penetrationPct: 6, basketEur: 8, grossMarginPct: 85 },
  },
];

export interface OnboardAssumption {
  penetrationPct: number;
  basketEur: number;
  grossMarginPct: number;
}

export type OnboardAssumptions = Record<OnboardItemId, OnboardAssumption>;

export function defaultOnboardAssumptions(): OnboardAssumptions {
  const out = {} as OnboardAssumptions;
  for (const it of ONBOARD_ITEMS) out[it.id] = { ...it.defaults };
  return out;
}

/** Segmentin ortalama yolcuya göre yan gelir harcama katsayısı (varsayım; normalize edilir). */
export const SEGMENT_SPEND_FACTOR: Readonly<Record<string, number>> = {
  local_daily: 0.7,
  foreign_tourist: 1.5,
  visa_daytripper: 1.2,
  diaspora: 1.3,
  tour_group: 0.9,
  corporate_official: 1.1,
  student_senior: 0.6,
};

export interface OnboardItemRow {
  id: OnboardItemId;
  nameTr: string;
  penetrationPct: number;
  basketEur: number;
  grossMarginPct: number;
  /** Yolcu başına brüt = pen × sepet */
  grossPerPaxEur: number;
  /** Yolcu başına net = pen × sepet × marj  (RevPAX katkısı) */
  netPerPaxEur: number;
  buyers: number;
  grossTotalEur: number;
  netTotalEur: number;
  sharePct: number;
}

export interface OnboardResult {
  passengers: number;
  rows: OnboardItemRow[];
  grossPerPaxEur: number;
  revPaxEur: number;
  grossTotalEur: number;
  netTotalEur: number;
  /** Mevcut 6 kanal modelindeki yan gelir varsayımına göre fark (net toplam, €) */
  deltaVsExistingEur: number;
}

function sanitize(a: OnboardAssumption): OnboardAssumption {
  return {
    penetrationPct: clamp(finiteOr(a.penetrationPct, 0), 0, 100),
    basketEur: Math.max(0, finiteOr(a.basketEur, 0)),
    grossMarginPct: clamp(finiteOr(a.grossMarginPct, 0), 0, 100),
  };
}

export function computeOnboard(params: {
  passengers: number;
  assumptions?: Partial<Record<OnboardItemId, OnboardAssumption>>;
}): OnboardResult {
  const pax = Math.max(0, Math.round(finiteOr(params.passengers, 0)));
  const rows: OnboardItemRow[] = ONBOARD_ITEMS.map((spec) => {
    const a = sanitize(params.assumptions?.[spec.id] ?? spec.defaults);
    const grossPerPax = (a.penetrationPct / 100) * a.basketEur;
    const netPerPax = grossPerPax * (a.grossMarginPct / 100);
    return {
      id: spec.id,
      nameTr: spec.nameTr,
      penetrationPct: a.penetrationPct,
      basketEur: a.basketEur,
      grossMarginPct: a.grossMarginPct,
      grossPerPaxEur: grossPerPax,
      netPerPaxEur: netPerPax,
      buyers: pax * (a.penetrationPct / 100),
      grossTotalEur: grossPerPax * pax,
      netTotalEur: netPerPax * pax,
      sharePct: 0,
    };
  });
  const revPax = rows.reduce((s, r) => s + r.netPerPaxEur, 0);
  const net = rows.reduce((s, r) => s + r.netTotalEur, 0);
  for (const r of rows) r.sharePct = net > 0 ? (r.netTotalEur / net) * 100 : 0;
  return {
    passengers: pax,
    rows,
    grossPerPaxEur: rows.reduce((s, r) => s + r.grossPerPaxEur, 0),
    revPaxEur: revPax,
    grossTotalEur: rows.reduce((s, r) => s + r.grossTotalEur, 0),
    netTotalEur: net,
    deltaVsExistingEur: net - pax * EXISTING_MODEL_ANCILLARY_PER_PAX_EUR,
  };
}

/* -------------------------------------------------------------------------- */
/*  Segment kırılımı (ortalama korunur)                                       */
/* -------------------------------------------------------------------------- */

export interface OnboardSegmentRow {
  id: string;
  nameTr: string;
  passengers: number;
  sharePct: number;
  /** Normalize harcama katsayısı: Σ pay × katsayı = 1 */
  spendFactor: number;
  revPaxEur: number;
  netTotalEur: number;
  preferredChannelId: string;
}

export function onboardBySegment(
  revPaxEur: number,
  segments: readonly Pick<SegmentRow, 'id' | 'nameTr' | 'passengers' | 'sharePct' | 'preferredChannelId'>[]
): OnboardSegmentRow[] {
  const raw = segments.map((s) => SEGMENT_SPEND_FACTOR[s.id] ?? 1);
  const denom = segments.reduce((a, s, i) => a + (s.sharePct / 100) * raw[i], 0);
  return segments.map((s, i) => {
    const f = denom > 0 ? raw[i] / denom : 1;
    const rp = revPaxEur * f;
    return {
      id: s.id,
      nameTr: s.nameTr,
      passengers: s.passengers,
      sharePct: s.sharePct,
      spendFactor: f,
      revPaxEur: rp,
      netTotalEur: rp * s.passengers,
      preferredChannelId: s.preferredChannelId,
    };
  });
}

/* -------------------------------------------------------------------------- */
/*  Marj maksimizasyonu                                                       */
/* -------------------------------------------------------------------------- */

export interface OptimizeInput {
  assumptions: Partial<Record<OnboardItemId, OnboardAssumption>>;
  /** Müşteri memnuniyeti kısıtı: fiyat artışı tavanı (%) */
  maxPriceRisePct: number;
  passengers: number;
}

export interface OptimizedItem {
  id: OnboardItemId;
  nameTr: string;
  currentNetPerPaxEur: number;
  priceChangePct: number;
  newBasketEur: number;
  newPenetrationPct: number;
  newNetPerPaxEur: number;
  upliftPerPaxEur: number;
  /** Hangi kısıt belirleyici? */
  binding: 'none' | 'satisfaction' | 'space' | 'lower_bound';
  elasticity: number;
  maxPenetrationPct: number;
  unitCostEur: number;
}

export interface OptimizeResult {
  maxPriceRisePct: number;
  items: OptimizedItem[];
  currentRevPaxEur: number;
  optimizedRevPaxEur: number;
  upliftPerPaxEur: number;
  upliftTotalEur: number;
  passengers: number;
}

export const OPT_MIN_CUT_PCT = -20;

export function optimizeOnboard(input: OptimizeInput): OptimizeResult {
  const maxRise = clamp(Math.round(finiteOr(input.maxPriceRisePct, 0)), 0, 50);
  const pax = Math.max(0, Math.round(finiteOr(input.passengers, 0)));
  const items: OptimizedItem[] = ONBOARD_ITEMS.map((spec) => {
    const a = sanitize(input.assumptions[spec.id] ?? spec.defaults);
    const unitCost = a.basketEur * (1 - a.grossMarginPct / 100);
    const cap = Math.max(spec.maxPenetrationPct, a.penetrationPct);
    const evalAt = (x: number) => {
      const f = 1 + x / 100;
      const pen = Math.min(a.penetrationPct * Math.pow(f, -spec.elasticity), cap);
      const net = (pen / 100) * (a.basketEur * f - unitCost);
      return { pen, net };
    };
    const current = evalAt(0);
    let bestX = 0;
    let best = current;
    for (let x = OPT_MIN_CUT_PCT; x <= maxRise; x++) {
      const e = evalAt(x);
      if (e.net > best.net + 1e-12 || (Math.abs(e.net - best.net) <= 1e-12 && Math.abs(x) < Math.abs(bestX))) {
        best = e;
        bestX = x;
      }
    }
    const f = 1 + bestX / 100;
    let binding: OptimizedItem['binding'] = 'none';
    if (bestX === maxRise && maxRise > 0) binding = 'satisfaction';
    else if (bestX === OPT_MIN_CUT_PCT) binding = 'lower_bound';
    else if (best.pen >= cap - 1e-9 && bestX !== 0) binding = 'space';
    return {
      id: spec.id,
      nameTr: spec.nameTr,
      currentNetPerPaxEur: current.net,
      priceChangePct: bestX,
      newBasketEur: a.basketEur * f,
      newPenetrationPct: best.pen,
      newNetPerPaxEur: best.net,
      upliftPerPaxEur: best.net - current.net,
      binding,
      elasticity: spec.elasticity,
      maxPenetrationPct: cap,
      unitCostEur: unitCost,
    };
  });
  const cur = items.reduce((s, i) => s + i.currentNetPerPaxEur, 0);
  const opt = items.reduce((s, i) => s + i.newNetPerPaxEur, 0);
  return {
    maxPriceRisePct: maxRise,
    items,
    currentRevPaxEur: cur,
    optimizedRevPaxEur: opt,
    upliftPerPaxEur: opt - cur,
    upliftTotalEur: (opt - cur) * pax,
    passengers: pax,
  };
}
