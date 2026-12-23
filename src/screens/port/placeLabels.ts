/**
 * Names of the facilities on the map, written as page text: the map ships no fonts of its own.
 * Working facilities come first, and a name that would cover another one stays out.
 */
import maplibregl from 'maplibre-gl';
import { PLACE_KINDS, type CoastalPlace } from '../../domain/coast/coastalPlaces';

const FROM_ZOOM = 10.8;
const LINE = 20;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** The chosen one is named wherever it stands. */
  readonly always?: boolean;
}

/** Picks the names that fit, in the given order. `clear` is what other words cover, left and right. */
export function namesThatFit<T extends Box>(boxes: readonly T[], size: { width: number; height: number }, clear: { left: number; right: number }, most: number): T[] {
  const kept: T[] = [];
  for (const b of boxes) {
    if (kept.length >= most) break;
    if (b.always) {
      kept.push(b);
      continue;
    }
    if (b.x < clear.left || b.y < 70 || b.x + b.width > size.width - Math.max(64, clear.right) || b.y > size.height - 40) continue;
    if (kept.every((k) => b.x > k.x + k.width + 10 || k.x > b.x + b.width + 10 || Math.abs(b.y - k.y) > LINE + 6)) kept.push(b);
  }
  return kept;
}

/** Keeps the names in step with the map. Returns the way to take them off again. */
export function writeNames(map: maplibregl.Map, places: readonly CoastalPlace[], chosen: CoastalPlace | null, clear: () => { left: number; right: number }): () => void {
  const order = [...places].sort((a, b) => PLACE_KINDS.indexOf(a.kind) - PLACE_KINDS.indexOf(b.kind));
  const all = chosen ? [chosen, ...order.filter((p) => p.name !== chosen.name)] : order;
  let shown = new Map<CoastalPlace, maplibregl.Marker>();
  const write = () => {
    const next = new Map<CoastalPlace, maplibregl.Marker>();
    if (map.getZoom() >= FROM_ZOOM || chosen) {
      const el = map.getContainer();
      const view = map.getBounds();
      const boxes = all
        .filter((p) => view.contains([p.lon, p.lat]))
        .map((place) => {
          const at = map.project([place.lon, place.lat]);
          return { place, always: place === chosen, x: at.x, y: at.y, width: Math.min(190, 16 + place.name.length * 7.2) };
        });
      for (const { place } of namesThatFit(boxes, { width: el.clientWidth, height: el.clientHeight }, clear(), el.clientWidth < 760 ? 4 : 10)) {
        const old = shown.get(place);
        if (old) {
          next.set(place, old);
          shown.delete(place);
          continue;
        }
        const label = document.createElement('span');
        label.className = 'port-map-name';
        label.textContent = place.name;
        // The list below the map says the same to a screen reader.
        label.setAttribute('aria-hidden', 'true');
        if (place === chosen) label.dataset.chosen = '';
        next.set(place, new maplibregl.Marker({ element: label, anchor: 'left', offset: [10, 0] }).setLngLat([place.lon, place.lat]).addTo(map));
      }
    }
    for (const marker of shown.values()) marker.remove();
    shown = next;
  };
  write();
  map.on('moveend', write);
  return () => {
    map.off('moveend', write);
    for (const marker of shown.values()) marker.remove();
  };
}
