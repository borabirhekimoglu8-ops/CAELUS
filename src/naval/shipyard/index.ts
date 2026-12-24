/** From pixels, a line and the official particulars to a finished ship. Pure: runs in a worker, on the page or in a test. */
import { solveShip, type BuiltShip } from './build';
import { findLettering, findLifeboats } from './details';
import type { Mast } from './fittings';
import { measureShip } from './measure';
import { proveShip, type Proof } from './proof';
import { KIND_RULES } from './rules';
import { segmentShip } from './segment';
import { shipTexture, type ShipTexture } from './texture';
import type { SegmentFailure, ShipyardInput } from './types';

/** Everything the drawing, the proof sheet and the export need; made of plain data, so a worker can hand it over. */
export interface ShipModel {
  /** Interleaved, `VERTEX_STRIDE` floats each (see `mesh.ts`). */
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly cardVertices: Float32Array;
  readonly cardIndices: Uint32Array;
  readonly lines: Uint32Array;
  readonly texture: ShipTexture;
  readonly mask: Uint8Array;
  readonly proof: Proof;
  readonly measured: {
    readonly cameraAngleDeg: number;
    readonly bowHeightM: number;
    readonly sternHeightM: number;
    readonly deckCount: number;
    readonly funnelCount: number;
    readonly lifeboatCount: number;
    readonly houseBeamM: number;
    readonly airDraftM: number;
  };
  readonly masts: readonly Mast[];
}

export type BuildResult = { readonly ok: true; readonly ship: ShipModel } | { readonly ok: false; readonly reason: SegmentFailure };

const summary = (ship: BuiltShip, beamM: number): ShipModel['measured'] => ({
  cameraAngleDeg: (ship.measured.angle * 180) / Math.PI,
  bowHeightM: ship.measured.bowHeight,
  sternHeightM: ship.measured.sternHeight,
  deckCount: new Set(ship.blocks.filter((b) => !b.funnel).map((b) => b.y0)).size,
  funnelCount: new Set(ship.blocks.filter((b) => b.funnel).map((b) => Math.round((b.front[0] + b.back[0]) / 8))).size,
  lifeboatCount: ship.boats.length,
  houseBeamM: beamM * ship.houseWidth,
  airDraftM: ship.airDraftM,
});

export function buildShip(input: ShipyardInput): BuildResult {
  const cut = segmentShip(input, input.waterline);
  if (!cut.ok) return cut;
  const { mask } = cut;
  const boats = findLifeboats(input, mask, measureShip(input, mask, KIND_RULES[input.kind].houseWidth));
  const ship = solveShip(input, mask, boats);
  return {
    ok: true,
    ship: {
      vertices: new Float32Array(ship.mesh.vertices),
      indices: new Uint32Array(ship.mesh.indices),
      cardVertices: new Float32Array(ship.cards.vertices),
      cardIndices: new Uint32Array(ship.cards.indices),
      lines: new Uint32Array(ship.lines),
      texture: shipTexture(input, mask, ship, findLettering(input, mask, ship)),
      mask,
      proof: proveShip(input, ship),
      measured: summary(ship, input.particulars.beamM),
      masts: ship.masts,
    },
  };
}

/** The buffers a worker can hand over instead of copying. */
export const shipBuffers = (ship: ShipModel): ArrayBuffer[] =>
  [ship.vertices, ship.indices, ship.cardVertices, ship.cardIndices, ship.lines, ship.texture.near, ship.texture.far, ship.mask].map(
    (a) => a.buffer as ArrayBuffer,
  );
