/**
 * How a ship on the world stage may be drawn: only as far as its own data goes. A shape is never
 * borrowed from the ship's class.
 */

export interface ShipFacts {
  readonly headingDeg: number | null;
  readonly lengthM: number | null;
  readonly beamM: number | null;
}

/**
 * - `model`: a model made from this ship's own photo, at its own size.
 * - `outline`: a flat outline at the reported length and beam. Nothing above the water is known.
 * - `mark`: the reported position only.
 */
export type ShipLook = 'model' | 'outline' | 'mark';

export type MissingFact = 'size' | 'heading';

/** AIS sizes are typed in aboard. The longest ship ever built was 458 m, the widest is 124 m. */
export function reportedSize(lengthM: unknown, beamM: unknown): { lengthM: number | null; beamM: number | null } {
  const within = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= max ? v : null);
  const length = within(lengthM, 460);
  const beam = within(beamM, 125);
  // One of the two is wrong and there is no telling which.
  if (length !== null && beam !== null && beam > length) return { lengthM: null, beamM: null };
  return { lengthM: length, beamM: beam };
}

export function missingFacts(ship: ShipFacts): MissingFact[] {
  const missing: MissingFact[] = [];
  if (ship.lengthM === null || ship.beamM === null) missing.push('size');
  if (ship.headingDeg === null) missing.push('heading');
  return missing;
}

export function shipLook(ship: ShipFacts, hasOwnModel: boolean): ShipLook {
  if (missingFacts(ship).length > 0) return 'mark';
  return hasOwnModel ? 'model' : 'outline';
}

/** The ship type as the AIS code states it (ITU-R M.1371, table 53); `null` when it states none. */
export function aisTypeText(code: number | null): { tr: string; en: string } | null {
  if (code === null || !Number.isInteger(code)) return null;
  const single: Record<number, { tr: string; en: string }> = {
    30: { tr: 'Balıkçı', en: 'Fishing' },
    31: { tr: 'Çekici', en: 'Towing' },
    32: { tr: 'Çekici', en: 'Towing' },
    33: { tr: 'Tarama gemisi', en: 'Dredging' },
    34: { tr: 'Dalış', en: 'Diving' },
    35: { tr: 'Askerî', en: 'Military' },
    36: { tr: 'Yelkenli', en: 'Sailing' },
    37: { tr: 'Gezi teknesi', en: 'Pleasure craft' },
    50: { tr: 'Kılavuz teknesi', en: 'Pilot vessel' },
    51: { tr: 'Arama kurtarma', en: 'Search and rescue' },
    52: { tr: 'Römorkör', en: 'Tug' },
    53: { tr: 'Liman hizmet teknesi', en: 'Port tender' },
    55: { tr: 'Kolluk', en: 'Law enforcement' },
    58: { tr: 'Tıbbi taşıma', en: 'Medical transport' },
  };
  if (single[code]) return single[code];
  if (code >= 40 && code <= 49) return { tr: 'Hızlı tekne', en: 'High-speed craft' };
  if (code >= 60 && code <= 69) return { tr: 'Yolcu gemisi', en: 'Passenger' };
  if (code >= 70 && code <= 79) return { tr: 'Yük gemisi', en: 'Cargo' };
  if (code >= 80 && code <= 89) return { tr: 'Tanker', en: 'Tanker' };
  return null;
}
