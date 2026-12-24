/** From pixels, a line and the official particulars to a finished ship. Pure: runs in a worker, on the page or in a test. */
import { solveShip, type BuiltShip } from './build';
import { findLettering, findLifeboats } from './details';
import { creaseEdges } from './edges';
import { bridgeDeck, navigationLights, type NavigationLight } from './lights';
import { measureShip } from './measure';
import { proveShip, type Proof } from './proof';
import { KIND_RULES } from './rules';
import { segmentShip } from './segment';
import { shipTexture, type ShipTexture } from './texture';
import type { PhotoPixels, SegmentFailure, ShipyardInput } from './types';

/** Everything the drawing, the proof sheet and the export need; made of plain data, so a worker can hand it over. */
export interface ShipModel {
  /** Interleaved, `VERTEX_STRIDE` floats each (see `mesh.ts`). */
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly cardVertices: Float32Array;
  readonly cardIndices: Uint32Array;
  /** Vertex pairs of the wireframe. */
  readonly lines: Uint32Array;
  readonly lengthM: number;
  readonly beamM: number;
  readonly draftM: number;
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
  readonly lights: readonly NavigationLight[];
  /** Heights of the bridge deck; its windows stay dark at night. */
  readonly bridge: { readonly y0: number; readonly y1: number } | null;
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

export type OutlineResult = { readonly ok: true; readonly mask: Uint8Array } | { readonly ok: false; readonly reason: SegmentFailure };

/** Only the ship's edge in the photo, for showing it while the line is being drawn. */
export function outlineShip(input: PhotoPixels & Pick<ShipyardInput, 'waterline'>): OutlineResult {
  const cut = segmentShip(input, input.waterline);
  return cut.ok ? { ok: true, mask: cut.mask } : cut;
}

export function buildShip(input: ShipyardInput): BuildResult {
  const cut = segmentShip(input, input.waterline);
  if (!cut.ok) return cut;
  const { mask } = cut;
  const boats = findLifeboats(input, mask, measureShip(input, mask, KIND_RULES[input.kind].houseWidth));
  const ship = solveShip(input, mask, boats);
  const { lengthM, beamM, draftM } = input.particulars;
  const vertices = new Float32Array(ship.mesh.vertices);
  const indices = new Uint32Array(ship.mesh.indices);
  const bridge = bridgeDeck(ship);
  return {
    ok: true,
    ship: {
      vertices,
      indices,
      cardVertices: new Float32Array(ship.cards.vertices),
      cardIndices: new Uint32Array(ship.cards.indices),
      lines: creaseEdges(vertices, indices, new Uint32Array(ship.lines)),
      lengthM,
      beamM,
      draftM,
      texture: shipTexture(input, mask, ship, findLettering(input, mask, ship)),
      mask,
      proof: proveShip(input, ship),
      measured: summary(ship, beamM),
      lights: navigationLights(ship, lengthM, beamM),
      bridge: bridge && { y0: bridge.y0, y1: bridge.y1 },
    },
  };
}

/** The buffers a worker can hand over instead of copying. */
export const shipBuffers = (ship: ShipModel): ArrayBuffer[] =>
  [ship.vertices, ship.indices, ship.cardVertices, ship.cardIndices, ship.lines, ship.texture.near, ship.texture.far, ship.mask].map(
    (a) => a.buffer as ArrayBuffer,
  );
