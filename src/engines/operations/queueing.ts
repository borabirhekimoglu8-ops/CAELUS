/**
 * Kuyruk teorisi — M/M/c (Erlang C). Saf, deterministik formüller; DOM/React bağımlılığı yok.
 *
 * Birimler: λ ve μ "kişi / dakika"; süreler dakika.
 *   a   = λ / μ            (sunulan yük, Erlang)
 *   ρ   = a / c            (gişe kullanım oranı)
 *   C   = Erlang C         (bekleme olasılığı)
 *   Wq  = C / (c·μ − λ)    (ortalama bekleme)
 *   P(W > t) = C · exp(−(c·μ − λ) · t)
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export interface MmcResult {
  lambdaPerMin: number;
  muPerMin: number;
  servers: number;
  /** Sunulan yük a = λ/μ (Erlang). */
  offeredLoad: number;
  /** Kullanım oranı ρ = λ / (c·μ). */
  rho: number;
  /** ρ < 1 ise kuyruk kararlıdır; aksi hâlde sınırsız büyür. */
  stable: boolean;
  /** Erlang C: gelen kişinin beklemek zorunda kalma olasılığı (kararsızda 1). */
  pWait: number;
  /** Ortalama kuyruk bekleme süresi, dakika (kararsızda Infinity). */
  wqMin: number;
  /** Ortalama toplam süre (bekleme + hizmet), dakika. */
  wMin: number;
  /** Ortalama kuyruk uzunluğu Lq = λ·Wq. */
  lq: number;
}

/** Erlang B — sayısal olarak kararlı özyineleme. */
export function erlangB(servers: number, offeredLoad: number): number {
  let b = 1;
  for (let k = 1; k <= servers; k++) {
    b = (offeredLoad * b) / (k + offeredLoad * b);
  }
  return b;
}

/** Erlang C (bekleme olasılığı). a ≥ c ise kuyruk kararsızdır → 1. */
export function erlangC(servers: number, offeredLoad: number): number {
  if (servers < 1 || offeredLoad <= 0) return 0;
  if (offeredLoad >= servers) return 1;
  const b = erlangB(servers, offeredLoad);
  const rho = offeredLoad / servers;
  return b / (1 - rho * (1 - b));
}

export function mmcQueue(lambdaPerMin: number, muPerMin: number, servers: number): MmcResult {
  const c = Math.max(1, Math.floor(servers));
  if (!(lambdaPerMin > 0) || !(muPerMin > 0)) {
    return {
      lambdaPerMin: Math.max(0, lambdaPerMin || 0),
      muPerMin: Math.max(0, muPerMin || 0),
      servers: c,
      offeredLoad: 0,
      rho: 0,
      stable: true,
      pWait: 0,
      wqMin: 0,
      wMin: muPerMin > 0 ? 1 / muPerMin : 0,
      lq: 0,
    };
  }
  const a = lambdaPerMin / muPerMin;
  const rho = a / c;
  if (rho >= 1) {
    return {
      lambdaPerMin,
      muPerMin,
      servers: c,
      offeredLoad: a,
      rho,
      stable: false,
      pWait: 1,
      wqMin: Number.POSITIVE_INFINITY,
      wMin: Number.POSITIVE_INFINITY,
      lq: Number.POSITIVE_INFINITY,
    };
  }
  const C = erlangC(c, a);
  const wq = C / (c * muPerMin - lambdaPerMin);
  return {
    lambdaPerMin,
    muPerMin,
    servers: c,
    offeredLoad: a,
    rho,
    stable: true,
    pWait: C,
    wqMin: wq,
    wMin: wq + 1 / muPerMin,
    lq: lambdaPerMin * wq,
  };
}

/** P(bekleme > t dk). Kararsız kuyrukta 1. */
export function probWaitExceeds(q: MmcResult, targetMin: number): number {
  if (!q.stable) return 1;
  if (q.lambdaPerMin <= 0) return 0;
  return q.pWait * Math.exp(-(q.servers * q.muPerMin - q.lambdaPerMin) * Math.max(0, targetMin));
}

/**
 * Hedef bekleme için gereken en az gişe sayısı:
 * P(bekleme > hedef) ≤ maxExceedProb koşulunu sağlayan en küçük c.
 */
export function recommendServers(
  lambdaPerMin: number,
  muPerMin: number,
  targetWaitMin: number,
  maxExceedProb: number,
  maxServers = 200
): number {
  if (!(lambdaPerMin > 0) || !(muPerMin > 0)) return 1;
  const a = lambdaPerMin / muPerMin;
  for (let c = Math.max(1, Math.floor(a) + 1); c <= maxServers; c++) {
    const q = mmcQueue(lambdaPerMin, muPerMin, c);
    if (q.stable && probWaitExceeds(q, targetWaitMin) <= maxExceedProb) return c;
  }
  return maxServers;
}

/**
 * Kararsız (ρ ≥ 1) durumda dürüst tahmin: akışkan (fluid) model.
 * Pencere boyunca biriken kuyruk (λ − c·μ)·T; pencere bittikten sonra c·μ hızıyla erir.
 */
