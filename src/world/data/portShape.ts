/**
 * The drawn shape of a harbour (tek dünya Phase 4.1): quays, piers, breakwaters, coast, basins and
 * anchorages from OpenStreetMap, published for a few ports so far. Any other port is unknown.
 */
import { PORT_TWINS } from '../../domain/seaTwin/portTwin';
import type { Box } from '../region';

export interface PortShape {
  readonly features: GeoJSON.FeatureCollection;
  readonly attribution: string;
}

export const hasShape = (unlocode: string) => PORT_TWINS.some((p) => p.unlocode === unlocode);

export function parsePortShape(body: unknown): PortShape | null {
  const reply = body as { ok?: unknown; features?: unknown; attribution?: unknown } | null;
  if (reply?.ok !== true || !Array.isArray(reply.features) || typeof reply.attribution !== 'string') return null;
  return { features: { type: 'FeatureCollection', features: reply.features as GeoJSON.Feature[] }, attribution: reply.attribution };
}

export async function fetchPortShape(unlocode: string, signal?: AbortSignal): Promise<PortShape | null> {
  if (!hasShape(unlocode)) return null;
  try {
    const r = await fetch(`/api/v1/sea-twin/port-twin?port=${encodeURIComponent(unlocode)}&layer=osm`, { headers: { Accept: 'application/json' }, signal });
    return r.ok ? parsePortShape(await r.json()) : null;
  } catch {
    return null;
  }
}

/**
 * Where the harbour is, when the port's indexed position is not on it: Rotterdam is indexed at the
 * city, its quays lie west toward the sea; Houston's lie east, down the ship channel.
 */
const HARBOUR: Readonly<Record<string, { lat: number; lon: number }>> = {
  NLRTM: { lat: 51.93, lon: 4.17 },
  USHOU: { lat: 29.73, lon: -95.25 },
};

export function portView(port: { unlocode: string; lat: number; lon: number }): { lat: number; lon: number; zoom: number } {
  const at = HARBOUR[port.unlocode] ?? port;
  // Close enough for the drawn quays; otherwise far enough that the coast has not faded yet.
  return { lat: at.lat, lon: at.lon, zoom: hasShape(port.unlocode) ? 11.5 : 9.5 };
}

/** The water counted as this port's: about 11 km to each side, more for a long drawn harbour. */
export function portBox(port: { unlocode: string; lat: number; lon: number }): Box {
  const at = portView(port);
  const half = hasShape(port.unlocode) ? 0.15 : 0.1;
  const across = half / Math.max(0.2, Math.cos((at.lat * Math.PI) / 180));
  return { west: at.lon - across, south: at.lat - half, east: at.lon + across, north: at.lat + half };
}
