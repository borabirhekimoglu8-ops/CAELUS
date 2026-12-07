/**
 * Laytime / Demurrage / Despatch saf hesap motoru (voyage charter — BIMCO GENCON çerçevesi).
 *
 * - React/DOM yok; `Date.now()` / `Math.random()` yok. Aynı girdi → aynı çıktı.
 * - Tüm saatler zaman dilimi içermeyen yerel ISO ('YYYY-MM-DDTHH:mm') olarak verilir ve
 *   UTC epoch dakikasına çevrilerek hesaplanır; takvim günü (Pazar) UTC tarihinden okunur.
 * - Referans hesaptır: charter-party hükümlerine göre doğrulanmalıdır.
 */

export const LAYTIME_DISCLAIMER_TR =
  'Referans hesap — charter-party hükümlerine göre doğrulanmalı. Hukuki/yönetsel tavsiye değildir.';

export const LAYTIME_ASSUMPTION_TR = 'Varsayım — kendi verinizle değiştirin';

export const MIN_PER_DAY = 1440;
export const DEFAULT_NOTICE_HOURS = 6;
export const MAX_SPAN_DAYS = 3650;

/* -------------------------------------------------------------------------- */
/*  Tipler                                                                    */
/* -------------------------------------------------------------------------- */

/** SHINC: Pazar ve tatil dahil. SHEX: Pazar ve girilen tatiller hariç. */
export type DayBasis = 'SHINC' | 'SHEX';

/**
 * working     : çalışma/yükleme olayı (süre sayılır).
 * bad_weather : kötü hava; yalnızca `weatherWorking` (WWD) açıkken sayılmaz.
 * excluded    : charter-party gereği sayılmayan olay (ör. gemi sorumlu arıza).
 */
export type EventKind = 'working' | 'bad_weather' | 'excluded';

export interface SofEvent {
  id: string;
  labelTr: string;
  startIso: string;
  endIso: string;
  kind: EventKind;
}

export type AllowanceInput =
  | { mode: 'rate'; quantityMt: number; ratePerDayMt: number }
  | { mode: 'fixed_hours'; hours: number };

export type LaytimeStartMode = 'nor_plus_notice' | 'commencement';

export type DespatchMode = 'none' | 'half' | 'custom';

export interface ClaimDeadlineInput {
  /** Son boşaltmadan (işlem bitişinden) sonra talep için tanınan gün. Varsayım. */
  deadlineDays: number;
  /** Bu kadar gün kala uyarı ver. */
  warnDays: number;
  /** Değerlendirme anı (yerel ISO). Saat dışarıdan gelir. */
  evaluationIso: string;
}

export interface LaytimeInput {
  /** Notice of Readiness verildiği an. */
  norIso: string;
  /** Kabul/bildirim süresi (saat); GENCON tarzı 6 saat varsayılan. */
  noticeHours: number;
  startMode: LaytimeStartMode;
  /** startMode = 'commencement' ise yükleme/boşaltma başlangıcı. */
  commencementIso?: string;
  /** İşlemin bittiği an (hortumlar sökülüp belgeler tamam). */
  completionIso: string;
  allowance: AllowanceInput;
  basis: DayBasis;
  /** WWD: kötü hava olayları sayılmaz. */
  weatherWorking: boolean;
  /** SHEX için tatil günleri (YYYY-MM-DD). */
  holidaysIso: readonly string[];
  events: readonly SofEvent[];
  /** "Once on demurrage, always on demurrage". */
  onceOnDemurrage: boolean;
  demurrageRateUsdPerDay: number;
  despatchMode: DespatchMode;
  /** despatchMode = 'custom' için günlük oran. */
  despatchRateUsdPerDay?: number;
  claim?: ClaimDeadlineInput | null;
}

export type ExclusionReason = 'event' | 'weather' | 'sunday' | 'holiday';

export type EventEffect = 'counts' | 'excluded' | 'partial' | 'outside';

