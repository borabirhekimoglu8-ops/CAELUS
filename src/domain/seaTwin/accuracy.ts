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
import { projectPosition, type ProjectionContext, type ProjectionMethod, type TwinOrigin } from './project';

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
}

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
}

export function emptySeaTwinState(): SeaTwinState {
  return { version: 1, firstRunAtUtc: null, lastRunAtUtc: null, runs: 0, origins: [], samples: {} };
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
      o.done |= 1 << i;
      added += 1;
    });
  }
  return added;
}

/** Adds this run's fixes inside the predict boxes as new origins (one per ship per area per run). */
export function addOrigins(state: SeaTwinState, fixes: Iterable<Observation>): number {
  const seen = new Set(state.origins.map((o) => `${o.mmsi}|${o.tMs}`));
  let added = 0;
  for (const f of fixes) {
    for (const area of SEA_TWIN_AREAS) {
      if (!isInBox(f.lat, f.lon, area.predictBox)) continue;
      const key = `${f.mmsi}|${f.tMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      state.origins.push({ ...f, area: area.id, done: 0 });
      added += 1;
    }
  }
  return added;
}

/** Drops origins that can no longer be scored and samples past retention; caps bucket sizes. */
export function pruneState(state: SeaTwinState, nowMs: number): void {
  const allDone = (1 << SEA_TWIN_HORIZONS_H.length) - 1;
  state.origins = state.origins.filter((o) => o.done !== allDone && nowMs - o.tMs <= ORIGIN_RETENTION_MS);
  for (const key of Object.keys(state.samples)) {
    const kept = state.samples[key].filter((s) => nowMs - s[0] <= SAMPLE_RETENTION_MS);
    state.samples[key] = kept.length > MAX_SAMPLES_PER_BUCKET ? kept.slice(kept.length - MAX_SAMPLES_PER_BUCKET) : kept;
    if (state.samples[key].length === 0) delete state.samples[key];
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

export interface SeaTwinAccuracy {
  generatedAtUtc: string;
  firstRunAtUtc: string | null;
  runs: number;
  minSamplesToShow: number;
  sampleRetentionDays: number;
  buckets: AccuracyBucket[];
  /** Per area, the horizons whose `all` bucket holds at least MIN_SAMPLES_TO_SHOW samples. */
  measuredHorizons: Record<string, number[]>;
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
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    firstRunAtUtc: state.firstRunAtUtc,
    runs: state.runs,
    minSamplesToShow: MIN_SAMPLES_TO_SHOW,
    sampleRetentionDays: SAMPLE_RETENTION_MS / 86_400_000,
    buckets,
    measuredHorizons,
  };
}
