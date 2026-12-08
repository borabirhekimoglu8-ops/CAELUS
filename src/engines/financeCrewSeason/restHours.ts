/**
 * STCW A-VIII/1 dinlenme saati denetimi — saf fonksiyon.
 *
 * Kurallar (görev başı nöbet tutan ve emniyet/güvenlik/kirliliği önleme görevi olan gemiadamları):
 *  1) Her 24 saatlik dönemde en az 10 saat dinlenme,
 *  2) Her 7 günlük (168 saat) dönemde en az 77 saat dinlenme,
 *  3) Günlük dinlenme en çok 2 periyoda bölünebilir; birinin en az 6 saat olması gerekir,
 *  4) Ardışık dinlenme periyotları arası (çalışma süresi) 14 saati aşamaz.
 * Bayrak devleti idaresinin tanıdığı istisnalar bu denetime dahil değildir.
 */

import { pickLocaleText } from '../../i18n/activeLocale';

export const REST_RULES = {
  minRestIn24h: 10,
  minRestIn7d: 77,
  maxRestPeriodsPerDay: 2,
  minLongestRestPeriod: 6,
  maxIntervalBetweenRests: 14,
} as const;

export const PLAN_HOURS = 168;

/** true = çalışma, false = dinlenme. 168 elemanlı: gün 0 saat 0'dan başlayan 7 gün. */
export type WorkPlan = readonly boolean[];

export type RestRuleId = 'rest24' | 'rest7d' | 'periods' | 'minPeriod' | 'interval14';

export const REST_RULE_LABEL_TR: Record<RestRuleId, string> = {
  get rest24() {
    return pickLocaleText({
      tr: 'Her 24 saatte en az 10 saat dinlenme',
      en: 'At least 10 hours of rest in any 24-hour period',
    });
  },
  get rest7d() {
    return pickLocaleText({
      tr: 'Her 7 günde en az 77 saat dinlenme',
      en: 'At least 77 hours of rest in any 7-day period',
    });
  },
  get periods() {
    return pickLocaleText({
      tr: 'Günlük dinlenme en çok 2 periyot',
      en: 'Daily rest divided into no more than 2 periods',
    });
  },
  get minPeriod() {
    return pickLocaleText({
      tr: 'Dinlenme periyotlarından biri en az 6 saat',
      en: 'At least one rest period of at least 6 hours',
    });
  },
  get interval14() {
    return pickLocaleText({
      tr: 'Dinlenmeler arası en çok 14 saat',
      en: 'Interval between consecutive rest periods ≤ 14 hours',
    });
  },
};

export interface RestViolation {
  rule: RestRuleId;
  ruleTr: string;
  /** Planın başından itibaren saat (0–167). */
  startHour: number;
  day: number;
  measured: number;
  limit: number;
  detailTr: string;
}

export interface RestPeriod {
  startHour: number;
  length: number;
}

export interface DayRestSummary {
  day: number;
  restHours: number;
  periodCount: number;
  longestPeriodHours: number;
  ok: boolean;
}

export interface RestComplianceResult {
  compliant: boolean;
  cyclic: boolean;
  totalRestHours: number;
  totalWorkHours: number;
  /** Planda görülen en kötü 24 saatlik pencerenin dinlenme saati. */
  minRestIn24hWindow: number;
  longestWorkStretchHours: number;
  restPeriods: RestPeriod[];
  days: DayRestSummary[];
  violations: RestViolation[];
}

function runs(plan: WorkPlan, value: boolean, cyclic: boolean): RestPeriod[] {
  const n = plan.length;
  const out: RestPeriod[] = [];
  let i = 0;
  while (i < n) {
    if (plan[i] !== value) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < n && plan[j] === value) j += 1;
    out.push({ startHour: i, length: j - i });
    i = j;
  }
  if (cyclic && out.length > 1 && plan[0] === value && plan[n - 1] === value) {
    const first = out[0];
    const last = out[out.length - 1];
    const merged = { startHour: last.startHour, length: last.length + first.length };
    return [merged, ...out.slice(1, -1)];
  }
  return out;
}

