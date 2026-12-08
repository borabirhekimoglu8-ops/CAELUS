/**
 * Kampanya simülatörü — saf TypeScript, deterministik.
 *
 * Model (sefer başına):
 *  B  = taban yolcu = kapasite × doluluk
 *  E  = hak sahibi yolcu = B × hedef segment payı
 *  S  = kanibalizasyon = E × indirimi talep eden oran (tipe göre) — zaten yolcu olanların indirime kayması
 *  A  = ek yolcu = E × erişim × ((1 − d)^(−ε) − 1), boş koltuk ile sınırlı
 *  Net gelir etkisi = A·p' − S·(p − p')        (p' = p·(1 − d))
 *  Marj etkisi      = Net gelir etkisi − A·c   (c = ek yolcu başına değişken maliyet)
 *
 * Tip katsayıları (talep eden oran, erişim) CAELUS referans varsayımıdır; ölçülmüş değildir.
 */
import { clamp, finiteOr } from './mathUtil';
import { pickLocaleText } from '../../i18n/activeLocale';

export type CampaignTypeId = 'percent' | 'early' | 'group' | 'student_senior' | 'roundtrip';

export interface CampaignTypeSpec {
  id: CampaignTypeId;
  nameTr: string;
  descriptionTr: string;
  /** Hak sahibi mevcut yolcunun indirimi gerçekten talep eden oranı (0–1). */
  claimRate: number;
  /** Ek talebin ne kadarına bu kampanya ulaşır (0–1). */
  reach: number;
  defaultDiscountPct: number;
  defaultSegmentSharePct: number;
}

export const CAMPAIGN_TYPES: readonly CampaignTypeSpec[] = [
  {
    id: 'percent',
    get nameTr() {
      return pickLocaleText({ tr: 'Yüzde indirim', en: 'Percentage discount' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Seçilen segmentteki herkese aynı yüzde indirim.',
        en: 'Same percentage discount applied to everyone in the selected segment.',
      });
    },
    claimRate: 1,
    reach: 1,
    defaultDiscountPct: 10,
    defaultSegmentSharePct: 100,
  },
  {
    id: 'early',
    get nameTr() {
      return pickLocaleText({ tr: 'Erken rezervasyon', en: 'Early booking' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Seferden önce erken alan yolcuya indirim.',
        en: 'Discount for passengers booking ahead of departure.',
      });
    },
    claimRate: 0.45,
    reach: 0.8,
    defaultDiscountPct: 12,
    defaultSegmentSharePct: 35,
  },
  {
    id: 'group',
    get nameTr() {
      return pickLocaleText({ tr: 'Grup', en: 'Group' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Belirli kişi sayısını aşan gruplara indirim.',
        en: 'Discount for groups exceeding a minimum headcount.',
      });
    },
    claimRate: 0.3,
    reach: 0.9,
    defaultDiscountPct: 15,
    defaultSegmentSharePct: 15,
  },
  {
    id: 'student_senior',
    get nameTr() {
      return pickLocaleText({ tr: 'Öğrenci / yaşlı', en: 'Student / senior' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Belgeli öğrenci ve yaşlı yolcuya indirim.',
        en: 'Discount for eligible students and senior passengers.',
      });
    },
    claimRate: 0.7,
    reach: 0.6,
    defaultDiscountPct: 25,
    defaultSegmentSharePct: 12,
  },
  {
    id: 'roundtrip',
    get nameTr() {
      return pickLocaleText({ tr: 'Gidiş-dönüş', en: 'Round-trip' });
    },
    get descriptionTr() {
      return pickLocaleText({
        tr: 'Gidiş-dönüş birlikte alana indirim.',
        en: 'Discount for passengers booking outbound and return together.',
      });
    },
    claimRate: 0.55,
    reach: 0.7,
    defaultDiscountPct: 10,
    defaultSegmentSharePct: 40,
  },
];

export function getCampaignType(id: CampaignTypeId): CampaignTypeSpec {
  return CAMPAIGN_TYPES.find((t) => t.id === id) ?? CAMPAIGN_TYPES[0];
}

export interface CampaignInput {
  typeId: CampaignTypeId;
  discountPct: number;
  segmentSharePct: number;
  elasticity: number;
  capacity: number;
  baseFareEur: number;
  expectedLoadFactorPct: number;
  /** Ek yolcu başına değişken maliyet (€): ikram, liman yolcu payı vb. */
  variableCostPerPaxEur: number;
}

