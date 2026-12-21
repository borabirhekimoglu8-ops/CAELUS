/**
 * Accuracy loop for the sea twin (Task 13, Track A).
 *
 * Every hour the batch stores each AIS fix inside an area's predict box as an origin. On later runs
 * it looks for a new fix of the same ship inside the area's observe box. When the time between the
 * two fixes is close to a horizon (+1, +6, +24, +48 h), the projection is re-run for exactly that
 * elapsed time and the great-circle miss is stored, next to the miss of the "stays put" baseline.
 * Nothing here is shown as a forecast until its bucket holds enough scored samples.
 */

import { greatCircleNm } from '../voyage/seaRoute';
import { SEA_TWIN_AREAS, isInBox, type SeaTwinAreaId } from './areas';
import { isStationary, projectPosition, type ProjectionContext, type ProjectionMethod, type TwinOrigin } from './project';
import type { QueueState } from './queue';
import type { CongestionState } from './congestion';
import type { WindowsState } from './windows';

export const SEA_TWIN_HORIZONS_H = [1, 6, 24, 48] as const;
export type SeaTwinHorizon = (typeof SEA_TWIN_HORIZONS_H)[number];

/** Scored samples a horizon needs in an area before the UI may show it. */
export const MIN_SAMPLES_TO_SHOW = 50;
/** How long origins wait for a matching fix: the longest horizon plus its tolerance. */
export const ORIGIN_RETENTION_MS = (48 + 4.8 + 0.5) * 3_600_000;
/** Scored samples older than this are dropped. */
export const SAMPLE_RETENTION_MS = 8 * 86_400_000;
/** Most recent samples kept per area x horizon x method bucket. */
export const MAX_SAMPLES_PER_BUCKET = 2000;

/** Allowed gap between the elapsed time and a horizon, in hours. */
export function horizonToleranceH(h: number): number {
  return Math.max(0.25, 0.1 * h);
}

export interface StoredOrigin extends TwinOrigin {
  area: SeaTwinAreaId;
  /** Bit i set: horizon SEA_TWIN_HORIZONS_H[i] already scored. */
  done: number;
  /**
   * Sea-state speed factor per horizon (src/domain/seaTwin/seaSpeed.ts) from the area's forecast at
   * the run that added this origin; null where the forecast did not cover the horizon. Only for
   * ships under way. Used by the challenger only.
   */
  seaF?: Array<number | null>;
}

/** Challenger sample: [scoredAtMs, elapsedH, challengerErrorNm, plainDeadReckoningErrorNm] */
export type ChallengerSample = [number, number, number, number];

/** Projection methods scored next to the shown ones on the same ships, never shown until they win. */
export type ChallengerMethod = 'dead_reckoning_sea';

/** [scoredAtMs, elapsedH, errorNm, baselineErrorNm] */
export type Sample = [number, number, number, number];

export interface SeaTwinState {
  version: 1;
  firstRunAtUtc: string | null;
  lastRunAtUtc: string | null;
  runs: number;
  origins: StoredOrigin[];
  /** key `${area}|${horizon}|${method}` */
  samples: Record<string, Sample[]>;
  /**
   * Every scored sample, also counted into a per-day error histogram. Unlike `samples` (capped at the
   * newest MAX_SAMPLES_PER_BUCKET), this keeps whole days, so a week of accuracy can be reported.
   * It holds counts only, so it is also published and merged back when the private state is lost.
   */
  daily?: DailyHistory;
  /** Strait and anchorage queue (src/domain/seaTwin/queue.ts). */
  queue?: QueueState;
  /** Port congestion forecast (src/domain/seaTwin/congestion.ts). */
  congestion?: CongestionState;
  /** Weather windows (src/domain/seaTwin/windows.ts). */
  windows?: WindowsState;
  /** key `${area}|${horizon}|${challengerMethod}`: paired errors, challenger against plain dead reckoning. */
  challenger?: Record<string, ChallengerSample[]>;
}

export function emptySeaTwinState(): SeaTwinState {
  return { version: 1, firstRunAtUtc: null, lastRunAtUtc: null, runs: 0, origins: [], samples: {}, daily: {} };
}

