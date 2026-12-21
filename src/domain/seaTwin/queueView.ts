/**
 * What the sea twin drawer's queue tab shows (Task 13, Track A3), read from the published queue
 * summary. A queue-length forecast is shown only for a horizon the area lists under `measured`,
 * with the error band its scored samples hold; a waiting-time forecast only once its own error has
 * QUEUE_WAIT_MIN_SCORED scored samples. Everything else is "not measured".
 */

import { SEA_TWIN_AREAS, type SeaTwinAreaId } from './areas';
import { QUEUE_HORIZONS_H, type QueueHorizon, type QueueMethod, type QueueSummary } from './queue';

/** Scored waiting-time forecasts an area needs before its forecast is shown. */
export const QUEUE_WAIT_MIN_SCORED = 10;

export interface QueueForecastCell {
  horizonH: QueueHorizon;
  measured: boolean;
  method: QueueMethod | null;
  predicted: number | null;
  /** Absolute error of this method at this horizon, in ships. */
  p50Ships: number | null;
  p90Ships: number | null;
  n: number;
}

export interface QueueRow {
  area: SeaTwinAreaId;
  areaName: string;
  count: number | null;
  atUtc: string | null;
  /** True when no ship at all was counted in the area over the last 48 h: likely no AIS coverage there. */
  noCoverage: boolean;
  forecasts: QueueForecastCell[];
  waitsDone7d: number;
  waitP50H: number | null;
  waitP90H: number | null;
  /** Shown only when its error is measured. */
  waitForecastH: number | null;
  waitForecastErrorP50H: number | null;
  waitForecastErrorP90H: number | null;
  waitForecastScored: number;
}

export function queueRows(summary: Pick<QueueSummary, 'areas'>): QueueRow[] {
  return SEA_TWIN_AREAS.map((a) => {
    const s = summary.areas.find((x) => x.area === a.id);
    const forecasts: QueueForecastCell[] = QUEUE_HORIZONS_H.map((h) => {
      const m = s?.measured.find((x) => x.horizonH === h)?.method ?? null;
      const b = m ? s?.forecasts.find((f) => f.horizonH === h && f.method === m) : undefined;
      const maxN = Math.max(0, ...(s?.forecasts.filter((f) => f.horizonH === h).map((f) => f.n) ?? []));
      return {
        horizonH: h,
        measured: !!b && b.latestPredicted !== null,
        method: m,
        predicted: b?.latestPredicted ?? null,
        p50Ships: b?.p50Ships ?? null,
        p90Ships: b?.p90Ships ?? null,
        n: b?.n ?? maxN,
      };
    });
    const w = s?.waits;
    const waitMeasured = !!w && w.forecastH !== null && w.forecastErrorN >= QUEUE_WAIT_MIN_SCORED;
    return {
      area: a.id,
      areaName: a.name,
      count: s?.latestCount ?? null,
      atUtc: s?.latestAtUtc ?? null,
      noCoverage: !!s && s.last48h.length > 0 && s.last48h.every((p) => p[1] === 0),
      forecasts,
      waitsDone7d: w?.n7d ?? 0,
      waitP50H: w?.p50H ?? null,
      waitP90H: w?.p90H ?? null,
      waitForecastH: waitMeasured ? w!.forecastH : null,
      waitForecastErrorP50H: waitMeasured ? w!.forecastErrorP50H : null,
      waitForecastErrorP90H: waitMeasured ? w!.forecastErrorP90H : null,
      waitForecastScored: w?.forecastErrorN ?? 0,
    };
  });
}
