/**
 * Where one ship was, or may be (tek dünya Phase 3.3). The past is recorded fixes only; the future
 * is shown only at a horizon whose error band the accuracy loop has measured.
 */
import type { AisTrackPoint } from '../../contracts/aisHistory';
import { SEA_TWIN_HORIZONS_H, type SeaTwinAccuracy, type SeaTwinHorizon } from '../../domain/seaTwin/accuracy';
import { areaForPoint, projectFleet, type FutureViewItem } from '../../domain/seaTwin/futureView';
import type { StageShip } from './ships';

/** A recorded fix further than this from the chosen moment does not stand for it. */
export const FIX_WITHIN_MS = 15 * 60_000;
/** Fixes further apart than this are not joined: the gap stays a gap. */
export const GAP_MS = 30 * 60_000;

export type ShipAccuracy = Pick<SeaTwinAccuracy, 'buckets' | 'minSamplesToShow' | 'measuredHorizons'>;

export function fixAt(points: readonly AisTrackPoint[], atMs: number): AisTrackPoint | null {
  let best: AisTrackPoint | null = null;
  let gap = FIX_WITHIN_MS;
  for (const p of points) {
    const d = Math.abs(Date.parse(p.observedUtc) - atMs);
    if (d <= gap) {
      best = p;
      gap = d;
    }
  }
  return best;
}

/** The recorded track as separate lines, broken at every gap. */
export function trackLines(points: readonly AisTrackPoint[]): GeoJSON.MultiLineString {
  const lines: [number, number][][] = [];
  let before = -Infinity;
  for (const p of [...points].sort((a, b) => a.observedUtc.localeCompare(b.observedUtc))) {
    const t = Date.parse(p.observedUtc);
    if (t - before > GAP_MS) lines.push([]);
    lines[lines.length - 1]!.push([p.lon, p.lat]);
    before = t;
  }
  return { type: 'MultiLineString', coordinates: lines.filter((l) => l.length > 1) };
}

/** The horizons measured where the ship is now. None outside the measured areas. */
export function horizonsFor(ship: Pick<StageShip, 'lat' | 'lon'>, accuracy: ShipAccuracy): SeaTwinHorizon[] {
  const area = areaForPoint(ship.lat, ship.lon);
  const measured = (area && accuracy.measuredHorizons[area]) || [];
  return SEA_TWIN_HORIZONS_H.filter((h) => measured.includes(h));
}

export function futureOf(ship: StageShip, horizonH: SeaTwinHorizon, accuracy: ShipAccuracy, nowMs: number): FutureViewItem {
  return projectFleet(
    [{ mmsi: ship.mmsi, name: ship.name, lat: ship.lat, lon: ship.lon, sogKn: ship.sogKn, cogDeg: ship.headingDeg, destination: ship.destination, reportedAtMs: Date.parse(ship.reportedAt), navStatus: 0 }],
    horizonH,
    accuracy,
    nowMs
  )[0]!;
}
