/**
 * Live digital port twin (Task 13, Track A4) for three ports on three continents: Rotterdam,
 * Singapore and Houston. Each sits inside one of the sea twin's scored areas, so the 3D view's time
 * control uses that area's measured error bands. None is a default view.
 *
 * Two published files feed the 3D view:
 * - the port's geometry from OpenStreetMap (scripts/build-port-twin.mjs, ODbL), rebuilt weekly;
 * - every hour, the ships inside the port box from the same AIS run as the rest of the sea twin.
 *   Ships carry no MMSI or name. They carry where they are, which way they point, how fast they
 *   move, their AIS length and type, how old the fix is, and the IMO number when AIS sends a valid
 *   one (public, and the key of the ship's own 3D model; added on the owner's decision of 21 Dec
 *   2026). A ship with no AIS length is drawn at a size for its type and marked as such.
 */

import { isInBox, type LatLonBox, type SeaTwinAreaId } from './areas';

export interface PortTwinDef {
  unlocode: string;
  name: string;
  /** The sea twin area whose AIS run and accuracy the port uses. */
  area: SeaTwinAreaId;
  /** [minLat, minLon, maxLat, maxLon] */
  box: LatLonBox;
}

export const PORT_TWINS: readonly PortTwinDef[] = [
  { unlocode: 'NLRTM', name: 'Rotterdam (Maasvlakte, Europoort, Botlek)', area: 'rotterdam_approaches', box: [51.86, 3.3, 52.12, 4.4] },
  { unlocode: 'SGSIN', name: 'Singapore (Jurong, Pasir Panjang, Keppel and the anchorages)', area: 'singapore_malacca', box: [1.15, 103.6, 1.36, 104.1] },
  { unlocode: 'USHOU', name: 'Houston Ship Channel and Galveston (Bayport, Barbours Cut, Bolivar Roads)', area: 'houston_ship_channel', box: [29.25, -95.3, 29.78, -94.6] },
];

export type PortTwinCategory = 'tug' | 'pilot' | 'tanker' | 'cargo' | 'passenger' | 'service' | 'other';

/** AIS ship type (ITU-R M.1371) to the categories the twin colours and sizes by. */
export function categoryOf(shipType: number | null | undefined): PortTwinCategory {
  if (shipType === 52) return 'tug';
  if (shipType === 50) return 'pilot';
  if (shipType === 31 || shipType === 32 || shipType === 53 || shipType === 54 || shipType === 33 || shipType === 51 || shipType === 55) return 'service';
  if (typeof shipType !== 'number') return 'other';
  if (shipType >= 80 && shipType <= 89) return 'tanker';
  if (shipType >= 70 && shipType <= 79) return 'cargo';
  if (shipType >= 60 && shipType <= 69) return 'passenger';
  return 'other';
}

/** Drawing length when AIS sends none. Marked `lengthFromType` on the ship. */
export const TYPICAL_LENGTH_M: Record<PortTwinCategory, number> = {
  tug: 30,
  pilot: 20,
  service: 40,
  tanker: 180,
  cargo: 190,
  passenger: 150,
  other: 60,
};

export interface PortTwinFix {
  lat: number;
  lon: number;
  sogKn: number | null;
  cogDeg: number | null;
  headingDeg?: number | null;
  navStatus: number | null;
  shipType?: number | null;
  lengthM?: number | null;
  imo?: string | null;
  tMs: number;
}

export interface PortTwinShip {
  lat: number;
  lon: number;
  /** True heading if sent, else course over ground, else null (drawn without direction). */
  headingDeg: number | null;
  /** Course over ground as sent, for the future view's projection (scored with COG, not heading). */
  cogDeg: number | null;
  sogKn: number | null;
  navStatus: number | null;
  category: PortTwinCategory;
  lengthM: number;
  lengthFromType: boolean;
  /** Age of the AIS fix at publish time, minutes. */
  ageMin: number;
  /** IMO number when AIS sent one that passes the IMO check digit, else null. */
  imo: string | null;
}

export interface PortTwinSnapshot {
  unlocode: string;
  name: string;
  area: SeaTwinAreaId;
  box: LatLonBox;
  generatedAtUtc: string;
  ships: PortTwinShip[];
  counts: Record<PortTwinCategory, number>;
}

/** Fixes older than this are left out of the twin. */
export const PORT_TWIN_MAX_FIX_AGE_MS = 2 * 3_600_000;

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** A 7-digit IMO number whose last digit is its check digit, else null. */
export function validImo(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/^IMO\s*/i, '').trim();
  if (!/^\d{7}$/.test(s)) return null;
  const sum = s.slice(0, 6).split('').reduce((a, d, i) => a + Number(d) * (7 - i), 0);
  return sum % 10 === Number(s[6]) ? s : null;
}

export function buildPortTwinSnapshot(def: PortTwinDef, fixes: Iterable<PortTwinFix>, nowMs: number): PortTwinSnapshot {
  const ships: PortTwinShip[] = [];
  const counts: Record<PortTwinCategory, number> = { tug: 0, pilot: 0, tanker: 0, cargo: 0, passenger: 0, service: 0, other: 0 };
  for (const f of fixes) {
    if (!isInBox(f.lat, f.lon, def.box)) continue;
    if (nowMs - f.tMs > PORT_TWIN_MAX_FIX_AGE_MS || f.tMs > nowMs + 60_000) continue;
    const category = categoryOf(f.shipType);
    const realLength = typeof f.lengthM === 'number' && f.lengthM >= 5 && f.lengthM <= 460 ? f.lengthM : null;
    const heading =
      typeof f.headingDeg === 'number' && f.headingDeg >= 0 && f.headingDeg < 360
        ? f.headingDeg
        : typeof f.cogDeg === 'number' && f.cogDeg >= 0 && f.cogDeg < 360 && (f.sogKn ?? 0) >= 0.5
          ? f.cogDeg
          : null;
    ships.push({
      lat: round(f.lat, 5),
      lon: round(f.lon, 5),
      headingDeg: heading === null ? null : Math.round(heading),
      cogDeg: typeof f.cogDeg === 'number' && f.cogDeg >= 0 && f.cogDeg < 360 ? Math.round(f.cogDeg) : null,
      sogKn: f.sogKn === null ? null : round(f.sogKn, 1),
      navStatus: f.navStatus,
      category,
      lengthM: Math.round(realLength ?? TYPICAL_LENGTH_M[category]),
      lengthFromType: realLength === null,
      ageMin: Math.max(0, Math.round((nowMs - f.tMs) / 60_000)),
      imo: validImo(f.imo),
    });
    counts[category] += 1;
  }
  // Stable order that reveals nothing about identity.
  ships.sort((a, b) => a.lat - b.lat || a.lon - b.lon);
  return { unlocode: def.unlocode, name: def.name, area: def.area, box: def.box, generatedAtUtc: new Date(nowMs).toISOString(), ships, counts };
}
