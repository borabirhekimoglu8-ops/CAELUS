/**
 * Port congestion forecast for the sea twin (Task 13, Track A3).
 *
 * For every seaport inside an area's predict box, each hourly run forecasts how many ships will
 * arrive in the next 24 h: ships under way anywhere in the area's observe box whose AIS destination
 * names that port (UN/LOCODE) and whose sea-lane distance at their reported speed puts them there
 * within 24 h. A ship "arrives" when it is first seen stopped (at anchor, moored or below 0.5 kn)
 * inside the predict box with that destination, after being seen under way. So the forecast and what
 * it is scored against count the same ships: only those that name the port in AIS.
 *
 * Each forecast is scored 24 h later against the arrivals actually seen in its window, next to the
 * "same as the last 24 h" baseline. The private part (`tracked`) holds MMSIs and stays in the Actions
 * cache; the summary holds counts only.
 */

import { greatCircleNm } from '../voyage/seaRoute';
import { SEA_TWIN_AREAS, isInBox, type SeaTwinAreaId } from './areas';
import { addToDaily, buildDailyRows, quantile, type DailyHistory } from './accuracy';
import { isStationary, parseDestinationLocode, type ProjectionContext, type TwinOrigin } from './project';

export const CONGESTION_WINDOW_H = 24;
const WINDOW_MS = CONGESTION_WINDOW_H * 3_600_000;
/** A forecast is scored by the first run at least a window after it, within this slack. */
const SCORE_SLACK_MS = 1.5 * 3_600_000;
/** Scored windows a port needs before the UI may show its forecast. */
export const CONGESTION_MIN_SAMPLES_TO_SHOW = 24;
/** A ship is "under way" at or above this speed. */
const UNDER_WAY_KN = 2;
/** Arrival counts only if the ship was seen under way this recently before it stopped. */
const ARRIVAL_MOVING_WINDOW_MS = 6 * 3_600_000;
const RETENTION_MS = 8 * 86_400_000;

export interface CongestionPort {
  unlocode: string;
  name: string;
  area: SeaTwinAreaId;
  lat: number;
  lon: number;
}

/** [madeAtMs, predicted, baselinePredicted] */
type PendingForecast = [number, number, number];

export interface CongestionState {
  version: 1;
  /** Per port, arrival times (epoch ms), oldest first. */
  arrivals: Record<string, number[]>;
  pending: Record<string, PendingForecast[]>;
  /** Per port: [scoredAtMs, absErrorModel, absErrorBaseline, observed] */
  samples: Record<string, Array<[number, number, number, number]>>;
  /** Per port, the latest forecast: [madeAtMs, predicted]. */
  latest: Record<string, [number, number]>;
  /** Private: mmsi -> [lastUnderWayMs, arrivedPort or '', arrivedAtMs]. */
  tracked: Record<string, [number, string, number]>;
  /** key `${unlocode}|24|model` and `${unlocode}|24|baseline` */
  daily: DailyHistory;
}

export function emptyCongestionState(): CongestionState {
  return { version: 1, arrivals: {}, pending: {}, samples: {}, latest: {}, tracked: {}, daily: {} };
}

/**
 * A port's UN/LOCODE point is its town, which can sit a few miles inland of the box edge (Rotterdam
 * at 4.50° E against a box ending at 4.40° E, Houston likewise), so ports within this margin count.
 */
export const PORT_BOX_MARGIN_DEG = 0.25;

/** Seaports (UN/LOCODE function code 1) inside the predict boxes, or within PORT_BOX_MARGIN_DEG of one. */
export function congestionPorts(ports: ReadonlyArray<{ unlocode: string; name?: string; lat: number; lon: number; functionCode?: string }>): CongestionPort[] {
  const out: CongestionPort[] = [];
  for (const p of ports) {
    if (!p.functionCode || p.functionCode[0] !== '1') continue;
    const m = PORT_BOX_MARGIN_DEG;
    const area = SEA_TWIN_AREAS.find((a) => isInBox(p.lat, p.lon, [a.predictBox[0] - m, a.predictBox[1] - m, a.predictBox[2] + m, a.predictBox[3] + m]));
    if (area) out.push({ unlocode: p.unlocode, name: p.name ?? p.unlocode, area: area.id, lat: p.lat, lon: p.lon });
  }
  return out;
}