export interface EventRow {
  id: string;
  labelTr: string;
  startIso: string;
  endIso: string;
  kind: EventKind;
  /** Olayın laytime penceresi içindeki süresi (dk). */
  overlapMin: number;
  /** Bu olaya atfedilen, gerçekten düşülen süre (dk). */
  excludedMin: number;
  effect: EventEffect;
}

export type InvoiceLineId = 'allowed' | 'used' | 'excluded' | 'demurrage' | 'despatch' | 'net';

export interface InvoiceLine {
  id: InvoiceLineId;
  labelTr: string;
  durationMin: number | null;
  rateUsdPerDay: number | null;
  amountUsd: number | null;
}

export type TimeBarState = 'ok' | 'warning' | 'expired';

export interface TimeBarStatus {
  state: TimeBarState;
  deadlineIso: string;
  evaluationIso: string;
  /** Kalan süre (dk); negatifse geçmiş. */
  remainingMin: number;
  deadlineDays: number;
  warnDays: number;
  messageTr: string;
  assumptionTr: string;
}

export interface LaytimeResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  input: LaytimeInput;

  norMin: number;
  laytimeStartMin: number;
  laytimeStartIso: string;
  completionMin: number;
  /** İzin verilen laytime (dk). */
  allowedMin: number;
  /** Laytime içinde sayılan süre (dk). */
  laytimeUsedMin: number;
  /** Laytime bittikten sonra sayılan (demurrage) süre (dk). */
  demurrageMin: number;
  /** Kullanılmayan (kazanılan) süre (dk) — despatch temeli. */
  savedMin: number;
  /** Düşülen toplam süre (dk). */
  excludedMin: number;
  excludedByReason: Record<ExclusionReason, number>;
  /** "Once on demurrage" nedeniyle düşülmeyen (yok sayılan) dışlama (dk). */
  ignoredExclusionMin: number;
  /** Laytime'ın bittiği an (demurrage başlangıcı); bitmediyse null. */
  expiryIso: string | null;
  /** İşlem başlangıcından bitişine ham süre (dk). */
  grossMin: number;
  /** Sayılan toplam süre = laytimeUsed + demurrage. */
  countedMin: number;

  demurrageRateUsdPerDay: number;
  despatchRateUsdPerDay: number;
  demurrageDays: number;
  despatchDays: number;
  demurrageAmountUsd: number;
  despatchAmountUsd: number;
  /** Çarterer → armatör net tutar (+); despatch ağır basarsa (−). */
  netUsd: number;

  lines: InvoiceLine[];
  eventRows: EventRow[];
  timeBar: TimeBarStatus | null;
}

/* -------------------------------------------------------------------------- */
/*  Zaman yardımcıları                                                        */
/* -------------------------------------------------------------------------- */

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DDTHH:mm' → UTC epoch dakikası; geçersizse NaN. */
export function parseLocalIso(s: string): number {
  const m = ISO_RE.exec(s ?? '');
  if (!m) return Number.NaN;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  if (h > 23 || mi > 59) return Number.NaN;
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return Number.NaN;
  }
  return ms / 60000;
}

/** UTC epoch dakikası → 'YYYY-MM-DDTHH:mm'. */
export function minutesToIso(min: number): string {
  return new Date(min * 60000).toISOString().slice(0, 16);
}

/** 'YYYY-MM-DD' → epoch gün indeksi; geçersizse NaN. */
export function parseIsoDateToDay(s: string): number {
  const m = DATE_RE.exec(s ?? '');
  if (!m) return Number.NaN;
  const min = parseLocalIso(`${s}T00:00`);
  return Number.isFinite(min) ? Math.floor(min / MIN_PER_DAY) : Number.NaN;
}

/** Epoch gün indeksi Pazar mı? (1970-01-01 Perşembe) */
export function isSundayDay(dayIndex: number): boolean {
  return (((dayIndex + 4) % 7) + 7) % 7 === 0;
}

/** Ay/gün/yıl: 'GG.AA.YYYY SS:dd'. */
export function formatIsoTr(iso: string): string {
  const m = ISO_RE.exec(iso ?? '');
  if (!m) return iso || '—';
  return `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}`;
}

const WEEKDAYS_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

