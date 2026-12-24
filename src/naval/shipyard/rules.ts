/** Naval rules and the proof's tolerances. One place, fixed: never widened to turn a ship green. */
import type { ShipKind } from './types';

export interface KindRules {
  /** Block coefficient a ship of this kind can have. */
  readonly block: readonly [min: number, max: number];
  /** Length of the bow entrance and the stern run at the waterline, as shares of the length. */
  readonly entrance: number;
  readonly run: number;
  /** Superstructure width as a share of the beam, before the tonnage is solved, and its possible range. */
  readonly houseWidth: number;
  readonly houseWidthRange: readonly [min: number, max: number];
  /** Upper decks are narrower than the lower ones by this share. */
  readonly upperWidth: number;
  readonly deckHeightM: number;
}

export const KIND_RULES: Readonly<Record<ShipKind, KindRules>> = {
  passenger: { block: [0.5, 0.7], entrance: 0.36, run: 0.3, houseWidth: 1, houseWidthRange: [0.86, 1], upperWidth: 0.8, deckHeightM: 2.75 },
  cargo: { block: [0.68, 0.88], entrance: 0.2, run: 0.22, houseWidth: 0.86, houseWidthRange: [0.7, 0.9], upperWidth: 0.86, deckHeightM: 2.8 },
  service: { block: [0.48, 0.72], entrance: 0.32, run: 0.26, houseWidth: 0.8, houseWidthRange: [0.7, 0.9], upperWidth: 0.8, deckHeightM: 2.75 },
};

export const PROOF_TOLERANCE = {
  /** Built length against the official length. */
  length: 0.04,
  /** Gross tonnage: within this it holds. */
  tonnageHolds: 0.1,
  /** Within this it holds roughly; beyond it the ship does not match its record. */
  tonnageRoughly: 0.2,
} as const;
