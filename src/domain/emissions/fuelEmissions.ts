/**
 * Prompt 27 (Part A.6): fuel and emissions for one period the user enters.
 *
 * Every input comes from the user (fuel burned per type, distance sailed, ship type and capacity).
 * Nothing is estimated: with no fuel entered there is no result, and the CII part is computed only
 * when distance and capacity are both entered.
 *
 * Factors and formulas reuse the CII module (`cii-trajectory-2035.ts`):
 *   • CO2 = Σ fuel(t) × C_F                                 — C_F from MEPC.364(79)
 *   • attained CII = CO2(g) / (capacity × distance nm)      — MEPC.352(78) (G1), as the CII module does,
 *     with no voyage correction factors
 *   • required CII = CII_ref × (1 − Z/100)                  — MEPC.353(78), MEPC.338(76), MEPC.400(83)
 *   • grade boundaries                                      — MEPC.354(78)
 */
import {
  FUEL_CF,
  ciiReference,
  gradeCii,
  referenceLineParams,
  zFactor,
  type CiiGrade,
  type CiiShipType,
  type MarineFuel,
} from '../regulations/cii-trajectory-2035';

export const FUEL_EMISSIONS_FUELS: readonly MarineFuel[] = [
  'HFO',
  'LFO',
  'MDO_MGO',
  'LNG',
  'LPG_PROPANE',
  'LPG_BUTANE',
  'METHANOL',
  'ETHANOL',
];

export const FUEL_EMISSIONS_SHIP_TYPES: readonly CiiShipType[] = [
  'bulk_carrier',
  'tanker',
  'container',
  'general_cargo',
  'ro_ro_passenger',
  'cruise_passenger',
];

/** Where each number on the screen comes from. Shown next to the result. */
export const FUEL_EMISSIONS_SOURCES = {
  cf: 'IMO MEPC.364(79), 2022 Guidelines on the method of calculation of the attained EEDI, Table 1',
  attained: 'IMO MEPC.352(78), CII Guidelines G1',
  reference: 'IMO MEPC.353(78), CII Reference Lines Guidelines G2',
  reduction: 'IMO MEPC.338(76) and MEPC.400(83), CII Reduction Factor Guidelines G3',
  rating: 'IMO MEPC.354(78), CII Rating Guidelines G4',
} as const;

export interface FuelEntry {
  readonly fuel: MarineFuel;
  /** Tonnes burned in the period, as entered by the user. */
  readonly tonnes: number;
}

export interface FuelEmissionsInput {
  readonly entries: readonly FuelEntry[];
  /** Nautical miles sailed in the same period. Optional: without it no CII is computed. */
  readonly distanceNm?: number | null;
  readonly shipType?: CiiShipType | null;
  /** DWT or GT, depending on the ship type (see `referenceLineParams`). */
  readonly capacity?: number | null;
  /** Calendar year of the period, for the reduction factor Z. */
  readonly year: number;
}

export interface FuelEmissionsLine {
  readonly fuel: MarineFuel;
  readonly tonnes: number;
  readonly cf: number;
  readonly co2Tonnes: number;
}

export interface FuelEmissionsCii {
  readonly capacityMetric: 'DWT' | 'GT';
  readonly attained: number;
  readonly required: number;
  readonly reference: number;
  readonly z: number;
  readonly zSource: 'adopted' | 'extrapolated' | 'override';
  readonly grade: CiiGrade;
}

export interface FuelEmissionsResult {
  readonly lines: readonly FuelEmissionsLine[];
  readonly totalFuelTonnes: number;
  readonly totalCo2Tonnes: number;
  /** Null when distance, ship type or capacity is missing. */
  readonly cii: FuelEmissionsCii | null;
  /** Which inputs are missing for the CII part. Empty when the CII was computed. */
  readonly missingForCii: readonly ('distance' | 'shipType' | 'capacity')[];
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function isPositive(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Returns null when no fuel is entered. Entries with zero, negative or non-finite tonnes are
 * dropped; two entries of the same fuel are added together.
 */
export function computeFuelEmissions(input: FuelEmissionsInput): FuelEmissionsResult | null {
  const byFuel = new Map<MarineFuel, number>();
  for (const entry of input.entries) {
    if (!isPositive(entry.tonnes)) continue;
    if (!(entry.fuel in FUEL_CF)) continue;
    byFuel.set(entry.fuel, (byFuel.get(entry.fuel) ?? 0) + entry.tonnes);
  }
  if (byFuel.size === 0) return null;

  const lines: FuelEmissionsLine[] = [];
  let totalFuel = 0;
  let totalCo2 = 0;
  for (const fuel of FUEL_EMISSIONS_FUELS) {
    const tonnes = byFuel.get(fuel);
    if (tonnes === undefined) continue;
    const cf = FUEL_CF[fuel];
    const co2 = tonnes * cf;
    totalFuel += tonnes;
    totalCo2 += co2;
    lines.push({ fuel, tonnes: round(tonnes, 3), cf, co2Tonnes: round(co2, 3) });
  }

  const missing: ('distance' | 'shipType' | 'capacity')[] = [];
  if (!isPositive(input.distanceNm)) missing.push('distance');
  if (!input.shipType) missing.push('shipType');
  if (!isPositive(input.capacity)) missing.push('capacity');

  let cii: FuelEmissionsCii | null = null;
  if (missing.length === 0 && input.shipType && isPositive(input.capacity) && isPositive(input.distanceNm)) {
    const params = referenceLineParams(input.shipType, input.capacity);
    const reference = ciiReference(input.shipType, input.capacity);
    const { z, source } = zFactor(input.year);
    const required = reference * (1 - z / 100);
    const attained = (totalCo2 * 1_000_000) / (input.capacity * input.distanceNm);
    cii = {
      capacityMetric: params.capacityMetric,
      attained: round(attained, 3),
      required: round(required, 3),
      reference: round(reference, 3),
      z,
      zSource: source,
      grade: gradeCii(input.shipType, attained, required),
    };
  }

  return {
    lines,
    totalFuelTonnes: round(totalFuel, 3),
    totalCo2Tonnes: round(totalCo2, 3),
    cii,
    missingForCii: missing,
  };
}
