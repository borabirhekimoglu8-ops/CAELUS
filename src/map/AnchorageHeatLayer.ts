import { ScatterplotLayer } from './mapLayerDescriptor';
import type { LiveAisVesselTarget } from '../services/liveMaritimeFeeds';

export interface AnchoredShip {
  mmsi: string;
  name: string;
  position: [number, number]; // [lon, lat]
}

/** AIS navigational status "at anchor" (ITU-R M.1371). */
const NAV_STATUS_AT_ANCHOR = 1;

/**
 * Ships in the live feed that report themselves at anchor. No waiting time or occupancy is given:
 * no source the app reads publishes one.
 */
export function shipsAtAnchor(liveVessels: readonly LiveAisVesselTarget[]): AnchoredShip[] {
  return liveVessels
    .filter((v) => v.nav_status === NAV_STATUS_AT_ANCHOR && !v.stale && Number.isFinite(v.lat) && Number.isFinite(v.lon))
    .map((v) => ({ mmsi: v.mmsi, name: v.name, position: [v.lon, v.lat] }));
}

export function buildAnchorageLayers(ships: readonly AnchoredShip[], nightMode = false): any[] {
  return [
    new ScatterplotLayer({
      id: 'ais-ships-at-anchor',
      data: ships,
      pickable: true,
      getPosition: (d: AnchoredShip) => d.position,
      getFillColor: nightMode ? [143, 62, 34, 135] : [12, 83, 155, 145],
      getLineColor: [229, 206, 159, 215],
      stroked: true,
      lineWidthMinPixels: 1.2,
      getRadius: 8,
      radiusUnits: 'pixels',
    }),
  ];
}
