/** What the shipyard needs for one ship: its photo, the three points on it, any extra views, and the ship built from them. All on this device. */
import { get, set } from 'idb-keyval';
import type { HullArchetype } from '../../contracts/fleetStudioTypes';
import { vesselCategoryToHullArchetype } from '../../contracts/fleetStudioTypes';
import { vesselCategoryFromShipTypeText } from '../../domain/onboarding/shipTypeText';
import type { BuildResult, ShipModel } from '../../naval/shipyard';
import { buildShipOffPage } from '../../naval/shipyard/client';
import type { BrushDot, ExtraViewInput, ExtraViewKind, PhotoPixels, ShipKind, ShipParticulars, ShipyardInput } from '../../naval/shipyard/types';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The three points as shares of the photo's width and height, so they fit whatever size it is read at. */
export interface PhotoLine {
  readonly bow: Point;
  readonly stern: Point;
  /** Near front corner of the superstructure. */
  readonly corner: Point;
  /** Brush strokes: this is ship, this is not. The radius is a share of the width. */
  readonly add: readonly (Point & { r: number })[];
  readonly remove: readonly (Point & { r: number })[];
}

export const FIRST_LINE: PhotoLine = {
  bow: { x: 0.14, y: 0.68 }, stern: { x: 0.86, y: 0.68 }, corner: { x: 0.36, y: 0.5 }, add: [], remove: [],
};

export const END_VIEW_LINE: PhotoLine = {
  bow: { x: 0.28, y: 0.68 }, stern: { x: 0.72, y: 0.68 }, corner: { x: 0.5, y: 0.46 }, add: [], remove: [],
};

export interface StoredExtraView {
  readonly view: ExtraViewKind;
  readonly blob: Blob;
  readonly line: PhotoLine;
  readonly sisterConfirmed?: boolean;
  readonly sisterOf?: string | null;
}

export interface StoredLine {
  readonly line: PhotoLine;
  readonly kind: ShipKind;
  readonly sisterConfirmed?: boolean;
  readonly sisterOf?: string | null;
  /** Kept here when the primary photo is of a sister ship, so it is never stored as this ship's own photo. */
  readonly primaryBlob?: Blob | null;
  readonly extraViews?: readonly StoredExtraView[];
}

const lineKey = (imo: string) => `caelus:shipyard-line:${imo}`;

export const saveLine = (imo: string, stored: StoredLine): Promise<void> => set(lineKey(imo), stored);
export async function loadLine(imo: string): Promise<StoredLine | null> {
  try {
    return ((await get(lineKey(imo))) as StoredLine | undefined) ?? null;
  } catch {
    return null;
  }
}

/** The shipyard's three sets of rules; null when nobody has said what kind of ship it is. */
export function kindOfType(text: string | null | undefined, hull?: HullArchetype): ShipKind | null {
  if (text && /\btug\b|pilot|icebreaker|patrol|research|supply|offshore|rescue|dredg/i.test(text)) return 'service';
  const category = vesselCategoryFromShipTypeText(text);
  const shape = category ? vesselCategoryToHullArchetype(category) : text === null ? undefined : hull;
  if (!shape) return null;
  return shape === 'CARGO_TANKER' ? 'cargo' : shape === 'TUG_PILOT' ? 'service' : 'passenger';
}

/** The widest a photo is worked on; finer pixels do not make the measured edge better, only slower. */
const WORK_WIDTH = 960;

