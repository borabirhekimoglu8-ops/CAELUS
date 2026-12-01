/**
 * CAELUS OS · Dalga 2 · Modül 7 — Otomatik Laytime & Demurrage (Sürastarya / Despatch) Hesaplayıcı
 *
 * Dakika hassasiyetinde; tüm zamanlar liman yerel duvar saati olarak 'YYYY-MM-DDTHH:mm'
 * biçimindedir ve makine saat diliminden bağımsız (UTC aritmetiğiyle) işlenir. Yaz saati
 * geçişleri modellenmez (çağıran taraf yerel saate normalize eder).
 *
 * Kurallar:
 *   • Laytime başlangıcı:
 *       - GENCON 1994 Kl. 6(c): NOR ≤ 12:00 ⇒ aynı gün 13:00; NOR > 12:00 ⇒ bir sonraki
 *         çalışma günü 06:00. (NOR çalışma dışı günde verilirse sonraki çalışma günü 06:00.)
 *       - turn_time: NOR + N saat;  immediate: NOR anı.
 *   • SHINC: hafta sonu/tatil sayılır. SHEX/FHEX: istisna pencereleri (vars. Cmt 00:00–Pzt 00:00 /
 *     Cum 00:00–Cmt 00:00) ve tatiller sayılmaz. UU (unless used): istisna dönemde fiilen çalışılan
 *     süre sayılır; EIU (even if used): çalışılsa bile sayılmaz.
 *   • WWD (Weather Working Days): hava nedeniyle çalışılamayan süre laytime'dan düşülür.
 *   • BIMCO istisnaları (shifting, grev, arıza …) laytime'ı durdurur.
 *   • "Once on demurrage, always on demurrage": sürastarya başladıktan sonra yalnız
 *     appliesOnDemurrage=true istisnalar düşülür.
 *   • Despatch: WTS (working time saved) = kalan sayılabilir laytime;
 *     ATS (all time saved) = tamamlanmadan varsayımsal laytime bitişine kadar takvim süresi.
 *   • Sürastarya: pro rata (dakika/1440 × oran) veya "per day or part thereof" (tavan gün).
 *   Para hesabı tam sayı kuruş (cent) üzerinden yapılır.
 */

export type LocalDateTime = string;

export interface Interval {
  from: LocalDateTime;
  to: LocalDateTime;
}

export interface WeeklyWindow {
  /** 0 = Pazar … 6 = Cumartesi */
  fromDow: number;
  fromTime: string;
  toDow: number;
  toTime: string;
}

export type LaytimeTerms = 'SHINC' | 'SHEX_UU' | 'SHEX_EIU' | 'FHEX_UU' | 'FHEX_EIU';

export interface LaytimeException extends Interval {
  kind: 'shifting' | 'strike' | 'breakdown_owner' | 'breakdown_charterer' | 'port_closure' | 'other';
  reason: string;
  appliesOnDemurrage?: boolean;
}

export interface LaytimeInput {
  vesselName: string;
  portName: string;
  operation: 'loading' | 'discharging';
  cargoQuantityMt: number;
  allowance: { kind: 'rate'; tonsPerDay: number } | { kind: 'fixed'; hours: number };
  norTendered: LocalDateTime;
  commencement: { kind: 'gencon94' } | { kind: 'turn_time'; hours: number } | { kind: 'immediate' };
  completed: LocalDateTime;
  terms: LaytimeTerms;
  exceptedWindows?: WeeklyWindow[];
  holidays?: string[];
  workedDuringExcepted?: Interval[];
  weatherInterruptions?: Interval[];
  exceptions?: LaytimeException[];
  demurrageRatePerDay: number;
  despatchRatePerDay?: number;
  currency: string;
  demurrageBasis?: 'pro_rata' | 'per_day_or_part_thereof';
  despatchBasis?: 'WTS' | 'ATS';
  onceOnDemurrageAlwaysOnDemurrage?: boolean;
}

export type MinuteStatus =
  | 'notice_time'
  | 'counting'
  | 'excepted_period'
  | 'holiday'
  | 'weather'
  | 'exception'
  | 'demurrage'
  | 'demurrage_excepted';

export interface StatementLine {
  from: LocalDateTime;
  to: LocalDateTime;
  minutes: number;
  status: MinuteStatus;
  noteTr: string;
}

