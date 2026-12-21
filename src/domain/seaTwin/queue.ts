/**
 * Strait and anchorage queue for the sea twin (Task 13, Track A3).
 *
 * Every hourly batch run counts the ships waiting inside each area's predict box: at anchor (AIS
 * navigational status 1), or slower than 0.5 kn without reporting "moored" (status 5, at a berth).
 * Only fixes at most QUEUE_FIX_MAX_AGE_MS old count, so a ship that left hours ago is not counted.
 *
 * Two things are forecast, and both are scored against what then happened:
 * - Queue length in +1, +6 and +24 h, by two methods: `persistence` (the queue stays as it is now)
 *   and `daily_cycle` (the queue is what it was 24 h before the target time). The UI may only show a
 *   method and horizon once QUEUE_MIN_SAMPLES_TO_SHOW scored samples hold its error band.
 * - Waiting time of a ship that has just joined the queue: the median of the waits completed in that
 *   area over the last 7 days. A wait counts only when the ship was seen under way in the area before
 *   it stopped (so its start is known) and is seen under way again (so its end is known).
 *
 * The private part (`waiting`, `lastMoving`, `waitPending`) holds MMSIs and stays in the Actions
 * cache. The summary (`buildQueueSummary`) and the daily histograms hold counts and hours only.
 */

import { SEA_TWIN_AREAS, isInBox, type SeaTwinAreaId } from './areas';
import { addToDaily, buildDailyRows, quantile, type DailyHistory } from './accuracy';
import type { TwinOrigin } from './project';

export const QUEUE_HORIZONS_H = [1, 6, 24] as const;
export type QueueHorizon = (typeof QUEUE_HORIZONS_H)[number];
export type QueueMethod = 'persistence' | 'daily_cycle';
export const QUEUE_METHODS: readonly QueueMethod[] = ['persistence', 'daily_cycle'];

/** A fix older than this at run time does not count toward the queue. */
export const QUEUE_FIX_MAX_AGE_MS = 2 * 3_600_000;
/** A count prediction is scored by the run closest to its target time, within this tolerance. */
export const QUEUE_SCORE_TOLERANCE_MS = 0.5 * 3_600_000;
/** Scored samples a queue horizon x method needs in an area before the UI may show it. */
export const QUEUE_MIN_SAMPLES_TO_SHOW = 24;
/** Completed waits an area needs before a waiting time is forecast at all. */
export const WAIT_MIN_COMPLETED = 10;
/** A ship's arrival is known only when it was seen under way this long before it stopped. */
export const WAIT_ARRIVAL_WINDOW_MS = 3 * 3_600_000;
/** A waiting ship not seen for this long is dropped: its end is unknown. */
export const WAIT_LOST_AFTER_MS = 12 * 3_600_000;
/** Longest wait recorded; anything longer is a ship laid up, not queueing. */
export const WAIT_MAX_H = 14 * 24;
const SERIES_RETENTION_MS = 8 * 86_400_000;
const SAMPLE_RETENTION_MS = 8 * 86_400_000;
const WAIT_DONE_RETENTION_MS = 30 * 86_400_000;
const WAIT_BASIS_MS = 7 * 86_400_000;

/** [madeAtMs, targetMs, predicted] */
type PendingCount = [number, number, number];

export interface QueueState {
  version: 1;
  /** Per area, one [runMs, count] per run, oldest first. */
  series: Partial<Record<SeaTwinAreaId, Array<[number, number]>>>;
  /** key `${area}|${horizon}|${method}` */
  pending: Record<string, PendingCount[]>;
  /** key `${area}|${horizon}|${method}`: [scoredAtMs, absoluteErrorShips] */
  samples: Record<string, Array<[number, number]>>;
  /** Private: per area, ships waiting now, mmsi -> [firstQueuedFixMs, lastQueuedFixMs, arrivalKnown 0|1]. */
  waiting: Partial<Record<SeaTwinAreaId, Record<string, [number, number, number]>>>;
  /** Private: mmsi -> last fix under way inside a predict box, epoch ms. */
  lastMoving: Record<string, number>;
  /** Per area, completed waits: [endedAtMs, hours]. */
  waitDone: Partial<Record<SeaTwinAreaId, Array<[number, number]>>>;
  /** Private: per area, mmsi -> predicted wait in hours, made when the ship joined the queue. */
  waitPending: Partial<Record<SeaTwinAreaId, Record<string, number>>>;
  /** Per area, scored wait predictions: [scoredAtMs, absoluteErrorHours]. */
  waitSamples: Partial<Record<SeaTwinAreaId, Array<[number, number]>>>;
  /** Daily histograms, key `${area}|${horizon}|${method}` (horizon 0 and method `wait` for waits). */
  daily: DailyHistory;
}

