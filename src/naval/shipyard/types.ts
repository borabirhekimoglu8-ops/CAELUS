/**
 * CAELUS Shipyard: builds a ship on the user's own device from its official particulars, naval
 * rules and its own photo. No AI model, no library, no network call.
 * Axes: +x bow, +y up, +z starboard, metres, y = 0 at the waterline.
 */

export type ShipKind = 'passenger' | 'cargo' | 'service';

/** What the official or open record says. Gross tonnage may be unknown. */
export interface ShipParticulars {
  readonly lengthM: number;
  readonly beamM: number;
  readonly draftM: number;
  readonly grossTonnage: number | null;
}

/** The line the user draws along the water, in photo pixels. */
export interface Waterline {
  readonly bowX: number;
  readonly bowY: number;
  readonly sternX: number;
  readonly sternY: number;
  /** Brush strokes that say "this is ship" or "this is not", as [x, y, radius]. */
  readonly add?: readonly BrushDot[];
  readonly remove?: readonly BrushDot[];
}

export type BrushDot = readonly [x: number, y: number, radius: number];

/** A pixel box: left, top, right, bottom. */
export type PixelBox = readonly [x0: number, y0: number, x1: number, y1: number];

export interface PhotoPixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

export type ExtraViewKind = 'otherSide' | 'bow' | 'stern';

export interface ExtraViewInput extends PhotoPixels {
  readonly view: ExtraViewKind;
  /** Waterline drawn on this photo: bow-to-stern for `otherSide`, across the hull at the water for `bow`/`stern`. */
  readonly waterline: Waterline;
  /** Must be `true` before a sister-ship photo is accepted. */
  readonly sisterConfirmed?: boolean;
  /** Name of the sister ship when this photo is not of the ship itself. */
  readonly sisterOf?: string | null;
}

export interface ShipyardInput extends PhotoPixels {
  readonly kind: ShipKind;
  readonly particulars: ShipParticulars;
  /** The bow is always at the left of the pixels; a photo the other way is mirrored before it gets here. */
  readonly waterline: Waterline;
  /** Near front corner of the superstructure. Without it the photo is taken as straight from the side. */
  readonly corner?: { readonly x: number; readonly y: number };
  /** Which way the bow pointed in the photo before mirroring; the near side is port when it pointed left. */
  readonly bowTo: 'left' | 'right';
  /** Must be `true` before a sister-ship primary photo is accepted. */
  readonly sisterConfirmed?: boolean;
  /** Name of the sister ship when the primary photo is not of the ship itself. */
  readonly sisterOf?: string | null;
  /** Additional views (opposite side, bow, stern) that update only those surfaces and re-solve tonnage. */
  readonly extraViews?: readonly ExtraViewInput[];
}

export type SegmentFailure =
  /** One end of the ship is outside the picture. */
  | 'end-out-of-frame'
  /** The ship's own colours cannot be told from the background. */
  | 'no-edge'
  /** A sister-ship photo was supplied without explicit user confirmation and sister ship name. */
  | 'sister-unconfirmed';