export function checkRestCompliance(
  plan: WorkPlan,
  opts: { cyclic?: boolean } = {}
): RestComplianceResult {
  if (plan.length !== PLAN_HOURS) {
    throw new Error(
      pickLocaleText({
        tr: `Vardiya planı ${PLAN_HOURS} saatlik olmalı (7 gün × 24 saat).`,
        en: `Watch plan must contain ${PLAN_HOURS} hours (7 days × 24 hours).`,
      })
    );
  }
  const cyclic = opts.cyclic ?? false;
  const n = PLAN_HOURS;
  const at = (i: number): boolean => plan[((i % n) + n) % n];
  const violations: RestViolation[] = [];
  const totalWork = plan.filter(Boolean).length;
  const totalRest = n - totalWork;

  // 1) Kayan 24 saatlik pencereler
  const lastStart = cyclic ? n - 1 : n - 24;
  let minRest24 = 24;
  let runStart = -1;
  let runMin = 24;
  const flush = (endExclusive: number): void => {
    if (runStart >= 0) {
      violations.push({
        rule: 'rest24',
        ruleTr: REST_RULE_LABEL_TR.rest24,
        startHour: runStart,
        day: Math.floor(runStart / 24),
        measured: runMin,
        limit: REST_RULES.minRestIn24h,
        detailTr: pickLocaleText({
          tr: `Saat ${runStart}–${endExclusive + 24} arasındaki 24 saatlik pencerelerde dinlenme en az ${runMin} saat (alt sınır ${REST_RULES.minRestIn24h}).`,
          en: `In 24-hour windows between hours ${runStart}–${endExclusive + 24}, minimum rest is ${runMin} h (minimum ${REST_RULES.minRestIn24h} h).`,
        }),
      });
      runStart = -1;
      runMin = 24;
    }
  };
  for (let s = 0; s <= lastStart; s += 1) {
    let work = 0;
    for (let k = 0; k < 24; k += 1) if (at(s + k)) work += 1;
    const rest = 24 - work;
    if (rest < minRest24) minRest24 = rest;
    if (rest < REST_RULES.minRestIn24h) {
      if (runStart < 0) runStart = s;
      if (rest < runMin) runMin = rest;
    } else {
      flush(s - 1);
    }
  }
  flush(lastStart);

  // 2) 7 günlük toplam
  if (totalRest < REST_RULES.minRestIn7d) {
    violations.push({
      rule: 'rest7d',
      ruleTr: REST_RULE_LABEL_TR.rest7d,
      startHour: 0,
      day: 0,
      measured: totalRest,
      limit: REST_RULES.minRestIn7d,
      detailTr: pickLocaleText({
        tr: `7 günde toplam ${totalRest} saat dinlenme (alt sınır ${REST_RULES.minRestIn7d}).`,
        en: `Total 7-day rest is ${totalRest} h (minimum ${REST_RULES.minRestIn7d} h).`,
      }),
    });
  }

  // 3) Günlük dinlenme periyotları
  const restPeriods = runs(plan, false, cyclic);
  const days: DayRestSummary[] = [];
  for (let day = 0; day < 7; day += 1) {
    const lo = day * 24;
    const hi = lo + 24;
    let restHours = 0;
    for (let h = lo; h < hi; h += 1) if (!plan[h]) restHours += 1;
    const touching = restPeriods.filter((p) => {
      for (let k = 0; k < p.length; k += 1) {
        const h = (p.startHour + k) % n;
        if (h >= lo && h < hi) return true;
      }
      return false;
    });
    const longest = touching.reduce((m, p) => Math.max(m, p.length), 0);
    let ok = true;
    if (touching.length > REST_RULES.maxRestPeriodsPerDay) {
      ok = false;
      violations.push({
        rule: 'periods',
        ruleTr: REST_RULE_LABEL_TR.periods,
        startHour: lo,
        day,
        measured: touching.length,
        limit: REST_RULES.maxRestPeriodsPerDay,
        detailTr: pickLocaleText({
          tr: `Gün ${day + 1}: dinlenme ${touching.length} periyoda bölünmüş (en çok ${REST_RULES.maxRestPeriodsPerDay}).`,
          en: `Day ${day + 1}: rest split into ${touching.length} periods (maximum ${REST_RULES.maxRestPeriodsPerDay}).`,
        }),
      });
    }
    if (restHours > 0 && longest < REST_RULES.minLongestRestPeriod) {
      ok = false;
      violations.push({
        rule: 'minPeriod',
        ruleTr: REST_RULE_LABEL_TR.minPeriod,
        startHour: lo,
        day,
        measured: longest,
        limit: REST_RULES.minLongestRestPeriod,
        detailTr: pickLocaleText({
          tr: `Gün ${day + 1}: en uzun dinlenme periyodu ${longest} saat (alt sınır ${REST_RULES.minLongestRestPeriod}).`,
          en: `Day ${day + 1}: longest rest period is ${longest} h (minimum ${REST_RULES.minLongestRestPeriod} h).`,
        }),
      });
    }
    days.push({ day, restHours, periodCount: touching.length, longestPeriodHours: longest, ok });
  }

  // 4) Dinlenmeler arası (çalışma) süresi
  const workRuns = runs(plan, true, cyclic);
  let longestWork = 0;
  for (const w of workRuns) {
    longestWork = Math.max(longestWork, w.length);
    if (w.length > REST_RULES.maxIntervalBetweenRests) {
      violations.push({
        rule: 'interval14',
        ruleTr: REST_RULE_LABEL_TR.interval14,
        startHour: w.startHour,
        day: Math.floor(w.startHour / 24),
        measured: w.length,
        limit: REST_RULES.maxIntervalBetweenRests,
        detailTr: pickLocaleText({
          tr: `Saat ${w.startHour}'den başlayan kesintisiz çalışma ${w.length} saat (üst sınır ${REST_RULES.maxIntervalBetweenRests}).`,
          en: `Continuous work starting at hour ${w.startHour} lasts ${w.length} h (maximum ${REST_RULES.maxIntervalBetweenRests} h).`,
        }),
      });
    }
  }

  // Kural → saat sırası kararlı olsun
  violations.sort((a, b) => a.startHour - b.startHour || a.rule.localeCompare(b.rule));

  return {
    compliant: violations.length === 0,
    cyclic,
    totalRestHours: totalRest,
    totalWorkHours: totalWork,
    minRestIn24hWindow: minRest24,
    longestWorkStretchHours: longestWork,
    restPeriods,
    days,
    violations,
  };
}

