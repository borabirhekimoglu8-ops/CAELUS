/**
 * The fixed 10° x 10° grid behind `/api/v1/world/ships`. Everyone looking at the same sea asks for
 * the same cells, so they share one cached answer. 10° is also the largest box Open Waters answers.
 * The map uses the same grid to ask one cell per request.
 */
const CELL_DEG = 10;
/** A wider view gets no ship list: four cells of it would look like an empty planet. */
const MAX_VIEW_DEG = 60;
export const MAX_CELLS_ASKED = 4;

export interface ViewBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface GridCell {
  id: string;
  south: number;
  west: number;
}

type ParsedView = { ok: true; view: ViewBox } | { ok: false; error: 'BAD_BBOX' | 'BBOX_TOO_LARGE' };

export const lonSpan = (v: ViewBox): number => (v.east > v.west ? v.east - v.west : v.east - v.west + 360);
const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** `west,south,east,north` in degrees. West greater than east crosses the date line. */
export function parseView(raw: string | null): ParsedView {
  const parts = (raw ?? '').split(',').map((p) => (p.trim() === '' ? Number.NaN : Number(p)));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return { ok: false, error: 'BAD_BBOX' };
  const [west, south, east, north] = parts;
  if (Math.abs(west) > 180 || Math.abs(east) > 180 || south < -90 || north > 90 || south >= north || west === east) {
    return { ok: false, error: 'BAD_BBOX' };
  }
  const view = { west, south, east, north };
  if (lonSpan(view) > MAX_VIEW_DEG || north - south > MAX_VIEW_DEG) return { ok: false, error: 'BBOX_TOO_LARGE' };
  return { ok: true, view };
}

export function inView(lat: number, lon: number, v: ViewBox): boolean {
  if (lat < v.south || lat > v.north) return false;
  return v.west < v.east ? lon >= v.west && lon <= v.east : lon >= v.west || lon <= v.east;
}

/** The cells that touch the view, nearest its centre first. */
export function cellsForView(view: ViewBox): GridCell[] {
  const east = view.west + lonSpan(view);
  const midLon = (view.west + east) / 2;
  const midLat = (view.south + view.north) / 2;
  const cells: Array<GridCell & { distance: number }> = [];
  for (let south = Math.floor(view.south / CELL_DEG) * CELL_DEG; south < view.north; south += CELL_DEG) {
    for (let west = Math.floor(view.west / CELL_DEG) * CELL_DEG; west < east; west += CELL_DEG) {
      const wrapped = wrapLon(west);
      const dLat = south + CELL_DEG / 2 - midLat;
      const dLon = (west + CELL_DEG / 2 - midLon) * Math.cos((midLat * Math.PI) / 180);
      cells.push({ id: `${south}_${wrapped}`, south, west: wrapped, distance: Math.hypot(dLat, dLon) });
    }
  }
  return cells
    .sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id))
    .map(({ id, south, west }) => ({ id, south, west }));
}

export const cellBBox = (c: GridCell) => ({
  minLat: c.south,
  minLon: c.west,
  maxLat: c.south + CELL_DEG,
  maxLon: c.west + CELL_DEG,
});

/** The part of the view inside one of its cells. */
export function clipToCell(view: ViewBox, c: GridCell): ViewBox {
  const b = cellBBox(c);
  // Longitudes measured eastwards from the view's west edge, so the date line does not matter.
  const from = (lon: number) => ((lon - view.west) % 360 + 360) % 360;
  const cellStart = from(b.minLon);
  const start = cellStart > lonSpan(view) ? 0 : cellStart;
  const end = Math.min(lonSpan(view), cellStart > lonSpan(view) ? cellStart - 360 + CELL_DEG : cellStart + CELL_DEG);
  const lon = (offset: number) => Number(wrapLon(view.west + offset).toFixed(4));
  return {
    west: lon(start),
    // An east edge on the date line is 180, not -180.
    east: lon(end) === -180 ? 180 : lon(end),
    south: Math.max(view.south, b.minLat),
    north: Math.min(view.north, b.maxLat),
  };
}