export function fluidBacklog(
  lambdaPerMin: number,
  muPerMin: number,
  servers: number,
  windowMin: number
): { backlogPersons: number; clearAfterWindowMin: number } {
  const cap = servers * muPerMin;
  const backlog = Math.max(0, (lambdaPerMin - cap) * windowMin);
  return { backlogPersons: backlog, clearAfterWindowMin: cap > 0 ? backlog / cap : Number.POSITIVE_INFINITY };
}

/* -------------------------------------------------------------------------- */
/*  Pasaport + Kapıda Vize yolcu akışı                                        */
/* -------------------------------------------------------------------------- */

export interface PassengerQueueInput {
  /** İndiren yolcu sayısı = paxCapacity × doluluk. */
  paxDisembarking: number;
  /** İndirme penceresi (dk). Varışlar bu pencereye eşit dağılır. */
  windowMin: number;
  passportServiceSec: number;
  /** Schengen kapısı için kişi başı ek kontrol süresi (sn); schengenGate=false ise 0 uygulanır. */
  schengenGate: boolean;
  schengenExtraSec: number;
  /** Kapıda vize gerektiren yolcu payı (%). */
  visaSharePct: number;
  visaServiceSec: number;
  passportDesks: number;
  visaDesks: number;
  targetWaitMin: number;
  /** P(bekleme > hedef) için kabul edilen üst sınır (0–1). */
  maxExceedProb: number;
}

export interface StationResult {
  idKey: 'passport' | 'visa';
  labelTr: string;
  active: boolean;
  lambdaPerMin: number;
  serviceSec: number;
  mmc: MmcResult;
  pExceedTarget: number;
  recommendedDesks: number;
  /** Kararsızda: pencere sonunda biriken kişi sayısı ve boşalma süresi. */
  backlogPersons: number;
  clearAfterWindowMin: number;
}

export interface PassengerQueueResult {
  arrivalRatePerMin: number;
  passport: StationResult;
  visa: StationResult;
  anyUnstable: boolean;
  /** Dönüş süresine eklenen kuyruk gecikmesi (dk). */
  queueDelayMin: number;
  /** Gecikmenin hesaplandığı yöntem. */
  delayBasisTr: string;
}

export function computePassengerQueue(input: PassengerQueueInput): PassengerQueueResult {
  const window = Math.max(1, input.windowMin);
  const lambda = Math.max(0, input.paxDisembarking) / window;
  const visaShare = Math.max(0, Math.min(100, input.visaSharePct)) / 100;

  const passportSec =
    Math.max(1, input.passportServiceSec) + (input.schengenGate ? Math.max(0, input.schengenExtraSec) : 0);
  const lambdaPass = lambda;
  const lambdaVisa = lambda * visaShare;

  const build = (
    idKey: 'passport' | 'visa',
    labelTr: string,
    lam: number,
    serviceSec: number,
    desks: number
  ): StationResult => {
    const mu = 60 / Math.max(1, serviceSec);
    const mmc = mmcQueue(lam, mu, desks);
    const fl = mmc.stable
      ? { backlogPersons: 0, clearAfterWindowMin: 0 }
      : fluidBacklog(lam, mu, mmc.servers, window);
    return {
      idKey,
      labelTr,
      active: lam > 0,
      lambdaPerMin: lam,
      serviceSec,
      mmc,
      pExceedTarget: probWaitExceeds(mmc, input.targetWaitMin),
      recommendedDesks: recommendServers(lam, mu, input.targetWaitMin, input.maxExceedProb),
      backlogPersons: fl.backlogPersons,
      clearAfterWindowMin: fl.clearAfterWindowMin,
    };
  };

  const passport = build(
    'passport',
    pickLocaleText({ tr: 'Pasaport kontrolü', en: 'Passport control' }),
    lambdaPass,
    passportSec,
    input.passportDesks
  );
  const visa = build(
    'visa',
    pickLocaleText({ tr: 'Kapıda vize', en: 'Visa on arrival' }),
    lambdaVisa,
    input.visaServiceSec,
    input.visaDesks
  );

  const delayOf = (s: StationResult): number =>
    !s.active ? 0 : s.mmc.stable ? s.mmc.wqMin : s.clearAfterWindowMin;

  // Expected delay: passport delay + (visa share × visa delay)
  const queueDelayMin = delayOf(passport) + visaShare * delayOf(visa);
  const anyUnstable = (passport.active && !passport.mmc.stable) || (visa.active && !visa.mmc.stable);
  return {
    arrivalRatePerMin: lambda,
    passport,
    visa,
    anyUnstable,
    queueDelayMin,
    delayBasisTr: anyUnstable
      ? pickLocaleText({
          tr: 'Kuyruk kararsız (ρ ≥ 1): ortalama bekleme tanımsız; birikme (akışkan model) ile boşalma süresi kullanıldı.',
          en: 'Queue unstable (ρ ≥ 1): mean wait undefined; fluid-model backlog clearance time used.',
        })
      : pickLocaleText({
          tr: 'Kuyruk kararlı (ρ < 1): Erlang C ortalama bekleme süresi (Wq) kullanıldı.',
          en: 'Queue stable (ρ < 1): Erlang C mean wait time (Wq) used.',
        }),
  };
}
