/**
 * What the sea twin drawer's port and window tabs show (Task 13, Track A3). A port's arrival
 * forecast appears only once its 24 h error is measured; a window change appears only when it falls
 * within the longest horizon whose open/closed call is measured. Observed values (arrivals in the
 * last 24 h, wave and wind now) are always shown, with their time.
 */

import { SEA_TWIN_AREAS, type SeaTwinAreaId } from './areas';
import type { CongestionSummary } from './congestion';
import type { WindowChange, WindowStateValue, WindowsSummary } from './windows';

export interface PortRow {
  unlocode: string;
  name: string;
  area: SeaTwinAreaId;
  areaName: string;
  arrivalsLast24h: number;
  measured: boolean;
  /** Only when measured. */
  forecastNext24h: number | null;
  p50Ships: number | null;
  p90Ships: number | null;
  baselineP50Ships: number | null;
  n: number;
}

export function portRows(summary: Pick<CongestionSummary, 'ports'>, limit = 12): PortRow[] {
  return summary.ports.slice(0, limit).map((p) => ({
    unlocode: p.unlocode,
    name: p.name,
    area: p.area,
    areaName: SEA_TWIN_AREAS.find((a) => a.id === p.area)?.name ?? p.area,
    arrivalsLast24h: p.arrivalsLast24h,
    measured: p.measured && p.forecastNext24h !== null,
    forecastNext24h: p.measured ? p.forecastNext24h : null,
    p50Ships: p.measured ? p.p50Ships : null,
    p90Ships: p.measured ? p.p90Ships : null,
    baselineP50Ships: p.measured ? p.baselineP50Ships : null,
    n: p.n,
  }));
}

export interface WindowRow {
  area: SeaTwinAreaId;
  areaName: string;
  pointLabel: string;
  atUtc: string | null;
  waveHeightM: number | null;
  windKn: number | null;
  stateNow: WindowStateValue;
  /** The longest horizon whose open/closed call is measured, or 0. */
  measuredHorizonH: number;
  hitRate: number | null;
  windErrP50Kn: number | null;
  /** Changes within the measured horizon, after "now". */
  changes: WindowChange[];
  /** Scored forecasts at the shortest horizon, for the "being measured" note. */
  scored: number;
}

export function windowRows(summary: Pick<WindowsSummary, 'areas' | 'minSamplesToShow'>): WindowRow[] {
  return SEA_TWIN_AREAS.map((a) => {
    const s = summary.areas.find((x) => x.area === a.id);
    const callMeasured = (s?.horizons ?? []).filter((h) => h.nState >= summary.minSamplesToShow);
    const longest = callMeasured.reduce((m, h) => Math.max(m, h.horizonH), 0);
    const best = callMeasured.find((h) => h.horizonH === longest);
    return {
      area: a.id,
      areaName: a.name,
      pointLabel: s?.point.label ?? '',
      atUtc: s?.atUtc ?? null,
      waveHeightM: s?.current?.waveHeightM ?? null,
      windKn: s?.current?.windKn ?? null,
      stateNow: s?.currentState ?? 'unknown',
      measuredHorizonH: longest,
      hitRate: best?.stateHitRate ?? null,
      windErrP50Kn: best?.windErrP50Kn ?? null,
      changes: longest > 0 ? (s?.changes ?? []).filter((c) => c.hoursAhead > 0 && c.hoursAhead <= longest) : [],
      scored: s?.horizons.find((h) => h.horizonH === 6)?.nState ?? 0,
    };
  });
}
