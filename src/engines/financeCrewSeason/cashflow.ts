import { isoOfDay } from './dateUtil';
import { seasonIndexAt, type SeasonProfile } from './seasonCurve';
import { pickLocaleText } from '../../i18n/activeLocale';

/**
 * 52 haftalık nakit akışı ve işletme sermayesi şelalesi — saf, deterministik motor.
 *
 * Varsayımlar (hepsi ekranda görünür):
 *  - Pencere: başlangıç gününden 52 × 7 = 364 gün; açılış alacağı yoktur (pencere öncesi satışlar yok sayılır).
 *  - Yıllık kanal geliri, günlük sezon endeksiyle dağıtılır (toplam = yıllık gelir).
 *  - Tahsilat = tahakkuk günü + vade (gün). Pencere sonunu aşan kısım ayrıca raporlanır.
 *  - Yakıt, liman masrafı ve karbon, işletme günü başına öder (yakıt peşin: tahakkuk haftasında).
 */

export const WEEKS = 52;
export const DAYS = WEEKS * 7;

export interface CashChannelInput {
  id: string;
  nameTr: string;
  annualNetEur: number;
  annualGrossEur: number;
}

export interface Guarantee {
  id: string;
  labelTr: string;
  amountEur: number;
  /** 1 tabanlı: bloke başlangıç haftası. */
  startWeek: number;
  durationWeeks: number;
  /** Teminatın nakitten bloke edilen oranı (%): depozito = 100, banka teminat mektubu = marj oranı. */
  blockedPct: number;
}

export type RevenueBasis = 'net' | 'gross';

export interface CashflowInputs {
  startDayNumber: number;
  seasonProfile: SeasonProfile;
  channels: readonly CashChannelInput[];
  revenueBasis: RevenueBasis;
  /** Kanal başına tahsilat vadesi (gün). Eksik kanal 30 gün sayılır. */
  termsDays: Readonly<Record<string, number>>;
  fuelDailyEur: number;
  portDuesDailyEur: number;
  carbonDailyEur: number;
  operatingDaysPerYear: number;
  maintenanceTotalEur: number;
  /** Havuz haftasında toplu ödenen kısım (havuz + klas sörveyi); kalan yıl boyu eşit dağılır. */
  maintenanceLumpEur: number;
  /** 0 = otomatik (en düşük sezon haftası), 1–52 = seçili hafta. */
  dockWeek: number;
  monthlyPayrollEur: number;
  guarantees: readonly Guarantee[];
  openingCashEur: number;
  bufferEur: number;
}

export const DEFAULT_COLLECTION_TERMS_DAYS: Readonly<Record<string, number>> = {
  direct_web: 2,
  b2b_tursab: 30,
  global_ota: 30,
  tour_cruise: 30,
  corporate_fleet: 30,
  port_box_office: 0,
};

export const UNKNOWN_CHANNEL_TERM_DAYS = 30;

export function termsWithOta(otaDays: 15 | 30): Record<string, number> {
  return { ...DEFAULT_COLLECTION_TERMS_DAYS, global_ota: otaDays };
}

export interface WeekRow {
  /** 0 tabanlı */
  index: number;
  startIso: string;
  /** Tahakkuk eden gelir (bilgi; nakit değil). */
  accrualEur: number;
  collectionEur: number;
  guaranteeReleaseEur: number;
  inflowEur: number;
  operatingDays: number;
  fuelEur: number;
  portEur: number;
  carbonEur: number;
  payrollEur: number;
  classEur: number;
  guaranteeBlockEur: number;
  outflowEur: number;
  netEur: number;
  cumulativeEur: number;
  belowBuffer: boolean;
}

export interface ChannelCollectionRow {
  id: string;
  nameTr: string;
  annualBasisEur: number;
  termDays: number;
  collectedInWindowEur: number;
  beyondWindowEur: number;
}