export function weekdayTr(iso: string): string {
  const min = parseLocalIso(iso);
  if (!Number.isFinite(min)) return '—';
  const day = Math.floor(min / MIN_PER_DAY);
  return WEEKDAYS_TR[(((day + 4) % 7) + 7) % 7];
}

/** Dakika → "12 gün 12 sa 00 dk". */
export function formatDuration(min: number): string {
  if (!Number.isFinite(min)) return '—';
  const sign = min < 0 ? '−' : '';
  const a = Math.round(Math.abs(min));
  const d = Math.floor(a / MIN_PER_DAY);
  const h = Math.floor((a % MIN_PER_DAY) / 60);
  const m = a % 60;
  return `${sign}${d} gün ${h} sa ${String(m).padStart(2, '0')} dk`;
}

/** Dakika → pro-rata gün (4 hane, tr-TR). */
export function fmtDaysFromMin(min: number): string {
  if (!Number.isFinite(min)) return '—';
  return (min / MIN_PER_DAY).toLocaleString('tr-TR', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
}

/** Tam sayı ya da 2 hane ondalık, tr-TR, "$" son ek: 50.000 $ */
export function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const isInt = Math.abs(n - Math.round(n)) < 0.005;
  const body = Math.abs(n).toLocaleString('tr-TR', {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: isInt ? 0 : 2,
  });
  return `${n < 0 ? '−' : ''}${body} $`;
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;
export const round4 = (n: number): number => Math.round(n * 10000) / 10000;

/* -------------------------------------------------------------------------- */
/*  İzin verilen laytime                                                      */
/* -------------------------------------------------------------------------- */

/** İzin verilen laytime (dakika, en yakın dakikaya yuvarlanır); geçersizse NaN. */
export function allowedLaytimeMin(a: AllowanceInput): number {
  if (a.mode === 'fixed_hours') {
    return Number.isFinite(a.hours) && a.hours >= 0 ? Math.round(a.hours * 60) : Number.NaN;
  }
  if (!(a.ratePerDayMt > 0) || !Number.isFinite(a.quantityMt) || a.quantityMt < 0) return Number.NaN;
  return Math.round((a.quantityMt / a.ratePerDayMt) * MIN_PER_DAY);
}

/* -------------------------------------------------------------------------- */
/*  Ana hesap                                                                 */
/* -------------------------------------------------------------------------- */

const EMPTY_REASONS = (): Record<ExclusionReason, number> => ({
  event: 0,
  weather: 0,
  sunday: 0,
  holiday: 0,
});

function emptyResult(input: LaytimeInput, errors: string[], warnings: string[]): LaytimeResult {
  return {
    valid: false,
    errors,
    warnings,
    input,
    norMin: Number.NaN,
    laytimeStartMin: Number.NaN,
    laytimeStartIso: '',
    completionMin: Number.NaN,
    allowedMin: 0,
    laytimeUsedMin: 0,
    demurrageMin: 0,
    savedMin: 0,
    excludedMin: 0,
    excludedByReason: EMPTY_REASONS(),
    ignoredExclusionMin: 0,
    expiryIso: null,
    grossMin: 0,
    countedMin: 0,
    demurrageRateUsdPerDay: input.demurrageRateUsdPerDay,
    despatchRateUsdPerDay: 0,
    demurrageDays: 0,
    despatchDays: 0,
    demurrageAmountUsd: 0,
    despatchAmountUsd: 0,
    netUsd: 0,
    lines: [],
    eventRows: [],
    timeBar: null,
  };
}

interface Segment {
  a: number;
  b: number;
  /** İlk neden önceliklidir (olay > hava > pazar > tatil). */
  reasons: { reason: ExclusionReason; eventId?: string }[];
}

export function despatchRateOf(input: LaytimeInput): number {
  if (input.despatchMode === 'none') return 0;
  if (input.despatchMode === 'half') return round2(input.demurrageRateUsdPerDay / 2);
  return Number.isFinite(input.despatchRateUsdPerDay ?? Number.NaN)
    ? (input.despatchRateUsdPerDay as number)
    : 0;
}

export function computeLaytime(input: LaytimeInput): LaytimeResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const norMin = parseLocalIso(input.norIso);
  if (!Number.isFinite(norMin)) errors.push('NOR zamanı geçersiz (GG.AA.YYYY SS:dd).');
  const completionMin = parseLocalIso(input.completionIso);
  if (!Number.isFinite(completionMin)) errors.push('İşlem bitiş zamanı geçersiz.');
  if (!(input.noticeHours >= 0) || !Number.isFinite(input.noticeHours)) {
    errors.push('Bildirim süresi 0 veya daha büyük olmalı.');
  }
  let laytimeStartMin = Number.NaN;
  if (input.startMode === 'commencement') {
    laytimeStartMin = parseLocalIso(input.commencementIso ?? '');
    if (!Number.isFinite(laytimeStartMin)) errors.push('İşlem başlangıç zamanı geçersiz.');
  } else if (Number.isFinite(norMin) && Number.isFinite(input.noticeHours)) {
    laytimeStartMin = norMin + Math.round(input.noticeHours * 60);
  }
  const allowedMin = allowedLaytimeMin(input.allowance);
  if (!Number.isFinite(allowedMin)) errors.push('İzin verilen laytime hesaplanamadı (miktar/oran kontrol edin).');
  if (!(input.demurrageRateUsdPerDay >= 0) || !Number.isFinite(input.demurrageRateUsdPerDay)) {
    errors.push('Demurrage günlük oranı 0 veya daha büyük olmalı.');
  }
  if (Number.isFinite(laytimeStartMin) && Number.isFinite(completionMin)) {
    if (completionMin < laytimeStartMin) errors.push('İşlem bitişi laytime başlangıcından önce olamaz.');
    else if ((completionMin - laytimeStartMin) / MIN_PER_DAY > MAX_SPAN_DAYS) {
      errors.push('Süre çok uzun (en fazla 10 yıl).');
    }
  }
  if (errors.length > 0) return emptyResult(input, errors, warnings);

  const start = laytimeStartMin;
  const end = completionMin;

  /* Tatiller */
  const holidayDays = new Set<number>();
  for (const h of input.holidaysIso) {
    const d = parseIsoDateToDay(h);
    if (Number.isFinite(d)) holidayDays.add(d);
    else warnings.push(`Geçersiz tatil tarihi yok sayıldı: ${h || '(boş)'}`);
  }

  /* Olaylar */
  interface ParsedEvent {
    ev: SofEvent;
    a: number;
    b: number;
  }
  const parsed: ParsedEvent[] = [];
  const eventRowsBase: ParsedEvent[] = [];
  for (const ev of input.events) {
    const a = parseLocalIso(ev.startIso);
    const b = parseLocalIso(ev.endIso);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
      warnings.push(`Olay yok sayıldı (zaman geçersiz): ${ev.labelTr}`);
      continue;
    }
    parsed.push({ ev, a, b });
    eventRowsBase.push({ ev, a, b });
  }

  /* Kesim noktaları */
  const cuts = new Set<number>([start, end]);
  for (const p of parsed) {
    if (p.a > start && p.a < end) cuts.add(p.a);
    if (p.b > start && p.b < end) cuts.add(p.b);
  }
  for (let d = Math.floor(start / MIN_PER_DAY) + 1; d * MIN_PER_DAY < end; d += 1) {
    cuts.add(d * MIN_PER_DAY);
  }
  const points = [...cuts].sort((x, y) => x - y);

  const segments: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const reasons: Segment['reasons'] = [];
    for (const p of parsed) {
      if (p.a <= a && p.b >= b && p.ev.kind === 'excluded') {
        reasons.push({ reason: 'event', eventId: p.ev.id });
      }
    }
    if (input.weatherWorking) {
      for (const p of parsed) {
        if (p.a <= a && p.b >= b && p.ev.kind === 'bad_weather') {
          reasons.push({ reason: 'weather', eventId: p.ev.id });
        }
      }
    }
    if (input.basis === 'SHEX') {
      const day = Math.floor(a / MIN_PER_DAY);
      if (isSundayDay(day)) reasons.push({ reason: 'sunday' });
      if (holidayDays.has(day)) reasons.push({ reason: 'holiday' });
    }
    segments.push({ a, b, reasons });
  }

  /* Süpürme */
  let used = 0;
  let dem = 0;
  let excluded = 0;
  let ignored = 0;
  let expiryMin: number | null = null;
  let onDemurrage = false;
  const byReason = EMPTY_REASONS();
  const byEvent = new Map<string, number>();
  if (allowedMin === 0) {
    onDemurrage = true;
    expiryMin = start;
  }
  const attribute = (seg: Segment, len: number) => {
    const first = seg.reasons[0];
    byReason[first.reason] += len;
    if (first.eventId) byEvent.set(first.eventId, (byEvent.get(first.eventId) ?? 0) + len);
  };
  for (const seg of segments) {
    const len = seg.b - seg.a;
    const isExcluded = seg.reasons.length > 0;
    if (!onDemurrage) {
      if (isExcluded) {
        excluded += len;
        attribute(seg, len);
        continue;
      }
      if (used + len < allowedMin) {
        used += len;
      } else {
        const take = allowedMin - used;
        used = allowedMin;
        onDemurrage = true;
        expiryMin = seg.a + take;
        dem += len - take;
      }
    } else if (input.onceOnDemurrage || !isExcluded) {
      dem += len;
      if (isExcluded) ignored += len;
    } else {
      excluded += len;
      attribute(seg, len);
    }
  }

  const savedMin = onDemurrage ? 0 : allowedMin - used;

  /* Para */
  const demurrageRate = input.demurrageRateUsdPerDay;
  const despatchRate = despatchRateOf(input);
  const demurrageDays = dem / MIN_PER_DAY;
  const despatchDays = input.despatchMode === 'none' ? 0 : savedMin / MIN_PER_DAY;
  const demurrageAmount = round2(demurrageDays * demurrageRate);
  const despatchAmount = round2(despatchDays * despatchRate);
  const net = round2(demurrageAmount - despatchAmount);

  /* Olay satırları */
  const eventRows: EventRow[] = eventRowsBase.map(({ ev, a, b }) => {
    const overlap = Math.max(0, Math.min(b, end) - Math.max(a, start));
    const ex = byEvent.get(ev.id) ?? 0;
    let effect: EventEffect;
    if (overlap === 0) effect = 'outside';
    else if (ex === 0) effect = 'counts';
    else if (ex >= overlap) effect = 'excluded';
    else effect = 'partial';
    return {
      id: ev.id,
      labelTr: ev.labelTr,
      startIso: ev.startIso,
      endIso: ev.endIso,
      kind: ev.kind,
      overlapMin: overlap,
      excludedMin: ex,
      effect,
    };
  });

  /* Fatura satırları */
  const lines: InvoiceLine[] = [
    { id: 'allowed', labelTr: 'İzin verilen laytime', durationMin: allowedMin, rateUsdPerDay: null, amountUsd: null },
    { id: 'used', labelTr: 'Kullanılan laytime', durationMin: used, rateUsdPerDay: null, amountUsd: null },
    { id: 'excluded', labelTr: 'Düşülen süre', durationMin: excluded, rateUsdPerDay: null, amountUsd: null },
    {
      id: 'demurrage',
      labelTr: 'Demurrage',
      durationMin: dem,
      rateUsdPerDay: demurrageRate,
      amountUsd: demurrageAmount,
    },
  ];
  if (input.despatchMode !== 'none') {
    lines.push({
      id: 'despatch',
      labelTr: 'Despatch',
      durationMin: savedMin,
      rateUsdPerDay: despatchRate,
      amountUsd: despatchAmount,
    });
  }
  lines.push({ id: 'net', labelTr: 'Net tutar', durationMin: null, rateUsdPerDay: null, amountUsd: net });

  /* Zaman aşımı */
  let timeBar: TimeBarStatus | null = null;
  if (input.claim && input.claim.deadlineDays > 0) {
    const evalMin = parseLocalIso(input.claim.evaluationIso);
    if (Number.isFinite(evalMin)) {
      const deadlineMin = end + Math.round(input.claim.deadlineDays * MIN_PER_DAY);
      const remaining = deadlineMin - evalMin;
      const warn = Math.max(0, input.claim.warnDays);
      const state: TimeBarState =
        remaining < 0 ? 'expired' : remaining <= warn * MIN_PER_DAY ? 'warning' : 'ok';
      const remDays = Math.floor(Math.abs(remaining) / MIN_PER_DAY);
      const messageTr =
        state === 'expired'
          ? `Talep süresi ${remDays} gün önce doldu (${formatIsoTr(minutesToIso(deadlineMin))}).`
          : state === 'warning'
            ? `Talep süresi dolmak üzere: ${remDays} gün kaldı (${formatIsoTr(minutesToIso(deadlineMin))}).`
            : `Talep için ${remDays} gün var (son gün ${formatIsoTr(minutesToIso(deadlineMin))}).`;
      timeBar = {
        state,
        deadlineIso: minutesToIso(deadlineMin),
        evaluationIso: input.claim.evaluationIso,
        remainingMin: remaining,
        deadlineDays: input.claim.deadlineDays,
        warnDays: warn,
        messageTr,
        assumptionTr: `${LAYTIME_ASSUMPTION_TR}: talep süresi, son işlemden sonra ${input.claim.deadlineDays} gün.`,
      };
    } else {
      warnings.push('Zaman aşımı değerlendirme tarihi geçersiz; kontrol yapılmadı.');
    }
  }

  return {
    valid: true,
    errors,
    warnings,
    input,
    norMin,
    laytimeStartMin: start,
    laytimeStartIso: minutesToIso(start),
    completionMin: end,
    allowedMin,
    laytimeUsedMin: used,
    demurrageMin: dem,
    savedMin,
    excludedMin: excluded,
    excludedByReason: byReason,
    ignoredExclusionMin: ignored,
    expiryIso: expiryMin === null ? null : minutesToIso(expiryMin),
    grossMin: end - start,
    countedMin: used + dem,
    demurrageRateUsdPerDay: demurrageRate,
    despatchRateUsdPerDay: despatchRate,
    demurrageDays,
    despatchDays,
    demurrageAmountUsd: demurrageAmount,
    despatchAmountUsd: despatchAmount,
    netUsd: net,
    lines,
    eventRows,
    timeBar,
  };
}