/** Hours to the port along the sea lane at the reported speed, or null. */
export function etaHours(o: TwinOrigin, port: CongestionPort, ctx: ProjectionContext): number | null {
  if (o.sogKn === null || o.sogKn < UNDER_WAY_KN) return null;
  const r = ctx.route?.({ lat: o.lat, lon: o.lon }, { lat: port.lat, lon: port.lon });
  const nm = r ? r.distanceNm : greatCircleNm(o.lat, o.lon, port.lat, port.lon);
  return nm / o.sogKn;
}

export interface CongestionRunResult {
  arrivals: number;
  scored: number;
  forecasts: number;
}

export function runCongestion(
  state: CongestionState,
  observations: Iterable<TwinOrigin>,
  nowMs: number,
  ports: readonly CongestionPort[],
  ctx: ProjectionContext
): CongestionRunResult {
  const byCode = new Map(ports.map((p) => [p.unlocode, p]));
  const known = (c: string) => byCode.has(c);
  const result: CongestionRunResult = { arrivals: 0, scored: 0, forecasts: 0 };
  const predicted = new Map<string, number>();

  for (const o of observations) {
    const code = parseDestinationLocode(o.destination, known);
    const port = code ? byCode.get(code) : undefined;
    // Only ships that name one of these ports in AIS are tracked.
    if (!port) continue;
    const area = SEA_TWIN_AREAS.find((a) => a.id === port.area);
    const t = (state.tracked[o.mmsi] ??= [0, '', 0]);
    const underWay = !isStationary(o) && o.sogKn !== null && o.sogKn >= UNDER_WAY_KN;
    if (underWay) {
      t[0] = Math.max(t[0], o.tMs);
      t[1] = '';
      if (area && isInBox(o.lat, o.lon, area.observeBox)) {
        const eta = etaHours(o, port, ctx);
        const ageH = (nowMs - o.tMs) / 3_600_000;
        if (eta !== null && eta - ageH > 0 && eta - ageH <= CONGESTION_WINDOW_H) predicted.set(port.unlocode, (predicted.get(port.unlocode) ?? 0) + 1);
      }
    } else if (isStationary(o) && area && isInBox(o.lat, o.lon, area.predictBox)) {
      const arrivedBefore = t[1] === port.unlocode;
      const sawMoving = t[0] > 0 && o.tMs - t[0] <= ARRIVAL_MOVING_WINDOW_MS && o.tMs >= t[0];
      if (!arrivedBefore && sawMoving) {
        (state.arrivals[port.unlocode] ??= []).push(o.tMs);
        t[1] = port.unlocode;
        t[2] = o.tMs;
        result.arrivals += 1;
      }
    }
  }

  for (const port of ports) {
    const code = port.unlocode;
    const arrivals = state.arrivals[code] ?? [];
    const inWindow = (from: number, to: number) => arrivals.filter((a) => a > from && a <= to).length;
    const keep: PendingForecast[] = [];
    for (const p of state.pending[code] ?? []) {
      const end = p[0] + WINDOW_MS;
      if (nowMs < end) {
        keep.push(p);
        continue;
      }
      if (nowMs - end > SCORE_SLACK_MS) continue;
      const observed = inWindow(p[0], end);
      const errM = Math.abs(p[1] - observed);
      const errB = Math.abs(p[2] - observed);
      (state.samples[code] ??= []).push([nowMs, errM, errB, observed]);
      addToDaily(state.daily, `${code}|24|model`, nowMs, errM, errM);
      addToDaily(state.daily, `${code}|24|baseline`, nowMs, errB, errB);
      result.scored += 1;
    }
    const n = predicted.get(code) ?? 0;
    const baseline = inWindow(nowMs - WINDOW_MS, nowMs);
    // Only ports that see destination traffic get forecasts: a port nobody names stays out.
    if (n > 0 || baseline > 0 || keep.length > 0 || state.samples[code]?.length) {
      keep.push([nowMs, n, baseline]);
      state.latest[code] = [nowMs, n];
      result.forecasts += 1;
    }
    if (keep.length) state.pending[code] = keep;
    else delete state.pending[code];
  }

  pruneCongestion(state, nowMs);
  return result;
}