export interface LaytimeResult {
  laytimeCommenced: LocalDateTime;
  laytimeAllowedMinutes: number;
  laytimeUsedMinutes: number;
  laytimeExpired: LocalDateTime | null;
  onDemurrage: boolean;
  demurrageMinutes: number;
  demurrageAmount: number;
  timeSavedMinutes: number;
  despatchAmount: number;
  netAmountDueToOwner: number;
  currency: string;
  statementOfFacts: StatementLine[];
  invoiceTr: string;
  formatted: { allowed: string; used: string; demurrage: string; saved: string };
}

// ───────────────────────── Zaman yardımcıları ─────────────────────────

const LDT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function toMinutes(ldt: LocalDateTime): number {
  const m = ldt.match(LDT);
  if (!m) throw new RangeError(`Geçersiz yerel zaman (YYYY-MM-DDTHH:mm bekleniyor): ${ldt}`);
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const back = new Date(ms);
  if (back.getUTCDate() !== +m[3] || back.getUTCHours() !== +m[4]) throw new RangeError(`Takvimde olmayan zaman: ${ldt}`);
  return ms / 60000;
}

export function fromMinutes(min: number): LocalDateTime {
  return new Date(min * 60000).toISOString().slice(0, 16);
}

function dow(min: number): number {
  return new Date(min * 60000).getUTCDay();
}

function dateKey(min: number): string {
  return fromMinutes(min).slice(0, 10);
}

function hm(t: string): number {
  const m = t.match(/^(\d{2}):(\d{2})$/);
  if (!m) throw new RangeError(`Geçersiz saat: ${t}`);
  return +m[1] * 60 + +m[2];
}

/** Dakika → "G gün SS sa DD dk" */
export function formatDuration(totalMin: number): string {
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  return `${d} gün ${String(h).padStart(2, '0')} sa ${String(m).padStart(2, '0')} dk`;
}

const DEFAULT_WINDOWS: Record<'SHEX' | 'FHEX', WeeklyWindow[]> = {
  SHEX: [{ fromDow: 6, fromTime: '00:00', toDow: 1, toTime: '00:00' }],
  FHEX: [{ fromDow: 5, fromTime: '00:00', toDow: 6, toTime: '00:00' }],
};
const NON_WORKING_DOWS: Record<'SHEX' | 'FHEX' | 'SHINC', number[]> = { SHEX: [6, 0], FHEX: [5], SHINC: [] };

function minuteOfWeek(min: number): number {
  const dayMin = ((min % 1440) + 1440) % 1440;
  return dow(min) * 1440 + dayMin;
}

function inWeeklyWindow(min: number, w: WeeklyWindow): boolean {
  const x = minuteOfWeek(min);
  const a = w.fromDow * 1440 + hm(w.fromTime);
  const b = w.toDow * 1440 + hm(w.toTime);
  return a <= b ? x >= a && x < b : x >= a || x < b; // hafta sonu sarmalı
}

function makeIntervalTest(list: Interval[] | undefined): (min: number) => boolean {
  const iv = (list ?? []).map((i) => [toMinutes(i.from), toMinutes(i.to)] as const);
  for (const [a, b] of iv) if (b < a) throw new RangeError('Aralık bitişi başlangıçtan önce olamaz');
  return (min) => iv.some(([a, b]) => min >= a && min < b);
}

function family(terms: LaytimeTerms): 'SHINC' | 'SHEX' | 'FHEX' {
  return terms === 'SHINC' ? 'SHINC' : terms.startsWith('SHEX') ? 'SHEX' : 'FHEX';
}

function money(minutes: number, ratePerDay: number): number {
  return Math.round((minutes * ratePerDay * 100) / 1440) / 100;
}

// ───────────────────────── Motor ─────────────────────────

export function computeLaytimeCommencement(input: Pick<LaytimeInput, 'norTendered' | 'commencement' | 'terms' | 'holidays'>): number {
  const nor = toMinutes(input.norTendered);
  const c = input.commencement;
  if (c.kind === 'immediate') return nor;
  if (c.kind === 'turn_time') {
    if (!(c.hours >= 0)) throw new RangeError('turn_time saat ≥ 0 olmalı');
    return nor + Math.round(c.hours * 60);
  }
  const fam = family(input.terms);
  const holidays = new Set(input.holidays ?? []);
  const isWorkingDay = (dayStart: number) => !holidays.has(dateKey(dayStart)) && !NON_WORKING_DOWS[fam].includes(dow(dayStart));
  const dayStart = Math.floor(nor / 1440) * 1440;
  const minuteOfDay = nor - dayStart;
  if (isWorkingDay(dayStart) && minuteOfDay <= 12 * 60) return dayStart + 13 * 60;
  let next = dayStart + 1440;
  for (let guard = 0; guard < 30 && !isWorkingDay(next); guard++) next += 1440;
  return next + 6 * 60;
}

