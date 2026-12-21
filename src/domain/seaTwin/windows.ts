/**
 * Weather windows for the sea twin (Task 13, Track A3).
 *
 * For one approach point per area (a pilot station or anchorage), each hourly run reads CAELUS's own
 * sea-state forecast (`/api/v1/sea-state`, Track 0) and marks every coming hour "open" when the
 * significant wave height is at most WINDOW_LIMITS.waveHeightM and the wind at most
 * WINDOW_LIMITS.windKn, "closed" otherwise, and "unknown" when either value is missing. From that it
 * lists when the window opens and closes over the next 48 h.
 *
 * The same forecast is stored for +6, +24 and +48 h and scored when that hour comes, against the
 * service's own "current" value then: wave and wind error, and whether open/closed was right. A
 * horizon is shown only once WINDOW_MIN_SAMPLES_TO_SHOW forecasts are scored. The limits are general
 * small-craft and pilot-boarding limits, not any port's rule: each port and ship sets its own.
 */

import { SEA_TWIN_AREAS, type SeaTwinAreaId } from './areas';
import { addToDaily, buildDailyRows, quantile, type DailyHistory } from './accuracy';

export const WINDOW_LIMITS = { waveHeightM: 2.0, windKn: 25 } as const;
export const WINDOW_HORIZONS_H = [6, 24, 48] as const;
export type WindowHorizon = (typeof WINDOW_HORIZONS_H)[number];
export const WINDOW_MIN_SAMPLES_TO_SHOW = 24;
const MATCH_TOLERANCE_MS = 0.5 * 3_600_000;
const RETENTION_MS = 8 * 86_400_000;

/** Approach points: [lat, lon, label]. Chosen at sea, where the marine model has wave data. */
export const WINDOW_POINTS: Record<SeaTwinAreaId, { lat: number; lon: number; label: string }> = {
  bosphorus_approaches: { lat: 40.97, lon: 28.95, label: 'Ahırkapı anchorage (Sea of Marmara)' },
  gibraltar: { lat: 36.08, lon: -5.33, label: 'Bay of Gibraltar eastern anchorage' },
  singapore_malacca: { lat: 1.23, lon: 103.9, label: 'Singapore Strait eastern anchorages' },
  suez_approaches: { lat: 31.38, lon: 32.35, label: 'Port Said northern approach' },
  rotterdam_approaches: { lat: 52.0, lon: 3.9, label: 'Maas approach (pilot station)' },
  houston_ship_channel: { lat: 29.3, lon: -94.65, label: 'Galveston Bay entrance' },
};

export interface WindowSample {
  timeUtc: string;
  waveHeightM: number | null;
  windKn: number | null;
}

export type WindowStateValue = 'open' | 'closed' | 'unknown';

export function windowState(s: Pick<WindowSample, 'waveHeightM' | 'windKn'> | null | undefined): WindowStateValue {
  if (!s || s.waveHeightM === null || s.windKn === null || !Number.isFinite(s.waveHeightM) || !Number.isFinite(s.windKn)) return 'unknown';
  return s.waveHeightM <= WINDOW_LIMITS.waveHeightM && s.windKn <= WINDOW_LIMITS.windKn ? 'open' : 'closed';
}

/** [madeAtMs, targetMs, waveHeightM, windKn] */
type PendingWindow = [number, number, number, number];

export interface WindowsState {
  version: 1;
  /** key `${area}|${horizon}` */
  pending: Record<string, PendingWindow[]>;
  /** key `${area}|${horizon}`: [scoredAtMs, waveErrM, windErrKn, stateMiss 0|1] */
  samples: Record<string, Array<[number, number, number, number]>>;
  /** Latest run per area: when, the current sample, and the next 48 h. */
  latest: Partial<Record<SeaTwinAreaId, { atMs: number; current: WindowSample | null; hourly: WindowSample[]; provider: string | null }>>;
  /** keys `${area}|${h}|wave`, `|wind`, `|state` (state: 0 right, 1 wrong) */
  daily: DailyHistory;
}

