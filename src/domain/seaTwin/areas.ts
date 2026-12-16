/**
 * Sea twin areas (Task 13, Track A). Six busy approaches on four continents, none of them the
 * default view: the twin is global.
 *
 * `predictBox` is where a vessel must be for CAELUS to project it. `observeBox` (at most 10° x 10°,
 * the keyless Open Waters box limit) is where a later AIS fix can be found to score that projection:
 * a ship that leaves the small box can still be scored while it is inside the larger one.
 * Boxes are [minLat, minLon, maxLat, maxLon].
 */

export type SeaTwinAreaId =
  | 'bosphorus_approaches'
  | 'gibraltar'
  | 'singapore_malacca'
  | 'suez_approaches'
  | 'rotterdam_approaches'
  | 'houston_ship_channel';

export type LatLonBox = readonly [number, number, number, number];

export interface SeaTwinArea {
  id: SeaTwinAreaId;
  name: string;
  predictBox: LatLonBox;
  observeBox: LatLonBox;
}

export const SEA_TWIN_AREAS: readonly SeaTwinArea[] = [
  { id: 'bosphorus_approaches', name: 'Bosphorus and its approaches', predictBox: [40.7, 28.4, 41.6, 29.6], observeBox: [37.0, 24.0, 45.0, 33.0] },
  { id: 'gibraltar', name: 'Strait of Gibraltar', predictBox: [35.6, -6.2, 36.4, -4.9], observeBox: [32.0, -10.5, 40.0, -0.5] },
  { id: 'singapore_malacca', name: 'Singapore Strait and southern Malacca', predictBox: [0.9, 103.2, 1.6, 104.5], observeBox: [-3.0, 99.0, 6.0, 108.0] },
  { id: 'suez_approaches', name: 'Suez Canal and its approaches', predictBox: [29.5, 32.2, 31.6, 32.7], observeBox: [26.0, 28.0, 35.0, 37.0] },
  { id: 'rotterdam_approaches', name: 'Rotterdam approaches', predictBox: [51.8, 3.0, 52.2, 4.4], observeBox: [48.5, -1.0, 56.0, 8.5] },
  { id: 'houston_ship_channel', name: 'Houston Ship Channel and Galveston Bay', predictBox: [29.0, -95.3, 29.8, -94.4], observeBox: [25.5, -99.0, 31.0, -90.0] },
];

export function isInBox(lat: number, lon: number, box: LatLonBox): boolean {
  return lat >= box[0] && lat <= box[2] && lon >= box[1] && lon <= box[3];
}

export function areaById(id: string): SeaTwinArea | undefined {
  return SEA_TWIN_AREAS.find((a) => a.id === id);
}