export function pruneCongestion(state: CongestionState, nowMs: number): void {
  for (const [code, a] of Object.entries(state.arrivals)) {
    state.arrivals[code] = a.filter((t) => nowMs - t <= RETENTION_MS);
    if (!state.arrivals[code].length) delete state.arrivals[code];
  }
  for (const [code, s] of Object.entries(state.samples)) {
    state.samples[code] = s.filter((x) => nowMs - x[0] <= RETENTION_MS);
    if (!state.samples[code].length) delete state.samples[code];
  }
  for (const [code, l] of Object.entries(state.latest)) if (nowMs - l[0] > 2 * WINDOW_MS) delete state.latest[code];
  for (const [mmsi, t] of Object.entries(state.tracked)) {
    if (nowMs - Math.max(t[0], t[2]) > 2 * 86_400_000) delete state.tracked[mmsi];
  }
  const oldestDay = new Date(nowMs - 35 * 86_400_000).toISOString().slice(0, 10);
  for (const [key, days] of Object.entries(state.daily)) {
    for (const day of Object.keys(days)) if (day < oldestDay) delete days[day];
    if (Object.keys(days).length === 0) delete state.daily[key];
  }
}

export interface CongestionPortSummary {
  unlocode: string;
  name: string;
  area: SeaTwinAreaId;
  /** Ships forecast to arrive in the next 24 h by the latest run. */
  forecastNext24h: number | null;
  forecastAtUtc: string | null;
  /** Arrivals seen over the last 24 h. */
  arrivalsLast24h: number;
  /** Arrivals per UTC day, last 7 days, oldest first. */
  arrivalsPerDay: Array<[string, number]>;
  /** Scored 24 h windows and absolute error in ships: model and "same as last 24 h". */
  n: number;
  p50Ships: number | null;
  p90Ships: number | null;
  baselineP50Ships: number | null;
  baselineP90Ships: number | null;
  measured: boolean;
}

export interface CongestionSummary {
  generatedAtUtc: string;
  windowH: number;
  minSamplesToShow: number;
  ports: CongestionPortSummary[];
  daily: ReturnType<typeof buildDailyRows>;
}

const r2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

/** Public summary: counts only, no MMSI. Ports with no destination traffic are left out. */
export function buildCongestionSummary(state: CongestionState, nowMs: number, ports: readonly CongestionPort[]): CongestionSummary {
  const out: CongestionPortSummary[] = [];
  for (const p of ports) {
    const arrivals = state.arrivals[p.unlocode] ?? [];
    const latest = state.latest[p.unlocode];
    const samples = state.samples[p.unlocode] ?? [];
    if (!latest && !arrivals.length && !samples.length) continue;
    const errM = samples.map((s) => s[1]).sort((a, b) => a - b);
    const errB = samples.map((s) => s[2]).sort((a, b) => a - b);
    const perDay = new Map<string, number>();
    for (let d = 6; d >= 0; d--) perDay.set(new Date(nowMs - d * 86_400_000).toISOString().slice(0, 10), 0);
    for (const a of arrivals) {
      const day = new Date(a).toISOString().slice(0, 10);
      if (perDay.has(day)) perDay.set(day, perDay.get(day)! + 1);
    }
    out.push({
      unlocode: p.unlocode,
      name: p.name,
      area: p.area,
      forecastNext24h: latest ? latest[1] : null,
      forecastAtUtc: latest ? new Date(latest[0]).toISOString() : null,
      arrivalsLast24h: arrivals.filter((a) => nowMs - a <= WINDOW_MS).length,
      arrivalsPerDay: [...perDay.entries()],
      n: samples.length,
      p50Ships: r2(quantile(errM, 0.5)),
      p90Ships: r2(quantile(errM, 0.9)),
      baselineP50Ships: r2(quantile(errB, 0.5)),
      baselineP90Ships: r2(quantile(errB, 0.9)),
      measured: samples.length >= CONGESTION_MIN_SAMPLES_TO_SHOW,
    });
  }
  out.sort((a, b) => (b.forecastNext24h ?? 0) + b.arrivalsLast24h - ((a.forecastNext24h ?? 0) + a.arrivalsLast24h));
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    windowH: CONGESTION_WINDOW_H,
    minSamplesToShow: CONGESTION_MIN_SAMPLES_TO_SHOW,
    ports: out,
    daily: buildDailyRows(state.daily),
  };
}