/**
 * Error histogram bins, in nautical miles: bin 0 holds errors below 0.01 nm, bin k (1..40) holds
 * errors in [0.01·10^((k-1)/8), 0.01·10^(k/8)), and the last bin everything from 1000 nm up.
 * Eight bins per decade: a quantile read from it is within about 15 % of the exact one.
 */
export const HIST_BINS = 42;
const HIST_PER_DECADE = 8;
const HIST_MIN_NM = 0.01;

export function histBin(errorNm: number): number {
  if (!(errorNm >= HIST_MIN_NM)) return 0;
  const k = Math.floor(HIST_PER_DECADE * Math.log10(errorNm / HIST_MIN_NM)) + 1;
  return Math.min(HIST_BINS - 1, Math.max(1, k));
}

/** Lower and upper edge of a bin, in nm. */
export function histBinEdges(bin: number): [number, number] {
  if (bin <= 0) return [0, HIST_MIN_NM];
  const lo = HIST_MIN_NM * 10 ** ((bin - 1) / HIST_PER_DECADE);
  if (bin >= HIST_BINS - 1) return [lo, Infinity];
  return [lo, HIST_MIN_NM * 10 ** (bin / HIST_PER_DECADE)];
}

/** One UTC day of one bucket: sample count and error histograms (model and stays-put baseline). */
export interface DailyCounts {
  n: number;
  err: number[];
  base: number[];
}

/** key `${area}|${horizon}|${method}` -> UTC day `YYYY-MM-DD` -> counts */
export type DailyHistory = Record<string, Record<string, DailyCounts>>;

/** Days of daily history kept. */
export const DAILY_RETENTION_DAYS = 35;

export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function emptyCounts(): DailyCounts {
  return { n: 0, err: new Array<number>(HIST_BINS).fill(0), base: new Array<number>(HIST_BINS).fill(0) };
}

export function addToDaily(daily: DailyHistory, key: string, scoredAtMs: number, errNm: number, baseNm: number): void {
  const day = utcDay(scoredAtMs);
  const c = ((daily[key] ??= {})[day] ??= emptyCounts());
  c.n += 1;
  c.err[histBin(errNm)] += 1;
  c.base[histBin(baseNm)] += 1;
}

/** Quantile read from a histogram: the geometric middle of the bin that holds it. */
export function histQuantile(hist: readonly number[], q: number): number | null {
  const n = hist.reduce((a, b) => a + b, 0);
  if (n === 0) return null;
  const target = q * (n - 1);
  let cum = 0;
  for (let b = 0; b < hist.length; b += 1) {
    cum += hist[b];
    if (cum > target) {
      const [lo, hi] = histBinEdges(b);
      if (lo === 0) return 0;
      if (!Number.isFinite(hi)) return lo;
      return Math.sqrt(lo * hi);
    }
  }
  return null;
}

function validCounts(c: unknown): c is DailyCounts {
  const x = c as DailyCounts;
  return (
    !!x &&
    Number.isInteger(x.n) &&
    x.n >= 0 &&
    Array.isArray(x.err) &&
    Array.isArray(x.base) &&
    x.err.length === HIST_BINS &&
    x.base.length === HIST_BINS &&
    x.err.every((v) => Number.isInteger(v) && v >= 0) &&
    x.base.every((v) => Number.isInteger(v) && v >= 0)
  );
}

/**
 * Merges a published daily history into the state's own. Both grow from the same hourly runs, so for
 * a day held by both the one with more samples is the more complete; days are never added together.
 * Malformed entries are skipped.
 */
export function mergeDaily(into: DailyHistory, from: unknown): number {
  if (!from || typeof from !== 'object') return 0;
  let taken = 0;
  for (const [key, days] of Object.entries(from as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9_]+\|\d+\|[a-z_]+$/.test(key) || !days || typeof days !== 'object') continue;
    for (const [day, c] of Object.entries(days as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !validCounts(c)) continue;
      const mine = into[key]?.[day];
      if (!mine || c.n > mine.n) {
        (into[key] ??= {})[day] = { n: c.n, err: [...c.err], base: [...c.base] };
        taken += 1;
      }
    }
  }
  return taken;
}

