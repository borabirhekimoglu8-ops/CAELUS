/**
 * Live strait and anchorage queue on the map (Task 13, Track A2 "strait queue" map view).
 *
 * The queue tab's table shows the hourly published counts and their measured forecasts. This is the
 * map side: the ships waiting right now in each area's predict box, taken from the live AIS targets
 * the map already shows, with the same waiting rule as the hourly batch (`isQueued`) and the same
 * 2 h freshness limit. It shows only what the map's own feed sees, so its count can differ from the
 * published one, which reads a wider keyless feed.
 */

import { SEA_TWIN_AREAS, isInBox, type LatLonBox, type SeaTwinAreaId } from './areas';
import type { FutureViewVessel } from './futureView';
import { isQueued, QUEUE_FIX_MAX_AGE_MS } from './queue';

export interface LiveQueueArea {
  area: SeaTwinAreaId;
  areaName: string;
  count: number;
  anchored: number;
  /** [minLat, minLon, maxLat, maxLon] */
  box: LatLonBox;
}

export interface LiveQueue {
  areas: LiveQueueArea[];
  ships: GeoJSON.FeatureCollection;
  boxes: GeoJSON.FeatureCollection;
}

export function boxPolygon(box: LatLonBox): GeoJSON.Polygon {
  const [s, w, n, e] = box;
  return { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] };
}

export function liveQueue(vessels: readonly FutureViewVessel[], nowMs: number): LiveQueue {
  const areas: LiveQueueArea[] = SEA_TWIN_AREAS.map((a) => ({ area: a.id, areaName: a.name, count: 0, anchored: 0, box: a.predictBox }));
  const ships: GeoJSON.Feature[] = [];
  for (const v of vessels) {
    const age = nowMs - v.reportedAtMs;
    if (!Number.isFinite(age) || age > QUEUE_FIX_MAX_AGE_MS || age < -60_000) continue;
    if (!isQueued({ navStatus: v.navStatus, sogKn: v.sogKn })) continue;
    const a = areas.find((x) => isInBox(v.lat, v.lon, x.box));
    if (!a) continue;
    a.count += 1;
    if (v.navStatus === 1) a.anchored += 1;
    ships.push({
      type: 'Feature',
      properties: { area: a.area, anchored: v.navStatus === 1, ageMin: Math.max(0, Math.round(age / 60_000)) },
      geometry: { type: 'Point', coordinates: [v.lon, v.lat] },
    });
  }
  const boxes: GeoJSON.Feature[] = areas.map((a) => ({
    type: 'Feature',
    properties: { area: a.area, count: a.count },
    geometry: boxPolygon(a.box),
  }));
  return { areas, ships: { type: 'FeatureCollection', features: ships }, boxes: { type: 'FeatureCollection', features: boxes } };
}

/** Pulse of the waiting-ship ring at time t (ms): radius in px and opacity, one beat every 1.6 s. */
export function pulseAt(tMs: number): { radius: number; opacity: number } {
  const phase = ((tMs % 1600) + 1600) % 1600 / 1600;
  return { radius: 5 + 9 * phase, opacity: Math.round((0.85 * (1 - phase)) * 100) / 100 };
}