/** Reads a photo's pixels. Throws when the browser cannot open the picture. */
export async function readPhoto(photo: Blob): Promise<PhotoPixels> {
  const bitmap = await createImageBitmap(photo);
  const width = Math.min(WORK_WIDTH, bitmap.width);
  const height = Math.round((bitmap.height * width) / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d canvas');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}

function mirror({ width, height, rgba }: PhotoPixels): PhotoPixels {
  const from = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height);
  const to = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[y * width + x] = from[y * width + width - 1 - x];
  return { width, height, rgba: new Uint8ClampedArray(to.buffer) };
}

export function yardExtraInput(
  photo: PhotoPixels,
  view: ExtraViewKind,
  line: PhotoLine,
  sister?: { readonly sisterConfirmed?: boolean; readonly sisterOf?: string | null },
): ExtraViewInput {
  const { width: w, height: h } = photo;
  const at = (p: Point) => ({ x: p.x * w, y: p.y * h });
  const dots = (list: PhotoLine['add']) => list.map((d): BrushDot => [at(d).x, at(d).y, d.r * w]);
  const [bow, stern] = [at(line.bow), at(line.stern)];
  return {
    ...photo,
    view,
    waterline: { bowX: bow.x, bowY: bow.y, sternX: stern.x, sternY: stern.y, add: dots(line.add), remove: dots(line.remove) },
    ...(sister?.sisterOf ? { sisterConfirmed: sister.sisterConfirmed, sisterOf: sister.sisterOf } : {}),
  };
}

export interface YardInputOptions {
  readonly sisterConfirmed?: boolean;
  readonly sisterOf?: string | null;
  readonly extraViews?: readonly ExtraViewInput[];
}

/** The shipyard works with the bow at the left; a photo taken the other way is turned here, and the user never notices. */
export function yardInput(
  photo: PhotoPixels,
  line: PhotoLine,
  particulars: ShipParticulars,
  kind: ShipKind,
  opts?: YardInputOptions,
): ShipyardInput {
  const turned = line.bow.x > line.stern.x;
  const { width: w, height: h } = photo;
  const at = (p: Point) => ({ x: (turned ? 1 - p.x : p.x) * w, y: p.y * h });
  const dots = (list: PhotoLine['add']) => list.map((d): BrushDot => [at(d).x, at(d).y, d.r * w]);
  const [bow, stern] = [at(line.bow), at(line.stern)];
  return {
    ...(turned ? mirror(photo) : photo),
    kind,
    particulars,
    waterline: { bowX: bow.x, bowY: bow.y, sternX: stern.x, sternY: stern.y, add: dots(line.add), remove: dots(line.remove) },
    corner: at(line.corner),
    bowTo: turned ? 'right' : 'left',
    ...(opts?.sisterOf ? { sisterConfirmed: opts.sisterConfirmed, sisterOf: opts.sisterOf } : {}),
    ...(opts?.extraViews?.length ? { extraViews: opts.extraViews } : {}),
  };
}

export interface YardBuildMetrics {
  readonly buildMs: number;
  readonly triangles: number;
  /** Live browser Resource Timing delta across the build; null when Resource Timing is unavailable. */
  readonly measuredNetworkCalls: number | null;
}

/** Ships already built in this visit; the last few only, since each holds its whole skin. */
const built = new Map<string, ShipModel>();
const metrics = new Map<string, YardBuildMetrics>();
const KEEP = 3;

export const builtShip = (imo: string): ShipModel | null => built.get(imo) ?? null;
export const builtMetrics = (imo: string): YardBuildMetrics | null => metrics.get(imo) ?? null;
export function forgetShip(imo: string): void {
  built.delete(imo);
  metrics.delete(imo);
}

const resourceCount = (): number | null => {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return null;
  try {
    return performance.getEntriesByType('resource').filter((e) => !e.name.startsWith('blob:') && !e.name.startsWith('data:')).length;
  } catch {
    return null;
  }
};

/** Builds the ship and remembers it with its live timing and network measurement. */
export async function layDown(imo: string, input: ShipyardInput): Promise<BuildResult> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const resBefore = resourceCount();
  const result = await buildShipOffPage(input);
  const elapsed = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started));
  const resAfter = resourceCount();
  if (result.ok) {
    built.delete(imo);
    built.set(imo, result.ship);
    metrics.set(imo, {
      buildMs: elapsed,
      triangles: (result.ship.indices.length + result.ship.cardIndices.length) / 3,
      measuredNetworkCalls: resBefore !== null && resAfter !== null ? Math.max(0, resAfter - resBefore) : null,
    });
    for (const old of [...built.keys()].slice(0, -KEEP)) {
      built.delete(old);
      metrics.delete(old);
    }
  }
  return result;
}