/** Etiketler (UI/PDF ortak). */
export const BASIS_LABEL_TR: Record<DayBasis, string> = {
  SHINC: 'SHINC — Pazar ve tatil dahil',
  SHEX: 'SHEX — Pazar ve tatil hariç',
};

export const EVENT_KIND_LABEL_TR: Record<EventKind, string> = {
  working: 'Çalışma',
  bad_weather: 'Kötü hava',
  excluded: 'Sayılmayan olay',
};

export const EVENT_EFFECT_LABEL_TR: Record<EventEffect, string> = {
  counts: 'Sayılır',
  excluded: 'Sayılmaz',
  partial: 'Kısmen',
  outside: 'Pencere dışı',
};

/* -------------------------------------------------------------------------- */
/*  GENCON 1994 Kl. 6(c), SHEX/FHEX UU-EIU & Tersinir (Reversible) Birleşim   */
/* -------------------------------------------------------------------------- */

export {
  calculateLaytime,
  combineReversible,
  computeLaytimeCommencement,
  fromMinutes as formatGenconLocalMinutes,
  toMinutes as parseGenconLocalMinutes,
  type Interval as GenconInterval,
  type LaytimeException as GenconLaytimeException,
  type LaytimeInput as Gencon94LaytimeInput,
  type LaytimeResult as Gencon94LaytimeResult,
  type LaytimeTerms,
  type MinuteStatus as GenconMinuteStatus,
  type StatementLine as GenconStatementLine,
  type WeeklyWindow as GenconWeeklyWindow,
} from '../../domain/compliance/laytime-demurrage';