/* -------------------------------------------------------------------------- */
/*  Vardiya şablonları                                                        */
/* -------------------------------------------------------------------------- */

export type RestTemplateId = 'on4off8' | 'on6off6' | 'on12off12' | 'day8' | 'long15';

export interface RestTemplate {
  id: RestTemplateId;
  labelTr: string;
  /** Saat başına çalışma mı? (24 saatlik gün deseni, 7 gün tekrarlanır) */
  workHours: readonly number[];
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i);

export const REST_TEMPLATES: readonly RestTemplate[] = [
  {
    id: 'on4off8',
    get labelTr() {
      return pickLocaleText({
        tr: '4 saat nöbet / 8 saat dinlenme (00–04, 12–16)',
        en: '4 h watch / 8 h rest (00–04, 12–16)',
      });
    },
    workHours: [...range(0, 4), ...range(12, 16)],
  },
  {
    id: 'on6off6',
    get labelTr() {
      return pickLocaleText({
        tr: '6 saat nöbet / 6 saat dinlenme',
        en: '6 h watch / 6 h rest',
      });
    },
    workHours: [...range(0, 6), ...range(12, 18)],
  },
  {
    id: 'on12off12',
    get labelTr() {
      return pickLocaleText({
        tr: '12 saat nöbet / 12 saat dinlenme',
        en: '12 h watch / 12 h rest',
      });
    },
    workHours: range(6, 18),
  },
  {
    id: 'day8',
    get labelTr() {
      return pickLocaleText({
        tr: 'Gündüz çalışması (08–16)',
        en: 'Day work (08–16)',
      });
    },
    workHours: range(8, 16),
  },
  {
    id: 'long15',
    get labelTr() {
      return pickLocaleText({
        tr: 'Uzun çalışma (06–21) — ihlal örneği',
        en: 'Extended shift (06–21) — non-compliant case',
      });
    },
    workHours: range(6, 21),
  },
];

export function planFromTemplate(id: RestTemplateId): boolean[] {
  const t = REST_TEMPLATES.find((x) => x.id === id) ?? REST_TEMPLATES[0];
  const set = new Set(t.workHours);
  const plan: boolean[] = [];
  for (let d = 0; d < 7; d += 1) for (let h = 0; h < 24; h += 1) plan.push(set.has(h));
  return plan;
}