export interface Observation extends TwinOrigin {}

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * Scores waiting origins against new fixes. `observations` holds the newest fix per ship seen in
 * any observe box this run. Returns how many samples were added.
 */
export function scoreOrigins(state: SeaTwinState, observations: ReadonlyMap<string, Observation>, nowMs: number, ctx: ProjectionContext): number {
  let added = 0;
  for (const o of state.origins) {
    const obs = observations.get(o.mmsi);
    if (!obs || obs.tMs <= o.tMs) continue;
    const area = SEA_TWIN_AREAS.find((a) => a.id === o.area);
    if (!area || !isInBox(obs.lat, obs.lon, area.observeBox)) continue;
    const elapsedH = (obs.tMs - o.tMs) / 3_600_000;
    SEA_TWIN_HORIZONS_H.forEach((h, i) => {
      if (o.done & (1 << i)) return;
      if (Math.abs(elapsedH - h) > horizonToleranceH(h)) return;
      const p = projectPosition(o, elapsedH, ctx);
      const err = greatCircleNm(p.lat, p.lon, obs.lat, obs.lon);
      const base = greatCircleNm(o.lat, o.lon, obs.lat, obs.lon);
      const key = `${o.area}|${h}|${p.method}`;
      (state.samples[key] ??= []).push([nowMs, round(elapsedH), round(err), round(base)]);
      addToDaily((state.daily ??= {}), key, nowMs, err, base);
      const f = o.seaF?.[i];
      if (p.method === 'dead_reckoning' && typeof f === 'number' && o.sogKn !== null) {
        const q = projectPosition({ ...o, sogKn: o.sogKn * f }, elapsedH, ctx);
        if (q.method === 'dead_reckoning') {
          const cErr = greatCircleNm(q.lat, q.lon, obs.lat, obs.lon);
          (((state.challenger ??= {})[`${o.area}|${h}|dead_reckoning_sea`]) ??= []).push([nowMs, round(elapsedH), round(cErr), round(err)]);
        }
      }
      o.done |= 1 << i;
      added += 1;
    });
  }
  return added;
}

