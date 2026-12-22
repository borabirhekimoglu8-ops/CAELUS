/**
 * Wait Killer, step 1 (prompt 31, 7.1): may CAELUS give speed advice for this area at all?
 *
 * Only when the queue forecast beats "nothing changes" there. "Nothing changes" is the `persistence`
 * method of queue.ts; the forecast that has to beat it is `daily_cycle`. A horizon passes in an area
 * when both methods hold at least QUEUE_MIN_SAMPLES_TO_SHOW scored samples and the forecast's median
 * error is strictly smaller with a p90 error that is not larger. Advice opens for a horizon only when
 * it passes in this area and in at least GATE_MIN_AREAS areas in total. Until then the caller gets the
 * current queue and the numbers behind the refusal.
 */
import { QUEUE_FIX_MAX_AGE_MS, QUEUE_HORIZONS_H, QUEUE_MIN_SAMPLES_TO_SHOW, type QueueHorizon, type QueueSummary } from '../seaTwin/queue';
import type { SeaTwinAreaId } from '../seaTwin/areas';

export const GATE_MIN_AREAS = 2;
/** A queue run older than this cannot carry advice (same age limit as a fix counted in the queue). */
export const QUEUE_MAX_AGE_MS = QUEUE_FIX_MAX_AGE_MS;

export interface GateComparison {
  area: SeaTwinAreaId;
  horizonH: QueueHorizon;
  forecastN: number;
  noChangeN: number;
  forecastP50Ships: number | null;
  noChangeP50Ships: number | null;
  forecastP90Ships: number | null;
  noChangeP90Ships: number | null;
  beatsNoChange: boolean;
}

export type GateReason = 'queue_unavailable' | 'area_not_measured' | 'queue_stale' | 'forecast_not_better_here' | 'too_few_areas';

export interface GateResult {
  open: boolean;
  reason: GateReason | null;
  /** Horizons for which advice is allowed in this area. */
  horizonsH: QueueHorizon[];
  /** This area only. */
  comparisons: GateComparison[];
  /** Areas that pass, per horizon: what the "at least two areas" rule counts. */
  areasPassing: Array<{ horizonH: QueueHorizon; areas: SeaTwinAreaId[] }>;
  queueNow: { ships: number; atUtc: string } | null;
}

export type QueueInput = Pick<QueueSummary, 'areas' | 'minSamplesToShow'>;

function compare(queue: QueueInput, area: SeaTwinAreaId, horizonH: QueueHorizon): GateComparison {
  const forecasts = queue.areas.find((a) => a.area === area)?.forecasts ?? [];
  const f = forecasts.find((x) => x.horizonH === horizonH && x.method === 'daily_cycle');
  const b = forecasts.find((x) => x.horizonH === horizonH && x.method === 'persistence');
  // A published file may ask for more samples than the code does, never for fewer.
  const minN = Math.max(QUEUE_MIN_SAMPLES_TO_SHOW, queue.minSamplesToShow);
  const beatsNoChange =
    !!f && !!b && f.n >= minN && b.n >= minN &&
    f.p50Ships !== null && b.p50Ships !== null && f.p90Ships !== null && b.p90Ships !== null &&
    f.p50Ships < b.p50Ships && f.p90Ships <= b.p90Ships;
  return {
    area,
    horizonH,
    forecastN: f?.n ?? 0,
    noChangeN: b?.n ?? 0,
    forecastP50Ships: f?.p50Ships ?? null,
    noChangeP50Ships: b?.p50Ships ?? null,
    forecastP90Ships: f?.p90Ships ?? null,
    noChangeP90Ships: b?.p90Ships ?? null,
    beatsNoChange,
  };
}

export function evaluateGate(queue: QueueInput | null, area: SeaTwinAreaId | null, nowMs: number): GateResult {
  const closed = (reason: GateReason, over: Partial<GateResult> = {}): GateResult => ({
    open: false, reason, horizonsH: [], comparisons: [], areasPassing: [], queueNow: null, ...over,
  });
  if (!queue) return closed('queue_unavailable');
  const here = area ? queue.areas.find((a) => a.area === area) : undefined;
  if (!area || !here) return closed('area_not_measured');

  const comparisons = QUEUE_HORIZONS_H.map((h) => compare(queue, area, h));
  const areasPassing = QUEUE_HORIZONS_H.map((h) => ({
    horizonH: h,
    areas: [...new Set(queue.areas.map((a) => a.area))].filter((a) => compare(queue, a, h).beatsNoChange),
  }));
  const queueNow = here.latestCount !== null && here.latestAtUtc !== null ? { ships: here.latestCount, atUtc: here.latestAtUtc } : null;
  const detail = { comparisons, areasPassing, queueNow };

  const ageMs = queueNow ? nowMs - Date.parse(queueNow.atUtc) : NaN;
  if (!queueNow) return closed('queue_unavailable', detail);
  if (!(ageMs >= -60_000 && ageMs <= QUEUE_MAX_AGE_MS)) return closed('queue_stale', detail);
  const passingHere = comparisons.filter((c) => c.beatsNoChange).map((c) => c.horizonH);
  if (passingHere.length === 0) return closed('forecast_not_better_here', detail);
  const horizonsH = passingHere.filter((h) => areasPassing.find((p) => p.horizonH === h)!.areas.length >= GATE_MIN_AREAS);
  if (horizonsH.length === 0) return closed('too_few_areas', detail);
  return { open: true, reason: null, horizonsH, ...detail };
}

/** True when the shortest horizon that reaches `atMs` is one of the open ones. */
export function gateCovers(gate: GateResult, atMs: number): boolean {
  if (!gate.open || !gate.queueNow) return false;
  const aheadH = (atMs - Date.parse(gate.queueNow.atUtc)) / 3_600_000;
  const needed = QUEUE_HORIZONS_H.find((h) => h >= aheadH);
  return needed !== undefined && gate.horizonsH.includes(needed);
}
