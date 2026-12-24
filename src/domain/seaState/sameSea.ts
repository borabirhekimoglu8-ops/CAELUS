/**
 * Whether a cell of the 2.5° wave grid lies in the same sea as a point: Marmara and the Aegean are
 * 130 nm apart, and the waves of one say nothing about the other. The table is measured over water
 * by scripts/build-same-sea.mjs from Natural Earth land; where the sea cannot be told, it says no.
 */
import table from './sameSea.json';

const CELL_STEP_DEG = 2.5;
const CELL_LAT_MIN = -77.5;
const CELL_LON_MIN = -180;

let masks: Uint16Array | null = null;

/** One 9-bit mask per quarter-degree square: the nine wave cells around it, south-west first. */
function readMasks(): Uint16Array {
  const bytes = Uint8Array.from(atob(table.runs), (ch) => ch.charCodeAt(0));
  const out = new Uint16Array(table.rows * table.cols);
  let square = 0;
  for (let i = 0; i < bytes.length; ) {
    const low = bytes[i]!;
    const head = bytes[i + 1]!;
    i += 2;
    let run = (head >> 1) & 0x3f;
    for (let more = head >= 0x80, scale = 0x40; more; scale *= 0x80, i += 1) {
      run += (bytes[i]! & 0x7f) * scale;
      more = bytes[i]! >= 0x80;
    }
    out.fill(low | ((head & 1) << 8), square, square + run);
    square += run;
  }
  return out;
}

const foldLon = (lon: number) => (((lon + 180) % 360) + 360) % 360;

/** True when the wave cell in the middle of `cell` belongs to the sea at `point`. */
export function isSameSea(point: { lat: number; lon: number }, cell: { lat: number; lon: number }): boolean {
  masks ??= readMasks();
  const row = Math.floor((point.lat - table.lat_min) / table.step_deg);
  const col = Math.floor(foldLon(point.lon) / table.step_deg) % table.cols;
  if (!(row >= 0 && row < table.rows)) return false;
  const middle = { lat: table.lat_min + (row + 0.5) * table.step_deg, lon: table.lon_min + (col + 0.5) * table.step_deg };
  const cells = Math.round(360 / CELL_STEP_DEG);
  const dr = Math.round((cell.lat - CELL_LAT_MIN) / CELL_STEP_DEG) - Math.round((middle.lat - CELL_LAT_MIN) / CELL_STEP_DEG);
  const east = Math.round(foldLon(cell.lon) / CELL_STEP_DEG) - Math.round((middle.lon - CELL_LON_MIN) / CELL_STEP_DEG);
  const dc = ((((east + 1) % cells) + cells) % cells) - 1;
  if (Math.abs(dr) > 1 || dc > 1) return false;
  return ((masks[row * table.cols + col]! >> ((dr + 1) * 3 + (dc + 1))) & 1) === 1;
}