export function emptyQueueState(): QueueState {
  return { version: 1, series: {}, pending: {}, samples: {}, waiting: {}, lastMoving: {}, waitDone: {}, waitPending: {}, waitSamples: {}, daily: {} };
}

/** Waiting: at anchor, or slower than 0.5 kn and not moored at a berth. A ship with no speed is not counted. */
export function isQueued(o: Pick<TwinOrigin, 'navStatus' | 'sogKn'>): boolean {
  if (o.navStatus === 1) return true;
  if (o.navStatus === 5) return false;
  return o.sogKn !== null && o.sogKn < 0.5;
}

function isUnderWay(o: Pick<TwinOrigin, 'navStatus' | 'sogKn'>): boolean {
  if (o.navStatus === 1 || o.navStatus === 5) return false;
  return o.sogKn !== null && o.sogKn >= 2;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Value of a series nearest to `atMs`, if one lies within the scoring tolerance. */
export function seriesValueAt(series: ReadonlyArray<readonly [number, number]> | undefined, atMs: number): number | null {
  let best: readonly [number, number] | null = null;
  for (const p of series ?? []) {
    if (Math.abs(p[0] - atMs) > QUEUE_SCORE_TOLERANCE_MS) continue;
    if (!best || Math.abs(p[0] - atMs) < Math.abs(best[0] - atMs)) best = p;
  }
  return best ? best[1] : null;
}

export function predictQueue(series: ReadonlyArray<readonly [number, number]>, nowMs: number, horizonH: number, method: QueueMethod): number | null {
  if (method === 'persistence') {
    const last = series[series.length - 1];
    return last && last[0] === nowMs ? last[1] : null;
  }
  return seriesValueAt(series, nowMs + horizonH * 3_600_000 - 86_400_000);
}

function medianWait(done: ReadonlyArray<readonly [number, number]> | undefined, nowMs: number): number | null {
  const recent = (done ?? []).filter((d) => nowMs - d[0] <= WAIT_BASIS_MS).map((d) => d[1]).sort((a, b) => a - b);
  return recent.length >= WAIT_MIN_COMPLETED ? quantile(recent, 0.5) : null;
}

export interface QueueRunResult {
  counts: Partial<Record<SeaTwinAreaId, number>>;
  scoredCounts: number;
  completedWaits: number;
  scoredWaits: number;
}

/**
 * One hourly run. `observations` is the newest fix per ship from this run (any area). Updates the
 * state in place.
 */
export function runQueue(state: QueueState, observations: Iterable<TwinOrigin>, nowMs: number): QueueRunResult {
  const fixes = [...observations].filter((o) => nowMs - o.tMs <= QUEUE_FIX_MAX_AGE_MS && o.tMs <= nowMs + 60_000);
  const result: QueueRunResult = { counts: {}, scoredCounts: 0, completedWaits: 0, scoredWaits: 0 };

  for (const area of SEA_TWIN_AREAS) {
    const inArea = fixes.filter((f) => isInBox(f.lat, f.lon, area.predictBox));
    const queued = inArea.filter(isQueued);
    const count = queued.length;
    result.counts[area.id] = count;
    const series = (state.series[area.id] ??= []);
    series.push([nowMs, count]);

    // Score count predictions whose target is this run.
    for (const h of QUEUE_HORIZONS_H) {
      for (const m of QUEUE_METHODS) {
        const key = `${area.id}|${h}|${m}`;
        const pend = state.pending[key] ?? [];
        const keep: PendingCount[] = [];
        for (const p of pend) {
          if (Math.abs(nowMs - p[1]) <= QUEUE_SCORE_TOLERANCE_MS) {
            const err = Math.abs(p[2] - count);
            (state.samples[key] ??= []).push([nowMs, err]);
            addToDaily(state.daily, key, nowMs, err, err);
            result.scoredCounts += 1;
          } else if (nowMs < p[1]) {
            keep.push(p);
          }
        }
        if (keep.length) state.pending[key] = keep;
        else delete state.pending[key];
        const predicted = predictQueue(series, nowMs, h, m);
        if (predicted !== null) (state.pending[key] ??= []).push([nowMs, nowMs + h * 3_600_000, predicted]);
      }
    }

    // Waiting times.
    const waiting = (state.waiting[area.id] ??= {});
    const waitPending = (state.waitPending[area.id] ??= {});
    const done = (state.waitDone[area.id] ??= []);
    const forecast = medianWait(done, nowMs);
    for (const f of inArea) {
      const w = waiting[f.mmsi];
      if (isQueued(f)) {
        if (w) {
          w[1] = Math.max(w[1], f.tMs);
        } else {
          const moving = state.lastMoving[f.mmsi];
          const arrivalKnown = moving !== undefined && f.tMs - moving <= WAIT_ARRIVAL_WINDOW_MS && f.tMs >= moving ? 1 : 0;
          waiting[f.mmsi] = [f.tMs, f.tMs, arrivalKnown];
          if (arrivalKnown && forecast !== null) waitPending[f.mmsi] = round2(forecast);
        }
      } else if (isUnderWay(f)) {
        state.lastMoving[f.mmsi] = f.tMs;
        if (w) {
          const hours = (f.tMs - w[0]) / 3_600_000;
          if (w[2] === 1 && hours > 0 && hours <= WAIT_MAX_H) {
            done.push([f.tMs, round2(hours)]);
            addToDaily(state.daily, `${area.id}|0|wait`, f.tMs, hours, hours);
            result.completedWaits += 1;
            const predicted = waitPending[f.mmsi];
            if (predicted !== undefined) {
              const err = Math.abs(predicted - hours);
              (state.waitSamples[area.id] ??= []).push([nowMs, round2(err)]);
              addToDaily(state.daily, `${area.id}|0|wait_forecast`, nowMs, err, err);
              result.scoredWaits += 1;
            }
          }
          delete waiting[f.mmsi];
          delete waitPending[f.mmsi];
        }
      }
    }
    for (const [mmsi, w] of Object.entries(waiting)) {
      if (nowMs - w[1] > WAIT_LOST_AFTER_MS) {
        delete waiting[mmsi];
        delete waitPending[mmsi];
      }
    }
  }
  pruneQueue(state, nowMs);
  return result;
}

export function pruneQueue(state: QueueState, nowMs: number): void {
  for (const id of Object.keys(state.series) as SeaTwinAreaId[]) {
    state.series[id] = state.series[id]!.filter((p) => nowMs - p[0] <= SERIES_RETENTION_MS);
  }
  for (const key of Object.keys(state.samples)) {
    state.samples[key] = state.samples[key].filter((s) => nowMs - s[0] <= SAMPLE_RETENTION_MS);
    if (state.samples[key].length === 0) delete state.samples[key];
  }
  for (const id of Object.keys(state.waitSamples) as SeaTwinAreaId[]) {
    state.waitSamples[id] = state.waitSamples[id]!.filter((s) => nowMs - s[0] <= SAMPLE_RETENTION_MS);
  }
  for (const id of Object.keys(state.waitDone) as SeaTwinAreaId[]) {
    state.waitDone[id] = state.waitDone[id]!.filter((d) => nowMs - d[0] <= WAIT_DONE_RETENTION_MS);
  }
  for (const [mmsi, t] of Object.entries(state.lastMoving)) {
    if (nowMs - t > WAIT_ARRIVAL_WINDOW_MS + QUEUE_FIX_MAX_AGE_MS) delete state.lastMoving[mmsi];
  }
  const oldestDay = new Date(nowMs - 35 * 86_400_000).toISOString().slice(0, 10);
  for (const [key, days] of Object.entries(state.daily)) {
    for (const day of Object.keys(days)) if (day < oldestDay) delete days[day];
    if (Object.keys(days).length === 0) delete state.daily[key];
  }
}

export interface QueueForecastBucket {
  horizonH: QueueHorizon;
  method: QueueMethod;
  n: number;
  /** Absolute error of the forecast queue length, in ships. */
  p50Ships: number | null;
  p90Ships: number | null;
  /** The latest forecast for this horizon, made by the latest run. Null when the method had no input. */
  latestPredicted: number | null;
  latestTargetUtc: string | null;
}

export interface QueueAreaSummary {
  area: SeaTwinAreaId;
  /** Ships waiting at the latest run, and when that run was. */
  latestCount: number | null;
  latestAtUtc: string | null;
  /** Last 48 h of [runIso, count]. */
  last48h: Array<[string, number]>;
  forecasts: QueueForecastBucket[];
  /** Horizons with at least QUEUE_MIN_SAMPLES_TO_SHOW scored samples, each with its lower-error method. */
  measured: Array<{ horizonH: QueueHorizon; method: QueueMethod }>;
  waits: {
    /** Waits completed over the last 7 days. */
    n7d: number;
    p50H: number | null;
    p90H: number | null;
    /** The forecast for a ship joining the queue now, when the area has enough completed waits. */
    forecastH: number | null;
    /** Error of earlier wait forecasts, scored when each wait ended. */
    forecastErrorN: number;
    forecastErrorP50H: number | null;
    forecastErrorP90H: number | null;
  };
}

export interface QueueSummary {
  generatedAtUtc: string;
  minSamplesToShow: number;
  minCompletedWaits: number;
  areas: QueueAreaSummary[];
  /** Per UTC day, the error of each area x horizon x method (horizon 0: waits). */
  daily: ReturnType<typeof buildDailyRows>;
}

const r2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

/** Public queue summary: counts and hours only, no MMSI. */
export function buildQueueSummary(state: QueueState, nowMs: number): QueueSummary {
  const areas: QueueAreaSummary[] = SEA_TWIN_AREAS.map((area) => {
    const series = state.series[area.id] ?? [];
    const last = series[series.length - 1];
    const forecasts: QueueForecastBucket[] = [];
    const measured: QueueAreaSummary['measured'] = [];
    for (const h of QUEUE_HORIZONS_H) {
      let best: { method: QueueMethod; p50: number } | null = null;
      for (const m of QUEUE_METHODS) {
        const key = `${area.id}|${h}|${m}`;
        const err = (state.samples[key] ?? []).map((s) => s[1]).sort((a, b) => a - b);
        const latest = (state.pending[key] ?? []).filter((p) => last && p[0] === last[0]).pop();
        const p50 = r2(quantile(err, 0.5));
        forecasts.push({
          horizonH: h,
          method: m,
          n: err.length,
          p50Ships: p50,
          p90Ships: r2(quantile(err, 0.9)),
          latestPredicted: latest ? latest[2] : null,
          latestTargetUtc: latest ? new Date(latest[1]).toISOString() : null,
        });
        if (err.length >= QUEUE_MIN_SAMPLES_TO_SHOW && p50 !== null && (!best || p50 < best.p50)) best = { method: m, p50 };
      }
      if (best) measured.push({ horizonH: h, method: best.method });
    }
    const recentWaits = (state.waitDone[area.id] ?? []).filter((d) => nowMs - d[0] <= WAIT_BASIS_MS).map((d) => d[1]).sort((a, b) => a - b);
    const waitErr = (state.waitSamples[area.id] ?? []).map((s) => s[1]).sort((a, b) => a - b);
    return {
      area: area.id,
      latestCount: last ? last[1] : null,
      latestAtUtc: last ? new Date(last[0]).toISOString() : null,
      last48h: series.filter((p) => nowMs - p[0] <= 48 * 3_600_000).map((p) => [new Date(p[0]).toISOString(), p[1]]),
      forecasts,
      measured,
      waits: {
        n7d: recentWaits.length,
        p50H: r2(quantile(recentWaits, 0.5)),
        p90H: r2(quantile(recentWaits, 0.9)),
        forecastH: recentWaits.length >= WAIT_MIN_COMPLETED ? r2(quantile(recentWaits, 0.5)) : null,
        forecastErrorN: waitErr.length,
        forecastErrorP50H: r2(quantile(waitErr, 0.5)),
        forecastErrorP90H: r2(quantile(waitErr, 0.9)),
      },
    };
  });
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    minSamplesToShow: QUEUE_MIN_SAMPLES_TO_SHOW,
    minCompletedWaits: WAIT_MIN_COMPLETED,
    areas,
    daily: buildDailyRows(state.daily),
  };
}
