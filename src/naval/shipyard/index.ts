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
import type { ExtraViewKind, PhotoPixels, SegmentFailure, ShipyardInput } from './types';
import { resolveViews, sisterTagOf, type ResolvedViews } from './views';

export type SurfaceRegion = 'nearSide' | 'farSide' | 'bow' | 'stern' | 'underwaterAndDecks';

export interface SurfaceProvenanceItem {
  readonly region: SurfaceRegion;
  readonly source: 'photo' | 'sister' | 'rule';
  readonly view?: 'primary' | ExtraViewKind;
  readonly sisterName?: string;
  /** Canonical label `"kardeş gemi: <ad>"` when `source === 'sister'`. */
  readonly sisterTag?: string;
}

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
  /** Provenance of every surface region; sister-ship views carry `"kardeş gemi: <ad>"`. */
  readonly surfaceOrigins?: readonly SurfaceProvenanceItem[];
  /** True when the far side comes from an uploaded opposite-side photo instead of mirroring. */
  readonly farFromPhoto?: boolean;
  /** Count of this ship's own photos used in the build (sister-ship photos are never counted). */
  readonly ownPhotoCount?: number;
  /** Names of sister ships whose confirmed photos contributed to any surface. */
  readonly sisterShips?: readonly string[];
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

function buildSurfaceOrigins(views: ResolvedViews, hasAngledBow: boolean): readonly SurfaceProvenanceItem[] {
  const item = (
    region: SurfaceRegion,
    view: 'primary' | ExtraViewKind | undefined,
    sisterName: string | null,
    isRule = false,
  ): SurfaceProvenanceItem => {
    if (isRule) return { region, source: 'rule' };
    if (sisterName) return { region, source: 'sister', view, sisterName, sisterTag: sisterTagOf(sisterName) };
    return { region, source: 'photo', view };
  };

  const nearSide = item('nearSide', 'primary', views.primarySisterName);
  const farSide = views.otherSide
    ? item('farSide', 'otherSide', views.otherSide.sisterName)
    : views.primarySisterName
      ? item('farSide', 'primary', views.primarySisterName)
      : item('farSide', undefined, null, true);
  const bow = views.bow
    ? item('bow', 'bow', views.bow.sisterName)
    : hasAngledBow
      ? item('bow', 'primary', views.primarySisterName)
      : item('bow', undefined, null, true);
  const stern = views.stern
    ? item('stern', 'stern', views.stern.sisterName)
    : item('stern', undefined, null, true);

  return [nearSide, farSide, bow, stern, { region: 'underwaterAndDecks', source: 'rule' }];
}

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
  const initialMeasure = measureShip(input, mask, KIND_RULES[input.kind].houseWidth);
  const resolved = resolveViews(input, initialMeasure);
  if (!resolved.ok) return resolved;
  const { views } = resolved;
  const boats = findLifeboats(input, mask, initialMeasure);
  const ship = solveShip(input, mask, boats, views);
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
      texture: shipTexture(input, mask, ship, findLettering(input, mask, ship), views),
      mask,
      proof: proveShip(input, ship),
      measured: summary(ship, beamM),
      lights: navigationLights(ship, lengthM, beamM),
      bridge: bridge && { y0: bridge.y0, y1: bridge.y1 },
      surfaceOrigins: buildSurfaceOrigins(views, ship.measured.sin > 0.16),
      farFromPhoto: views.otherSide !== null,
      ownPhotoCount: views.ownPhotoCount,
      sisterShips: views.sisterShips,
    },
  };
}

/** The buffers a worker can hand over instead of copying. */
export const shipBuffers = (ship: ShipModel): ArrayBuffer[] =>
  [ship.vertices, ship.indices, ship.cardVertices, ship.cardIndices, ship.lines, ship.texture.near, ship.texture.far, ship.mask].map(
    (a) => a.buffer as ArrayBuffer,
  );
