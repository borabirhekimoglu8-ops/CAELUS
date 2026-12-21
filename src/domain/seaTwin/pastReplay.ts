/**
 * Pure domain helpers for the Sea Twin past-7-day AIS replay slider (Prompt 26.3 / 23.2).
 *
 * Rules:
 * - Left end of the slider stops at the first recorded UTC day (never a fixed -7 days) until
 *   7 days of AIS history exist in `ais_history_coverage` / `ais_track_points`.
 * - Positive offsets snap strictly to measured future horizons so unmeasured horizons can never
 *   be selected.
 * - Zero `Date.now()` or `Math.random()` inside this module (caller supplies `nowMs`).
 */
import type { AisHistoryCoverageReply, AisReplayShip } from '../../contracts/aisHistory';
import { AIS_REPLAY_MAX_PAST_DAYS } from '../../contracts/aisHistory';
import type { SeaTwinHorizon } from './accuracy';

export const MAX_PAST_DAYS = AIS_REPLAY_MAX_PAST_DAYS;
export const MAX_PAST_HOURS = MAX_PAST_DAYS * 24;
const MS_PER_HOUR = 3_600_000;

export interface PastSliderBounds {
  readonly hasHistory: boolean;
  readonly firstDay: string | null;
  readonly recordedDays: number;
  readonly displayedWindowDays: number;
  /** Non-positive integer hours (0 when no history yet, down to -168 once 7 days exist). */
  readonly minOffsetHours: number;
  /** Non-negative integer hours (0 when no future horizon is measured, up to +48). */
  readonly maxOffsetHours: number;
}

export function computePastSliderBounds(
  coverage: AisHistoryCoverageReply | null,
  offeredHorizons: readonly SeaTwinHorizon[],
  nowMs: number
): PastSliderBounds {
  const maxOffsetHours = offeredHorizons.length > 0 ? Math.max(...offeredHorizons) : 0;
  const active = (coverage?.sources ?? []).filter((s) => s.points > 0 && s.days > 0);
  if (active.length === 0) {
    return {
      hasHistory: false,
      firstDay: null,
      recordedDays: 0,
      displayedWindowDays: 0,
      minOffsetHours: 0,
      maxOffsetHours,
    };
  }

  const earliestFirstDay = active
    .map((s) => s.firstDay)
    .sort((a, b) => a.localeCompare(b))[0]!;
  const firstDayStartMs = Date.parse(`${earliestFirstDay}T00:00:00.000Z`);
  const elapsedHours = Number.isFinite(firstDayStartMs)
    ? Math.max(1, Math.ceil((nowMs - firstDayStartMs) / MS_PER_HOUR))
    : 1;
  const minOffsetHours = -Math.min(MAX_PAST_HOURS, elapsedHours);
  const recordedDays = Math.max(...active.map((s) => s.days));

  return {
    hasHistory: true,
    firstDay: earliestFirstDay,
    recordedDays,
    displayedWindowDays: Math.min(MAX_PAST_DAYS, recordedDays),
    minOffsetHours,
    maxOffsetHours,
  };
}

export function snapTimeSliderValue(
  rawHours: number,
  bounds: PastSliderBounds,
  offeredHorizons: readonly SeaTwinHorizon[]
): number {
  if (!Number.isFinite(rawHours)) return 0;
  if (rawHours <= 0) {
    const rounded = Math.round(rawHours);
    return Math.max(bounds.minOffsetHours, Math.min(0, rounded));
  }
  const candidates: number[] = [0, ...offeredHorizons];
  let best = 0;
  let bestDist = Math.abs(rawHours - 0);
  for (const h of candidates) {
    const d = Math.abs(rawHours - h);
    if (d < bestDist || (d === bestDist && h > best)) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

function wrapLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  let x = ((lon + 180) % 360 + 360) % 360 - 180;
  if (x === -180 && lon > 0) x = 180;
  return Number(x.toFixed(5));
}

function clampLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return Number(Math.max(-90, Math.min(90, lat)).toFixed(5));
}

export function normalizeMapBbox(
  west: number,
  south: number,
  east: number,
  north: number
): [number, number, number, number] {
  const s = clampLat(Math.min(south, north));
  const n = clampLat(Math.max(south, north));
  if (!Number.isFinite(west) || !Number.isFinite(east) || east - west >= 360) {
    return [-180, s, 180, n];
  }
  return [wrapLon(west), s, wrapLon(east), n];
}

export function replayShipsToGeoJson(ships: readonly AisReplayShip[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: ships.map((ship) => ({
      type: 'Feature',
      properties: {
        mmsi: ship.mmsi,
        sogKn: ship.sogKn,
        cogDeg: ship.cogDeg,
        navStatus: ship.navStatus,
        source: ship.source,
        observedUtc: ship.observedUtc,
        bucketUtc: ship.bucketUtc,
      },
      geometry: {
        type: 'Point',
        coordinates: [ship.lon, ship.lat],
      },
    })),
  };
}