export function emptyWindowsState(): WindowsState {
  return { version: 1, pending: {}, samples: {}, latest: {}, daily: {} };
}

function sampleNear(hourly: readonly WindowSample[], atMs: number): WindowSample | null {
  let best: WindowSample | null = null;
  let bestD = Infinity;
  for (const s of hourly) {
    const d = Math.abs(Date.parse(s.timeUtc) - atMs);
    if (d <= MATCH_TOLERANCE_MS && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export interface WindowsInput {
  area: SeaTwinAreaId;
  current: WindowSample | null;
  hourly: WindowSample[];
  provider: string | null;
}

/** One hourly run for the areas whose sea state was read. Returns how many forecasts were scored. */
export function runWindows(state: WindowsState, inputs: readonly WindowsInput[], nowMs: number): number {
  let scored = 0;
  for (const input of inputs) {
    const cur = input.current;
    const curOk = cur && cur.waveHeightM !== null && cur.windKn !== null && Math.abs(Date.parse(cur.timeUtc) - nowMs) <= 1.5 * 3_600_000;
    for (const h of WINDOW_HORIZONS_H) {
      const key = `${input.area}|${h}`;
      const keep: PendingWindow[] = [];
      for (const p of state.pending[key] ?? []) {
        if (curOk && Math.abs(Date.parse(cur!.timeUtc) - p[1]) <= MATCH_TOLERANCE_MS) {
          const waveErr = Math.abs(p[2] - cur!.waveHeightM!);
          const windErr = Math.abs(p[3] - cur!.windKn!);
          const miss = windowState({ waveHeightM: p[2], windKn: p[3] }) === windowState(cur) ? 0 : 1;
          (state.samples[key] ??= []).push([nowMs, Math.round(waveErr * 100) / 100, Math.round(windErr * 10) / 10, miss]);
          addToDaily(state.daily, `${key}|wave`, nowMs, waveErr, waveErr);
          addToDaily(state.daily, `${key}|wind`, nowMs, windErr, windErr);
          addToDaily(state.daily, `${key}|state`, nowMs, miss, miss);
          scored += 1;
        } else if (nowMs < p[1] + MATCH_TOLERANCE_MS + 3_600_000) {
          keep.push(p);
        }
      }
      const f = sampleNear(input.hourly, nowMs + h * 3_600_000);
      if (f && f.waveHeightM !== null && f.windKn !== null) keep.push([nowMs, Date.parse(f.timeUtc), f.waveHeightM, f.windKn]);
      if (keep.length) state.pending[key] = keep;
      else delete state.pending[key];
    }
    state.latest[input.area] = {
      atMs: nowMs,
      current: input.current,
      hourly: input.hourly.filter((s) => {
        const t = Date.parse(s.timeUtc);
        return t >= nowMs - 3_600_000 && t <= nowMs + 49 * 3_600_000;
      }),
      provider: input.provider,
    };
  }
  pruneWindows(state, nowMs);
  return scored;
}

export function pruneWindows(state: WindowsState, nowMs: number): void {
  for (const [key, s] of Object.entries(state.samples)) {
    state.samples[key] = s.filter((x) => nowMs - x[0] <= RETENTION_MS);
    if (!state.samples[key].length) delete state.samples[key];
  }
  const oldestDay = new Date(nowMs - 35 * 86_400_000).toISOString().slice(0, 10);
  for (const [key, days] of Object.entries(state.daily)) {
    for (const day of Object.keys(days)) if (day < oldestDay) delete days[day];
    if (Object.keys(days).length === 0) delete state.daily[key];
  }
}

export interface WindowChange {
  /** When this state starts. */
  atUtc: string;
  state: WindowStateValue;
  /** Hours after the run. */
  hoursAhead: number;
}

/** The hour-by-hour states folded into changes: the state now and each change after it. */
export function windowChanges(hourly: readonly WindowSample[], fromMs: number): WindowChange[] {
  const out: WindowChange[] = [];
  for (const s of [...hourly].sort((a, b) => Date.parse(a.timeUtc) - Date.parse(b.timeUtc))) {
    const t = Date.parse(s.timeUtc);
    if (t < fromMs - 3_600_000) continue;
    const st = windowState(s);
    if (!out.length || out[out.length - 1].state !== st) {
      out.push({ atUtc: s.timeUtc, state: st, hoursAhead: Math.round(((t - fromMs) / 3_600_000) * 10) / 10 });
    }
  }
  return out;
}

export interface WindowHorizonSummary {
  horizonH: WindowHorizon;
  n: number;
  waveErrP50M: number | null;
  waveErrP90M: number | null;
  windErrP50Kn: number | null;
  windErrP90Kn: number | null;
  /** Share of scored forecasts whose open/closed call was right, 0..1. */
  stateHitRate: number | null;
  measured: boolean;
}

export interface WindowAreaSummary {
  area: SeaTwinAreaId;
  point: { lat: number; lon: number; label: string };
  atUtc: string | null;
  provider: string | null;
  current: WindowSample | null;
  currentState: WindowStateValue;
  /** Changes over the next 48 h; the UI shows a change only within a measured horizon. */
  changes: WindowChange[];
  horizons: WindowHorizonSummary[];
}

export interface WindowsSummary {
  generatedAtUtc: string;
  limits: typeof WINDOW_LIMITS;
  minSamplesToShow: number;
  areas: WindowAreaSummary[];
  daily: ReturnType<typeof buildDailyRows>;
}

const r = (x: number, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

export function buildWindowsSummary(state: WindowsState, nowMs: number): WindowsSummary {
  const areas: WindowAreaSummary[] = SEA_TWIN_AREAS.map((a) => {
    const latest = state.latest[a.id];
    const horizons = WINDOW_HORIZONS_H.map((h) => {
      const s = state.samples[`${a.id}|${h}`] ?? [];
      const wave = s.map((x) => x[1]).sort((p, q) => p - q);
      const wind = s.map((x) => x[2]).sort((p, q) => p - q);
      return {
        horizonH: h,
        n: s.length,
        waveErrP50M: r(quantile(wave, 0.5)),
        waveErrP90M: r(quantile(wave, 0.9)),
        windErrP50Kn: r(quantile(wind, 0.5), 1),
        windErrP90Kn: r(quantile(wind, 0.9), 1),
        stateHitRate: s.length ? r(s.filter((x) => x[3] === 0).length / s.length, 3) : null,
        measured: s.length >= WINDOW_MIN_SAMPLES_TO_SHOW,
      };
    });
    return {
      area: a.id,
      point: WINDOW_POINTS[a.id],
      atUtc: latest ? new Date(latest.atMs).toISOString() : null,
      provider: latest?.provider ?? null,
      current: latest?.current ?? null,
      currentState: windowState(latest?.current),
      changes: latest ? windowChanges(latest.hourly, latest.atMs) : [],
      horizons,
    };
  });
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    limits: WINDOW_LIMITS,
    minSamplesToShow: WINDOW_MIN_SAMPLES_TO_SHOW,
    areas,
    daily: buildDailyRows(state.daily),
  };
}

/** Reads the `/api/v1/sea-state` response into window samples; null when it is unusable. */
export function parseSeaStateResponse(body: unknown): { current: WindowSample | null; hourly: WindowSample[]; provider: string | null } | null {
  const b = body as { ok?: boolean; current?: Record<string, unknown> | null; hourly?: unknown; provider?: unknown } | null;
  if (!b || b.ok !== true || !Array.isArray(b.hourly)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const toSample = (s: Record<string, unknown> | null | undefined): WindowSample | null =>
    s && typeof s.timeUtc === 'string' && Number.isFinite(Date.parse(s.timeUtc))
      ? { timeUtc: s.timeUtc, waveHeightM: num(s.waveHeightM), windKn: num(s.windKn) }
      : null;
  return {
    current: toSample(b.current ?? null),
    hourly: (b.hourly as Array<Record<string, unknown>>).map(toSample).filter((s): s is WindowSample => s !== null),
    provider: typeof b.provider === 'string' ? b.provider : null,
  };
}