export interface CashflowResult {
  inputs: CashflowInputs;
  weeks: WeekRow[];
  channels: ChannelCollectionRow[];
  dockWeekIndex: number;
  totals: {
    collectionEur: number;
    guaranteeReleaseEur: number;
    fuelEur: number;
    portEur: number;
    carbonEur: number;
    payrollEur: number;
    classEur: number;
    guaranteeBlockEur: number;
    inflowEur: number;
    outflowEur: number;
    netEur: number;
    operatingDays: number;
  };
  closingCashEur: number;
  minCashEur: number;
  minCashWeekIndex: number;
  crunchWeeks: WeekRow[];
  /** max(0, tampon − en düşük nakit) */
  peakFundingNeedEur: number;
  /** max(0, −en düşük nakit) — tampon dikkate alınmadan nakit açığı. */
  peakCashDeficitEur: number;
  /** Teminat iadesi pencere sonunu aşan bloke tutar. */
  guaranteeBlockedBeyondWindowEur: number;
  conservation: {
    accrualTotalEur: number;
    collectedInWindowEur: number;
    beyondWindowEur: number;
    differenceEur: number;
  };
}

const r0 = (n: number): number => Math.round(n);

export function resolveDockWeekIndex(dockWeek: number, weekIdx: readonly number[]): number {
  if (dockWeek >= 1 && dockWeek <= WEEKS) return Math.floor(dockWeek) - 1;
  let best = 0;
  for (let w = 1; w < weekIdx.length; w += 1) if (weekIdx[w] < weekIdx[best]) best = w;
  return best;
}

export function computeCashflow(inp: CashflowInputs): CashflowResult {
  const idx: number[] = [];
  for (let d = 0; d < DAYS; d += 1) idx.push(seasonIndexAt(inp.startDayNumber + d, inp.seasonProfile));
  const sumIdx = idx.reduce((a, b) => a + b, 0);
  const weekIdx: number[] = [];
  for (let w = 0; w < WEEKS; w += 1) {
    let s = 0;
    for (let k = 0; k < 7; k += 1) s += idx[w * 7 + k];
    weekIdx.push(s);
  }

  // --- Gelir tahakkuku ve tahsilat ---
  const collRaw = new Array<number>(WEEKS).fill(0);
  const accrualRaw = new Array<number>(WEEKS).fill(0);
  const channels: ChannelCollectionRow[] = [];
  let accrualTotal = 0;
  let beyondTotal = 0;
  for (const ch of inp.channels) {
    const annual = inp.revenueBasis === 'gross' ? ch.annualGrossEur : ch.annualNetEur;
    const term = inp.termsDays[ch.id] ?? UNKNOWN_CHANNEL_TERM_DAYS;
    let inWindow = 0;
    let beyond = 0;
    for (let d = 0; d < DAYS; d += 1) {
      const amt = (annual * idx[d]) / sumIdx;
      accrualRaw[Math.floor(d / 7)] += amt;
      const w = Math.floor((d + term) / 7);
      if (w < WEEKS) {
        collRaw[w] += amt;
        inWindow += amt;
      } else {
        beyond += amt;
      }
    }
    accrualTotal += inWindow + beyond;
    beyondTotal += beyond;
    channels.push({
      id: ch.id,
      nameTr: ch.nameTr,
      annualBasisEur: annual,
      termDays: term,
      collectedInWindowEur: inWindow,
      beyondWindowEur: beyond,
    });
  }

  // --- Çıkışlar ---
  const dockIdx = resolveDockWeekIndex(inp.dockWeek, weekIdx);
  const lump = Math.min(inp.maintenanceLumpEur, inp.maintenanceTotalEur);
  const evenPart = (inp.maintenanceTotalEur - lump) / WEEKS;

  const blockAt = new Array<number>(WEEKS).fill(0);
  const releaseAt = new Array<number>(WEEKS).fill(0);
  let blockedBeyond = 0;
  for (const g of inp.guarantees) {
    const blocked = (g.amountEur * g.blockedPct) / 100;
    const s = Math.max(1, Math.floor(g.startWeek)) - 1;
    if (s >= WEEKS) continue;
    blockAt[s] += blocked;
    const e = s + Math.max(0, Math.floor(g.durationWeeks));
    if (e < WEEKS) releaseAt[e] += blocked;
    else blockedBeyond += blocked;
  }

  const weeks: WeekRow[] = [];
  let cum = inp.openingCashEur;
  let minCash = Number.POSITIVE_INFINITY;
  let minWeek = 0;
  const totals = {
    collectionEur: 0,
    guaranteeReleaseEur: 0,
    fuelEur: 0,
    portEur: 0,
    carbonEur: 0,
    payrollEur: 0,
    classEur: 0,
    guaranteeBlockEur: 0,
    inflowEur: 0,
    outflowEur: 0,
    netEur: 0,
    operatingDays: 0,
  };
  for (let w = 0; w < WEEKS; w += 1) {
    const opDays = Math.min(7, (inp.operatingDaysPerYear * weekIdx[w]) / sumIdx);
    const collection = r0(collRaw[w]);
    const release = r0(releaseAt[w]);
    const fuel = r0(inp.fuelDailyEur * opDays);
    const port = r0(inp.portDuesDailyEur * opDays);
    const carbon = r0(inp.carbonDailyEur * opDays);
    const payroll = r0((inp.monthlyPayrollEur * 12) / WEEKS);
    const cls = r0(evenPart + (w === dockIdx ? lump : 0));
    const block = r0(blockAt[w]);
    const inflow = collection + release;
    const outflow = fuel + port + carbon + payroll + cls + block;
    const net = inflow - outflow;
    cum += net;
    if (cum < minCash) {
      minCash = cum;
      minWeek = w;
    }
    weeks.push({
      index: w,
      startIso: isoOfDay(inp.startDayNumber + w * 7),
      accrualEur: r0(accrualRaw[w]),
      collectionEur: collection,
      guaranteeReleaseEur: release,
      inflowEur: inflow,
      operatingDays: opDays,
      fuelEur: fuel,
      portEur: port,
      carbonEur: carbon,
      payrollEur: payroll,
      classEur: cls,
      guaranteeBlockEur: block,
      outflowEur: outflow,
      netEur: net,
      cumulativeEur: cum,
      belowBuffer: cum < inp.bufferEur,
    });
    totals.collectionEur += collection;
    totals.guaranteeReleaseEur += release;
    totals.fuelEur += fuel;
    totals.portEur += port;
    totals.carbonEur += carbon;
    totals.payrollEur += payroll;
    totals.classEur += cls;
    totals.guaranteeBlockEur += block;
    totals.inflowEur += inflow;
    totals.outflowEur += outflow;
    totals.netEur += net;
    totals.operatingDays += opDays;
  }

  const collectedInWindow = accrualTotal - beyondTotal;
  return {
    inputs: inp,
    weeks,
    channels,
    dockWeekIndex: dockIdx,
    totals,
    closingCashEur: cum,
    minCashEur: minCash,
    minCashWeekIndex: minWeek,
    crunchWeeks: weeks.filter((x) => x.belowBuffer),
    peakFundingNeedEur: Math.max(0, inp.bufferEur - minCash),
    peakCashDeficitEur: Math.max(0, -minCash),
    guaranteeBlockedBeyondWindowEur: blockedBeyond,
    conservation: {
      accrualTotalEur: accrualTotal,
      collectedInWindowEur: collectedInWindow,
      beyondWindowEur: beyondTotal,
      differenceEur: accrualTotal - collectedInWindow - beyondTotal,
    },
  };
}

