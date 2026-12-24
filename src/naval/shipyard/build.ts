/** Puts the ship together, and solves the one thing a single photo cannot show: how wide the house is. */
import { buildLifeboats, buildMasts, buildMooringGear, type Mast } from './fittings';
import { buildHouse, planBlocks, type BoatPlace, type Block } from './house';
import { BULWARK_M, buildHull, hullShape, type HullShape } from './hull';
import { mix } from './maths';
import { measureShip, type Measurement } from './measure';
import { MeshBuilder } from './mesh';
import { KIND_RULES } from './rules';
import type { PixelBox, ShipyardInput } from './types';

export interface BuiltShip {
  readonly mesh: MeshBuilder;
  readonly cards: MeshBuilder;
  /** Vertex pairs of the wireframe. */
  readonly lines: number[];
  readonly measured: Measurement;
  readonly hull: HullShape;
  readonly blocks: readonly Block[];
  readonly masts: readonly Mast[];
  readonly boats: readonly BoatPlace[];
  readonly houseWidth: number;
  readonly volumes: { readonly under: number; readonly side: number; readonly house: number };
  readonly blockCoefficient: number;
  readonly grossTonnage: number;
  /** Highest point above the water. */
  readonly airDraftM: number;
}

/** International Convention on Tonnage Measurement of Ships 1969: GT = V (0.2 + 0.02 log10 V). */
export const grossTonnageOf = (volume: number): number => volume * (0.2 + 0.02 * Math.log10(volume));

/** `fullness` 0..1 moves the unseen width and the hull's flare together within the rules of the kind. */
export function assembleShip(input: ShipyardInput, mask: Uint8Array, boatBoxes: readonly PixelBox[], fullness: number): BuiltShip {
  const rules = KIND_RULES[input.kind];
  const { lengthM: L, beamM: B, draftM: T } = input.particulars;
  const houseWidth = mix(rules.houseWidthRange[0], rules.houseWidthRange[1], fullness);
  const o = measureShip(input, mask, houseWidth);
  const hull = hullShape(input, o, rules, fullness);
  const mesh = new MeshBuilder();
  const cards = new MeshBuilder();
  const lines: number[] = [];

  /** A point takes the photo's pixel at its own place; the far side takes its mirror image's. */
  const photoUv = (p: readonly number[]): [number, number] => {
    const u = o.column(p[0], Math.abs(p[2]));
    const y = o.waterRow(u) - Math.max(0.35, p[1]) * o.scale;
    return [(u + 0.5) / input.width, (y + 0.5) / input.height];
  };
  const nearSide = input.bowTo === 'left' ? -1 : 1;
  const farSide = (z: number) => (z * nearSide < 0 ? 0.5 : 0);

  const volume = buildHull(mesh, lines, input, mask, o, hull, photoUv, farSide);
  const blocks = planBlocks(input, o, hull, rules, houseWidth);
  const boats = boatBoxes.map((b) => ({
    x0: o.along(b[2], B / 2),
    x1: o.along(b[0], B / 2),
    y0: (o.waterRow(b[0]) - b[3]) / o.scale,
    y1: (o.waterRow(b[0]) - b[1]) / o.scale,
  }));
  const house = buildHouse(mesh, lines, input, o, blocks, boats, photoUv, farSide);
  buildLifeboats(mesh, B, boats, photoUv, farSide);
  buildMooringGear(mesh, input, o, hull);
  const masts = buildMasts(cards, input, mask, o, hull, blocks);

  const meanSide = hull.hasForecastle ? (o.bowHeight + o.sternHeight) / 2 : o.bowHeight;
  const volumes = { under: volume.under, side: volume.above * (1 - BULWARK_M / meanSide), house };
  return {
    mesh,
    cards,
    lines,
    measured: o,
    hull,
    blocks,
    masts,
    boats,
    houseWidth,
    volumes,
    blockCoefficient: volume.under / (L * B * T),
    grossTonnage: grossTonnageOf(volumes.under + volumes.side + volumes.house),
    airDraftM: Math.max(...masts.map((d) => d.y1), ...blocks.map((p) => p.y1), o.bowHeight),
  };
}

/**
 * The official tonnage solves the unseen width: the one that gives the right enclosed volume, never
 * outside what the kind allows. Without a tonnage the middle of the range is taken.
 */
export function solveShip(input: ShipyardInput, mask: Uint8Array, boatBoxes: readonly PixelBox[]): BuiltShip {
  const target = input.particulars.grossTonnage;
  if (!target) return assembleShip(input, mask, boatBoxes, 0.6);
  let a = 0;
  let b = 1;
  for (let i = 0; i < 5; i++) {
    const m = (a + b) / 2;
    if (assembleShip(input, mask, boatBoxes, m).grossTonnage < target) a = m;
    else b = m;
  }
  return assembleShip(input, mask, boatBoxes, (a + b) / 2);
}
