/**
 * Acente / OTA kontenjan tahsisi — saf TypeScript, deterministik.
 *
 * Her kanal için sefer başına:
 *  μ  = kapasite × doluluk × kanal payı          (beklenen talep)
 *  σ  = μ × değişkenlik katsayısı (0,30)
 *  Cu = kanalın bilet başına net geliri           (kontenjan az kalırsa kaybedilen)
 *  Co = (1 − ρ(T)) × ağırlıklı ortalama net gelir (kontenjan boş kalırsa kaybedilen;
 *        ρ(T): serbest bırakılan koltuğun yeniden satılma olasılığı)
 *  Kritik oran = Cu / (Cu + Co)                    (newsvendor)
 *  Önerilen kontenjan = μ + σ·Φ⁻¹(kritik oran)
 * Toplam kontenjan kapasiteyi aşarsa, net geliri yüksek kanaldan başlayarak kapasiteye kadar verilir.
 *
 * Yeniden satış olasılığı, rezervasyon eğrisi ve no-show oranları CAELUS referans varsayımıdır;
 * ölçülmüş değildir.
 */
import { clamp, finiteOr, invNormCdf } from './mathUtil';

export type ReleaseDays = 14 | 7 | 3;

/** Serbest bırakılan koltuğun genel satışta yeniden satılma olasılığı (referans). */
export const RESALE_PROBABILITY: Readonly<Record<ReleaseDays, number>> = { 14: 0.85, 7: 0.65, 3: 0.4 };

/** Seferden T gün önce, nihai talebin ortalama kaçının rezerve edilmiş olduğu (referans eğri). */
export const BOOKED_BY_RELEASE: Readonly<Record<ReleaseDays, number>> = { 14: 0.55, 7: 0.78, 3: 0.92 };

/** Kanalın rezervasyon erkenliği: >1 erken, <1 geç satış (referans). */
export const CHANNEL_EARLINESS: Readonly<Record<string, number>> = {
  direct_web: 1.0,
  b2b_tursab: 1.1,
  global_ota: 0.9,
  tour_cruise: 1.25,
  corporate_fleet: 1.15,
  port_box_office: 0.15,
};

/** Kanal bazında no-show (gelmeme) oranı, % (referans). */
export const CHANNEL_NO_SHOW_PCT: Readonly<Record<string, number>> = {
  direct_web: 3.0,
  b2b_tursab: 5.0,
  global_ota: 6.5,
  tour_cruise: 2.5,
  corporate_fleet: 4.0,
  port_box_office: 1.0,
};

export const ALLOTMENT_DEMAND_CV = 0.3;

export interface AllotmentChannelInput {
  id: string;
  nameTr: string;
  sharePct: number;
  commissionPct: number;
  fareMultiplier: number;
}

export interface AllotmentInput {
  capacity: number;
  expectedLoadFactorPct: number;
  baseFareEur: number;
  channels: readonly AllotmentChannelInput[];
  releaseDays: ReleaseDays;
  /** Kullanıcının elle girdiği kontenjanlar (kanal id → koltuk). Verilmeyen kanal önerilen değeri alır. */
  manualQuota?: Readonly<Record<string, number | undefined>>;
}

export interface AllotmentRow {
  id: string;
  nameTr: string;
  commissionPct: number;
  demandMean: number;
  grossFareEur: number;
  netYieldEur: number;
  resaleProbability: number;
  overageCostEur: number;
  criticalRatio: number;
  /** Newsvendor çıktısı (kapasite kısıtından önce) */
  unconstrainedQuota: number;
  /** Kapasite kısıtı sonrası önerilen kontenjan */
  recommendedQuota: number;
  /** Uygulanan kontenjan (elle girilmişse o) */
  quota: number;
  bookedAtRelease: number;
  released: number;
  finalSold: number;
  noShowPct: number;
  noShowSeats: number;
  commissionEur: number;
}

export interface AllotmentResult {
  capacity: number;
  releaseDays: ReleaseDays;
  weightedNetYieldEur: number;
  rows: AllotmentRow[];
  totalQuota: number;
  totalRecommended: number;
  totalBooked: number;
  totalReleased: number;
  totalNoShowSeats: number;
  violation: boolean;
  overBySeats: number;
}