export interface CampaignResult {
  type: CampaignTypeSpec;
  discountPct: number;
  segmentSharePct: number;
  elasticity: number;
  baselinePax: number;
  eligiblePax: number;
  cannibalPax: number;
  additionalPax: number;
  discountedFareEur: number;
  /** Ek yolcudan gelen brüt gelir */
  gainFromAdditionalEur: number;
  /** Mevcut yolcunun indirime kaymasından kaybedilen gelir */
  lossFromCannibalEur: number;
  netRevenueEffectEur: number;
  variableCostEur: number;
  marginEffectEur: number;
  loadAfterPct: number;
  capacityLimited: boolean;
  losesMoney: boolean;
  /** Marj etkisinin sıfıra döndüğü en yüksek indirim (%), kâr hiç yoksa null */
  breakEvenDiscountPct: number | null;
}

function normalize(input: CampaignInput) {
  const type = getCampaignType(input.typeId);
  return {
    type,
    discountPct: clamp(finiteOr(input.discountPct, 0), 0, 90),
    segmentSharePct: clamp(finiteOr(input.segmentSharePct, 0), 0, 100),
    elasticity: clamp(finiteOr(input.elasticity, 0), 0, 5),
    capacity: Math.max(0, finiteOr(input.capacity, 0)),
    baseFareEur: Math.max(0, finiteOr(input.baseFareEur, 0)),
    loadPct: clamp(finiteOr(input.expectedLoadFactorPct, 0), 0, 100),
    cost: Math.max(0, finiteOr(input.variableCostPerPaxEur, 0)),
  };
}

interface Core {
  baselinePax: number;
  eligiblePax: number;
  cannibalPax: number;
  additionalPax: number;
  discountedFare: number;
  gain: number;
  loss: number;
  net: number;
  varCost: number;
  margin: number;
  capacityLimited: boolean;
}

function core(n: ReturnType<typeof normalize>, discountPct: number): Core {
  const B = n.capacity * (n.loadPct / 100);
  const E = B * (n.segmentSharePct / 100);
  const S = E * n.type.claimRate;
  const d = discountPct / 100;
  const rawA = E * n.type.reach * (Math.pow(1 - d, -n.elasticity) - 1);
  const free = Math.max(0, n.capacity - B);
  const A = Math.min(rawA, free);
  const pNew = n.baseFareEur * (1 - d);
  const gain = A * pNew;
  const loss = S * (n.baseFareEur - pNew);
  const net = gain - loss;
  const varCost = A * n.cost;
  return {
    baselinePax: B,
    eligiblePax: E,
    cannibalPax: S,
    additionalPax: A,
    discountedFare: pNew,
    gain,
    loss,
    net,
    varCost,
    margin: net - varCost,
    capacityLimited: rawA > free + 1e-9,
  };
}

/** Marj etkisi ≥ 0 kalan en yüksek indirim (0,5 puanlık adımla taranır); hiç kâr yoksa null. */
export function breakEvenDiscount(input: CampaignInput): number | null {
  const n = normalize(input);
  if (n.capacity <= 0 || n.baseFareEur <= 0) return null;
  let last: number | null = null;
  for (let d = 0.5; d <= 90 + 1e-9; d += 0.5) {
    if (core(n, d).margin >= -1e-9) last = d;
    else break;
  }
  return last;
}

export function simulateCampaign(input: CampaignInput): CampaignResult {
  const n = normalize(input);
  const c = core(n, n.discountPct);
  return {
    type: n.type,
    discountPct: n.discountPct,
    segmentSharePct: n.segmentSharePct,
    elasticity: n.elasticity,
    baselinePax: c.baselinePax,
    eligiblePax: c.eligiblePax,
    cannibalPax: c.cannibalPax,
    additionalPax: c.additionalPax,
    discountedFareEur: c.discountedFare,
    gainFromAdditionalEur: c.gain,
    lossFromCannibalEur: c.loss,
    netRevenueEffectEur: c.net,
    variableCostEur: c.varCost,
    marginEffectEur: c.margin,
    loadAfterPct: n.capacity > 0 ? ((c.baselinePax + c.additionalPax) / n.capacity) * 100 : 0,
    capacityLimited: c.capacityLimited,
    losesMoney: n.discountPct > 0 && c.margin < -1e-9,
    breakEvenDiscountPct: breakEvenDiscount(input),
  };
}