export interface OtaComparison {
  t15: CashflowResult;
  t30: CashflowResult;
  /** T+30 zirve fonlama − T+15 zirve fonlama (pozitif = T+30 daha fazla fonlama ister). */
  deltaPeakFundingEur: number;
  deltaMinCashEur: number;
}

export function compareOtaTerms(inp: CashflowInputs): OtaComparison {
  const t15 = computeCashflow({ ...inp, termsDays: { ...inp.termsDays, global_ota: 15 } });
  const t30 = computeCashflow({ ...inp, termsDays: { ...inp.termsDays, global_ota: 30 } });
  return {
    t15,
    t30,
    deltaPeakFundingEur: t30.peakFundingNeedEur - t15.peakFundingNeedEur,
    deltaMinCashEur: t30.minCashEur - t15.minCashEur,
  };
}

/** Kullanıcı tarafından yapılandırılabilir başlangıç nakit kasa parametreleri. */
export const DEFAULT_CASH_ASSUMPTIONS = {
  openingCashEur: 120_000,
  bufferEur: 100_000,
  monthlyPayrollEur: 38_000,
  guarantee: {
    id: 'g1',
    get labelTr() {
      return pickLocaleText({ tr: 'Liman teminat mektubu', en: 'Port guarantee letter' });
    },
    amountEur: 75_000,
    startWeek: 1,
    durationWeeks: 26,
    blockedPct: 100,
  } as Guarantee,
} as const;