export function computeAllotment(raw: AllotmentInput): AllotmentResult {
  const C = Math.max(0, Math.floor(finiteOr(raw.capacity, 0)));
  const lf = clamp(finiteOr(raw.expectedLoadFactorPct, 0), 0, 100);
  const fare = Math.max(0, finiteOr(raw.baseFareEur, 0));
  const T = raw.releaseDays === 7 || raw.releaseDays === 3 ? raw.releaseDays : 14;
  const rho = RESALE_PROBABILITY[T];
  const bookedFrac = BOOKED_BY_RELEASE[T];
  const totalDemand = C * (lf / 100);

  const base = raw.channels.map((ch) => {
    const gross = Number((fare * ch.fareMultiplier).toFixed(2));
    const net = Number((gross * (1 - ch.commissionPct / 100)).toFixed(2));
    const mu = totalDemand * (ch.sharePct / 100);
    return { ch, gross, net, mu };
  });
  const shareSum = base.reduce((a, b) => a + b.ch.sharePct, 0);
  const wNet =
    shareSum > 0 ? base.reduce((a, b) => a + b.net * b.ch.sharePct, 0) / shareSum : fare;

  // Newsvendor
  const nv = base.map((b) => {
    const co = (1 - rho) * wNet;
    const cr = b.net + co > 0 ? b.net / (b.net + co) : 0.5;
    const q = Math.max(0, b.mu + ALLOTMENT_DEMAND_CV * b.mu * invNormCdf(cr));
    return { co, cr, q: Math.ceil(q - 1e-9) };
  });

  // Kapasite kısıtı: net geliri yüksek kanaldan başla
  const order = base.map((_, i) => i).sort((a, b) => base[b].net - base[a].net || a - b);
  const rec: number[] = new Array(base.length).fill(0);
  let remaining = C;
  for (const i of order) {
    const give = Math.min(nv[i].q, remaining);
    rec[i] = give;
    remaining -= give;
  }

  const rows: AllotmentRow[] = base.map((b, i) => {
    const manual = raw.manualQuota?.[b.ch.id];
    const quota =
      manual !== undefined && Number.isFinite(manual) ? Math.max(0, Math.round(manual)) : rec[i];
    const earl = CHANNEL_EARLINESS[b.ch.id] ?? 1;
    const bookedAtRelease = Math.min(quota, b.mu * Math.min(1, bookedFrac * earl));
    const released = quota - bookedAtRelease;
    const finalSold = Math.min(quota, b.mu);
    const noShowPct = CHANNEL_NO_SHOW_PCT[b.ch.id] ?? 4;
    return {
      id: b.ch.id,
      nameTr: b.ch.nameTr,
      commissionPct: b.ch.commissionPct,
      demandMean: b.mu,
      grossFareEur: b.gross,
      netYieldEur: b.net,
      resaleProbability: rho,
      overageCostEur: nv[i].co,
      criticalRatio: nv[i].cr,
      unconstrainedQuota: nv[i].q,
      recommendedQuota: rec[i],
      quota,
      bookedAtRelease,
      released,
      finalSold,
      noShowPct,
      noShowSeats: finalSold * (noShowPct / 100),
      commissionEur: finalSold * b.gross * (b.ch.commissionPct / 100),
    };
  });

  const totalQuota = rows.reduce((a, r) => a + r.quota, 0);
  return {
    capacity: C,
    releaseDays: T,
    weightedNetYieldEur: wNet,
    rows,
    totalQuota,
    totalRecommended: rows.reduce((a, r) => a + r.recommendedQuota, 0),
    totalBooked: rows.reduce((a, r) => a + r.bookedAtRelease, 0),
    totalReleased: rows.reduce((a, r) => a + r.released, 0),
    totalNoShowSeats: rows.reduce((a, r) => a + r.noShowSeats, 0),
    violation: totalQuota > C,
    overBySeats: Math.max(0, totalQuota - C),
  };
}