export function calculateLaytime(input: LaytimeInput): LaytimeResult {
  if (!(input.cargoQuantityMt > 0)) throw new RangeError('cargoQuantityMt > 0 olmalı');
  if (!(input.demurrageRatePerDay >= 0)) throw new RangeError('demurrageRatePerDay ≥ 0 olmalı');
  const allowed =
    input.allowance.kind === 'rate'
      ? Math.round((input.cargoQuantityMt / input.allowance.tonsPerDay) * 1440)
      : Math.round(input.allowance.hours * 60);
  if (!(allowed > 0)) throw new RangeError('İzin verilen laytime > 0 olmalı');

  const fam = family(input.terms);
  const unlessUsed = input.terms.endsWith('_UU');
  const windows = fam === 'SHINC' ? [] : (input.exceptedWindows ?? DEFAULT_WINDOWS[fam]);
  const holidays = new Set(fam === 'SHINC' ? [] : (input.holidays ?? []));
  const worked = makeIntervalTest(input.workedDuringExcepted);
  const weather = makeIntervalTest(input.weatherInterruptions);
  const exc = (input.exceptions ?? []).map((e) => ({ ...e, a: toMinutes(e.from), b: toMinutes(e.to) }));
  const alwaysOnDem = input.onceOnDemurrageAlwaysOnDemurrage ?? true;

  const nor = toMinutes(input.norTendered);
  const start = computeLaytimeCommencement(input);
  const end = toMinutes(input.completed);
  if (end < nor) throw new RangeError('Tamamlanma NOR öncesi olamaz');

  /** Laytime fazında bir dakikanın sınıfı. */
  const classifyLaytime = (min: number): { status: MinuteStatus; note: string } => {
    const e = exc.find((x) => min >= x.a && min < x.b);
    if (e) return { status: 'exception', note: `İstisna: ${e.reason}` };
    if (weather(min)) return { status: 'weather', note: 'Hava nedeniyle çalışma yok (WWD)' };
    if (holidays.has(dateKey(min))) {
      if (unlessUsed && worked(min)) return { status: 'counting', note: 'Tatilde fiilen çalışıldı (UU)' };
      return { status: 'holiday', note: 'Resmî tatil' };
    }
    if (windows.some((w) => inWeeklyWindow(min, w))) {
      if (unlessUsed && worked(min)) return { status: 'counting', note: 'İstisna döneminde fiilen çalışıldı (UU)' };
      return { status: 'excepted_period', note: `${fam} istisna dönemi` };
    }
    return { status: 'counting', note: 'Laytime işliyor' };
  };
  const classifyDemurrage = (min: number): { status: MinuteStatus; note: string } => {
    if (alwaysOnDem) {
      const e = exc.find((x) => min >= x.a && min < x.b && x.appliesOnDemurrage);
      return e ? { status: 'demurrage_excepted', note: `Sürastaryada geçerli istisna: ${e.reason}` } : { status: 'demurrage', note: 'Sürastarya (once on demurrage, always on demurrage)' };
    }
    const c = classifyLaytime(min);
    return c.status === 'counting' ? { status: 'demurrage', note: 'Sürastarya' } : { status: 'demurrage_excepted', note: c.note };
  };

  const lines: StatementLine[] = [];
  const pushMinute = (min: number, status: MinuteStatus, note: string) => {
    const last = lines[lines.length - 1];
    if (last && last.status === status && last.noteTr === note && toMinutes(last.to) === min) {
      last.to = fromMinutes(min + 1);
      last.minutes++;
    } else lines.push({ from: fromMinutes(min), to: fromMinutes(min + 1), minutes: 1, status, noteTr: note });
  };

  for (let t = nor; t < Math.min(start, end); t++) pushMinute(t, 'notice_time', 'NOR bildirim süresi (laytime başlamadı)');

  let used = 0;
  let expiry: number | null = null;
  let dem = 0;
  for (let t = start; t < end; t++) {
    if (expiry === null) {
      const c = classifyLaytime(t);
      pushMinute(t, c.status, c.note);
      if (c.status === 'counting') {
        used++;
        if (used === allowed) expiry = t + 1;
      }
    } else {
      const c = classifyDemurrage(t);
      pushMinute(t, c.status, c.note);
      if (c.status === 'demurrage') dem++;
    }
  }

  // Despatch
  let saved = 0;
  const despatchBasis = input.despatchBasis ?? 'WTS';
  if (expiry === null) {
    const remaining = allowed - used;
    if (despatchBasis === 'WTS') saved = remaining;
    else {
      let r = remaining;
      let t = Math.max(end, start);
      const guardEnd = t + 366 * 1440;
      while (r > 0 && t < guardEnd) {
        if (classifyLaytime(t).status === 'counting') r--;
        t++;
      }
      saved = t - end;
    }
  }

  const basis = input.demurrageBasis ?? 'pro_rata';
  const demAmount =
    basis === 'pro_rata' ? money(dem, input.demurrageRatePerDay) : Math.ceil(dem / 1440) * input.demurrageRatePerDay;
  const despatchRate = input.despatchRatePerDay ?? input.demurrageRatePerDay / 2;
  const desAmount = money(saved, despatchRate);
  const net = Math.round((demAmount - desAmount) * 100) / 100;

  const fmtMoney = (v: number) => `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${input.currency}`;
  const invoiceTr = [
    `LAYTIME HESAP ÖZETİ — ${input.vesselName} @ ${input.portName} (${input.operation === 'loading' ? 'Yükleme' : 'Tahliye'})`,
    `NOR verildi           : ${input.norTendered}`,
    `Laytime başladı       : ${fromMinutes(start)}`,
    `Tamamlandı            : ${input.completed}`,
    `İzin verilen laytime  : ${formatDuration(allowed)} (${input.terms})`,
    `Kullanılan laytime    : ${formatDuration(used)}`,
    expiry !== null ? `Laytime bitti         : ${fromMinutes(expiry)}` : `Laytime bitmedi — kazanılan süre (${despatchBasis}): ${formatDuration(saved)}`,
    `Sürastarya süresi     : ${formatDuration(dem)} (${basis === 'pro_rata' ? 'pro rata' : 'gün veya kesri'})`,
    `Sürastarya tutarı     : ${fmtMoney(demAmount)} @ ${fmtMoney(input.demurrageRatePerDay)}/gün`,
    `Despatch tutarı       : ${fmtMoney(desAmount)} @ ${fmtMoney(despatchRate)}/gün`,
    `NET ${net >= 0 ? 'ARMATÖRE ÖDENECEK' : 'KİRACIYA ÖDENECEK'}: ${fmtMoney(Math.abs(net))}`,
  ].join('\n');

  return {
    laytimeCommenced: fromMinutes(start),
    laytimeAllowedMinutes: allowed,
    laytimeUsedMinutes: used,
    laytimeExpired: expiry !== null ? fromMinutes(expiry) : null,
    onDemurrage: dem > 0,
    demurrageMinutes: dem,
    demurrageAmount: demAmount,
    timeSavedMinutes: saved,
    despatchAmount: desAmount,
    netAmountDueToOwner: net,
    currency: input.currency,
    statementOfFacts: lines,
    invoiceTr,
    formatted: { allowed: formatDuration(allowed), used: formatDuration(used), demurrage: formatDuration(dem), saved: formatDuration(saved) },
  };
}

/** Tersinir (reversible) laytime: yükleme + tahliye limanları ortak havuzda toplanır. */
export function combineReversible(results: LaytimeResult[], demurrageRatePerDay: number, despatchRatePerDay = demurrageRatePerDay / 2): {
  allowedMinutes: number;
  usedMinutes: number;
  demurrageMinutes: number;
  savedMinutes: number;
  demurrageAmount: number;
  despatchAmount: number;
} {
  const allowedMinutes = results.reduce((s, r) => s + r.laytimeAllowedMinutes, 0);
  const usedMinutes = results.reduce((s, r) => s + r.laytimeUsedMinutes + r.demurrageMinutes, 0);
  const demurrageMinutes = Math.max(0, usedMinutes - allowedMinutes);
  const savedMinutes = Math.max(0, allowedMinutes - usedMinutes);
  return {
    allowedMinutes,
    usedMinutes,
    demurrageMinutes,
    savedMinutes,
    demurrageAmount: money(demurrageMinutes, demurrageRatePerDay),
    despatchAmount: money(savedMinutes, despatchRatePerDay),
  };
}