/** Adds this run's fixes inside the predict boxes as new origins (one per ship per area per run). */
export function addOrigins(
  state: SeaTwinState,
  fixes: Iterable<Observation>,
  seaFactors: Partial<Record<SeaTwinAreaId, Array<number | null>>> = {}
): number {
  const seen = new Set(state.origins.map((o) => `${o.mmsi}|${o.tMs}`));
  let added = 0;
  for (const f of fixes) {
    for (const area of SEA_TWIN_AREAS) {
      if (!isInBox(f.lat, f.lon, area.predictBox)) continue;
      const key = `${f.mmsi}|${f.tMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const seaF = seaFactors[area.id];
      const moving = !isStationary(f) && f.cogDeg !== null;
      state.origins.push(seaF && moving && seaF.some((x) => x !== null) ? { ...f, area: area.id, done: 0, seaF: [...seaF] } : { ...f, area: area.id, done: 0 });
      added += 1;
    }
  }
  return added;
}

/** Drops origins that can no longer be scored and samples past retention; caps bucket sizes. */
export function pruneState(state: SeaTwinState, nowMs: number): void {
  const allDone = (1 << SEA_TWIN_HORIZONS_H.length) - 1;
  state.origins = state.origins.filter((o) => o.done !== allDone && nowMs - o.tMs <= ORIGIN_RETENTION_MS);
  for (const key of Object.keys(state.challenger ?? {})) {
    const kept = state.challenger![key].filter((s) => nowMs - s[0] <= SAMPLE_RETENTION_MS);
    state.challenger![key] = kept.length > MAX_SAMPLES_PER_BUCKET ? kept.slice(kept.length - MAX_SAMPLES_PER_BUCKET) : kept;
    if (state.challenger![key].length === 0) delete state.challenger![key];
  }
  for (const key of Object.keys(state.samples)) {
    const kept = state.samples[key].filter((s) => nowMs - s[0] <= SAMPLE_RETENTION_MS);
    state.samples[key] = kept.length > MAX_SAMPLES_PER_BUCKET ? kept.slice(kept.length - MAX_SAMPLES_PER_BUCKET) : kept;
    if (state.samples[key].length === 0) delete state.samples[key];
  }
  const oldestDay = utcDay(nowMs - DAILY_RETENTION_DAYS * 86_400_000);
  for (const [key, days] of Object.entries(state.daily ?? {})) {
    for (const day of Object.keys(days)) if (day < oldestDay) delete days[day];
    if (Object.keys(days).length === 0) delete state.daily![key];
  }
}

export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface AccuracyBucket {
  area: SeaTwinAreaId;
  horizonH: SeaTwinHorizon;
  method: ProjectionMethod | 'all';
  n: number;
  p50Nm: number | null;
  p90Nm: number | null;
  baselineP50Nm: number | null;
  baselineP90Nm: number | null;
  firstScoredAtUtc: string | null;
  lastScoredAtUtc: string | null;
}

/** One UTC day of an area x horizon, all methods together, read from the daily histograms. */
export interface DailyAccuracy {
  area: SeaTwinAreaId;
  horizonH: SeaTwinHorizon;
  day: string;
  n: number;
  p50Nm: number | null;
  p90Nm: number | null;
  baselineP50Nm: number | null;
}

export interface SeaTwinAccuracy {
  generatedAtUtc: string;
  firstRunAtUtc: string | null;
  runs: number;
  minSamplesToShow: number;
  sampleRetentionDays: number;
  buckets: AccuracyBucket[];
  /** Per area, the horizons whose `all` bucket holds at least MIN_SAMPLES_TO_SHOW samples. */
  measuredHorizons: Record<string, number[]>;
  /**
   * Per UTC day, the error of every area x horizon with scored samples, read from histograms
   * (eight bins per decade, so within about 15 % of the exact quantile). Oldest day first.
   */
  daily?: DailyAccuracy[];
  /** UTC days that hold at least one scored sample in any area. */
  daysScored?: number;
  /** Challenger methods scored on the same ships as plain dead reckoning; not shown on the map. */
  challengers?: ChallengerBucket[];
}

export interface ChallengerBucket {
  area: SeaTwinAreaId;
  horizonH: SeaTwinHorizon;
  method: ChallengerMethod;
  n: number;
  p50Nm: number | null;
  p90Nm: number | null;
  /** Plain dead reckoning on the very same ships and fixes. */
  plainP50Nm: number | null;
  plainP90Nm: number | null;
  /** Share of samples where the challenger was closer than plain dead reckoning. */
  closerShare: number | null;
}

export function summarizeChallengers(challenger: Record<string, ChallengerSample[]>): ChallengerBucket[] {
  const out: ChallengerBucket[] = [];
  const r = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
  for (const area of SEA_TWIN_AREAS) {
    for (const h of SEA_TWIN_HORIZONS_H) {
      const s = challenger[`${area.id}|${h}|dead_reckoning_sea`] ?? [];
      if (!s.length) continue;
      const c = s.map((x) => x[2]).sort((a, b) => a - b);
      const p = s.map((x) => x[3]).sort((a, b) => a - b);
      out.push({
        area: area.id,
        horizonH: h,
        method: 'dead_reckoning_sea',
        n: s.length,
        p50Nm: r(quantile(c, 0.5)),
        p90Nm: r(quantile(c, 0.9)),
        plainP50Nm: r(quantile(p, 0.5)),
        plainP90Nm: r(quantile(p, 0.9)),
        closerShare: Math.round((s.filter((x) => x[2] < x[3]).length / s.length) * 1000) / 1000,
      });
    }
  }
  return out;
}

function summarize(area: SeaTwinAreaId, horizonH: SeaTwinHorizon, method: AccuracyBucket['method'], samples: readonly Sample[]): AccuracyBucket {
  const err = samples.map((s) => s[2]).sort((a, b) => a - b);
  const base = samples.map((s) => s[3]).sort((a, b) => a - b);
  const t = samples.map((s) => s[0]);
  const r = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
  return {
    area,
    horizonH,
    method,
    n: samples.length,
    p50Nm: r(quantile(err, 0.5)),
    p90Nm: r(quantile(err, 0.9)),
    baselineP50Nm: r(quantile(base, 0.5)),
    baselineP90Nm: r(quantile(base, 0.9)),
    firstScoredAtUtc: t.length ? new Date(Math.min(...t)).toISOString() : null,
    lastScoredAtUtc: t.length ? new Date(Math.max(...t)).toISOString() : null,
  };
}

/** Public accuracy summary: counts and quantiles only, no per-ship data. */
export function buildAccuracy(state: SeaTwinState, nowMs: number): SeaTwinAccuracy {
  const buckets: AccuracyBucket[] = [];
  const measuredHorizons: Record<string, number[]> = {};
  const methods: ProjectionMethod[] = ['stationary', 'route', 'dead_reckoning'];
  for (const area of SEA_TWIN_AREAS) {
    measuredHorizons[area.id] = [];
    for (const h of SEA_TWIN_HORIZONS_H) {
      const all: Sample[] = [];
      for (const m of methods) {
        const s = state.samples[`${area.id}|${h}|${m}`] ?? [];
        if (s.length) buckets.push(summarize(area.id, h, m, s));
        all.push(...s);
      }
      buckets.push(summarize(area.id, h, 'all', all));
      if (all.length >= MIN_SAMPLES_TO_SHOW) measuredHorizons[area.id].push(h);
    }
  }
  const daily = buildDailyAccuracy(state.daily ?? {});
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    firstRunAtUtc: state.firstRunAtUtc,
    runs: state.runs,
    minSamplesToShow: MIN_SAMPLES_TO_SHOW,
    sampleRetentionDays: SAMPLE_RETENTION_MS / 86_400_000,
    buckets,
    measuredHorizons,
    daily,
    daysScored: new Set(daily.filter((d) => d.n > 0).map((d) => d.day)).size,
    challengers: summarizeChallengers(state.challenger ?? {}),
  };
}

/** Sums the methods of each area x horizon per day and reads the quantiles. */
export function buildDailyAccuracy(history: DailyHistory): DailyAccuracy[] {
  const rows: DailyAccuracy[] = [];
  const r = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  for (const area of SEA_TWIN_AREAS) {
    for (const h of SEA_TWIN_HORIZONS_H) {
      const perDay = new Map<string, DailyCounts>();
      for (const [key, days] of Object.entries(history)) {
        const [a, hh] = key.split('|');
        if (a !== area.id || Number(hh) !== h) continue;
        for (const [day, c] of Object.entries(days)) {
          const sum = perDay.get(day) ?? emptyCounts();
          sum.n += c.n;
          c.err.forEach((v, i) => (sum.err[i] += v));
          c.base.forEach((v, i) => (sum.base[i] += v));
          perDay.set(day, sum);
        }
      }
      for (const [day, c] of perDay) {
        rows.push({
          area: area.id,
          horizonH: h,
          day,
          n: c.n,
          p50Nm: r(histQuantile(c.err, 0.5)),
          p90Nm: r(histQuantile(c.err, 0.9)),
          baselineP50Nm: r(histQuantile(c.base, 0.5)),
        });
      }
    }
  }
  return rows.sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
}

/** One UTC day of one histogram key, read as quantiles. */
export interface DailyRow {
  key: string;
  day: string;
  n: number;
  p50: number | null;
  p90: number | null;
}

/** Every key x day of a daily history, oldest day first. */
export function buildDailyRows(history: DailyHistory): DailyRow[] {
  const rows: DailyRow[] = [];
  const r = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100);
  for (const [key, days] of Object.entries(history)) {
    for (const [day, c] of Object.entries(days)) {
      rows.push({ key, day, n: c.n, p50: r(histQuantile(c.err, 0.5)), p90: r(histQuantile(c.err, 0.9)) });
    }
  }
  return rows.sort((x, y) => (x.day === y.day ? (x.key < y.key ? -1 : 1) : x.day < y.day ? -1 : 1));
}
