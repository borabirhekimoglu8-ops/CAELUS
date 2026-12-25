/**
 * Additional views of the same ship — or, after explicit user confirmation, of a named sister ship:
 *   - `otherSide`: measures and skins the far side instead of mirroring the near side;
 *   - `bow` / `stern`: measures end-on superstructure breadth and flare/transom fullness, and paints
 *     only the forward or after surfaces seen in that view.
 */
import { clamp, median, type Vec3 } from './maths';
import { measureShip, type Measurement } from './measure';
import { SOURCE, type Source } from './mesh';
import { KIND_RULES } from './rules';
import { segmentShip } from './segment';
import type { BrushDot, ExtraViewInput, ExtraViewKind, PhotoPixels, SegmentFailure, ShipyardInput, Waterline } from './types';

export const sisterTagOf = (name: string): string => `kardeş gemi: ${name.trim()}`;

export interface EndSample {
  readonly colour: Vec3;
  readonly glazed: boolean;
  readonly source: Source;
}

export interface ResolvedEndView {
  readonly view: 'bow' | 'stern';
  readonly source: Source;
  readonly sisterName: string | null;
  /** Superstructure width as a share of the hull beam, measured in the end-on silhouette. */
  readonly houseWidthShare: number | null;
  /** Cross-sectional fullness of the hull above the waterline (0.5..0.96). */
  readonly hullCrossFullness: number;
  readonly sample: (yM: number, zM: number) => EndSample;
}

export interface ResolvedOtherSideView {
  readonly photo: PhotoPixels;
  readonly mask: Uint8Array;
  readonly measured: Measurement;
  readonly source: Source;
  readonly sisterName: string | null;
  readonly photoUv: (p: readonly number[]) => [number, number];
}

export interface ResolvedViews {
  readonly primarySource: Source;
  readonly primarySisterName: string | null;
  readonly otherSide: ResolvedOtherSideView | null;
  readonly bow: ResolvedEndView | null;
  readonly stern: ResolvedEndView | null;
  readonly ownPhotoCount: number;
  readonly sisterShips: readonly string[];
}

export type ResolveViewsResult =
  | { readonly ok: true; readonly views: ResolvedViews }
  | { readonly ok: false; readonly reason: SegmentFailure };

function parseSister(
  sisterOf: string | null | undefined,
  confirmed: boolean | undefined,
): { readonly ok: true; readonly name: string | null; readonly source: Source } | { readonly ok: false } {
  if (sisterOf === undefined || sisterOf === null || sisterOf.trim() === '') {
    if (confirmed) return { ok: false };
    return { ok: true, name: null, source: SOURCE.photo };
  }
  const clean = sisterOf.trim();
  if (!confirmed || clean.length < 2) return { ok: false };
  return { ok: true, name: clean, source: SOURCE.sister };
}

function mirrorPixels({ width, height, rgba }: PhotoPixels): PhotoPixels {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + (width - 1 - x)) * 4;
      const to = (y * width + x) * 4;
      out[to] = rgba[from];
      out[to + 1] = rgba[from + 1];
      out[to + 2] = rgba[from + 2];
      out[to + 3] = rgba[from + 3];
    }
  }
  return { width, height, rgba: out };
}

function orientBowLeft(view: ExtraViewInput): { readonly photo: PhotoPixels; readonly waterline: Waterline } {
  const { waterline: w, width } = view;
  if (w.bowX <= w.sternX) return { photo: view, waterline: w };
  const flipDots = (dots?: readonly BrushDot[]) => dots?.map(([x, y, r]): BrushDot => [width - x, y, r]);
  return {
    photo: mirrorPixels(view),
    waterline: {
      bowX: width - w.bowX,
      bowY: w.bowY,
      sternX: width - w.sternX,
      sternY: w.sternY,
      add: flipDots(w.add),
      remove: flipDots(w.remove),
    },
  };
}

function buildEndView(
  view: ExtraViewInput & { readonly view: 'bow' | 'stern' },
  mask: Uint8Array,
  input: ShipyardInput,
  sideHeightRefM: number,
  source: Source,
  sisterName: string | null,
): ResolvedEndView {
  const { width: w, height: h, rgba, waterline: line } = view;
  const { beamM: B } = input.particulars;
  const rules = KIND_RULES[input.kind];
  const leftX = Math.min(line.bowX, line.sternX);
  const rightX = Math.max(line.bowX, line.sternX);
  const slope = (line.sternY - line.bowY) / ((line.sternX - line.bowX) || 1);
  const waterRow = (u: number) => line.bowY + (u - line.bowX) * slope;

  let minU = w;
  let maxU = 0;
  for (let x = 0; x < w; x++) {
    const wy = waterRow(x);
    for (let y = 0; y < Math.min(h, Math.ceil(wy)); y++) {
      if (mask[y * w + x]) {
        minU = Math.min(minU, x);
        maxU = Math.max(maxU, x);
        break;
      }
    }
  }
  if (maxU <= minU + 4) {
    minU = Math.max(0, Math.floor(leftX));
    maxU = Math.min(w - 1, Math.ceil(rightX));
  }
  const beamPx = Math.max(8, maxU - minU);
  const scale = beamPx / Math.max(1, B);
  const midU = (minU + maxU) / 2;

  // Measure hull cross-section fullness below sideHeightRefM and superstructure width above it.
  const hullTopPx = Math.max(4, sideHeightRefM * scale);
  let hullMaskCells = 0;
  let hullBandCells = 0;
  const houseWidths: number[] = [];

  for (let step = 1; step <= 20; step++) {
    const dy = (step / 20) * hullTopPx;
    for (let x = minU; x <= maxU; x++) {
      const row = Math.round(waterRow(x) - dy);
      if (row >= 0 && row < h) {
        hullBandCells++;
        if (mask[row * w + x]) hullMaskCells++;
      }
    }
  }
  for (let level = 1; level <= 8; level++) {
    const yM = sideHeightRefM + level * (rules.deckHeightM * 0.65);
    const dy = yM * scale;
    let l = w;
    let r = -1;
    for (let x = minU; x <= maxU; x++) {
      const row = Math.round(waterRow(x) - dy);
      if (row >= 0 && row < h && mask[row * w + x]) {
        l = Math.min(l, x);
        r = Math.max(r, x);
      }
    }
    if (r - l > beamPx * 0.25) houseWidths.push((r - l) / beamPx);
  }

  const rawHouseShare = houseWidths.length >= 2 ? median(houseWidths) : null;
  const houseWidthShare =
    rawHouseShare === null ? null : clamp(rawHouseShare, rules.houseWidthRange[0], rules.houseWidthRange[1]);
  const hullCrossFullness = clamp(hullBandCells > 0 ? hullMaskCells / hullBandCells : 0.78, 0.52, 0.96);

  // Precompute nearest masked pixel per row so edges never sample sky or water.
  const rowBounds = new Int16Array(h * 2).fill(-1);
  for (let y = 0; y < h; y++) {
    let l = -1;
    let r = -1;
    for (let x = minU; x <= maxU; x++) {
      if (mask[y * w + x]) {
        if (l < 0) l = x;
        r = x;
      }
    }
    rowBounds[y * 2] = l;
    rowBounds[y * 2 + 1] = r;
  }

  // Looking at the bow (+x), starboard (+z) is on the viewer's left; looking at the stern (-x), starboard (+z) is on the right.
  const zDir = view.view === 'bow' ? -1 : 1;

  const sample = (yM: number, zM: number): EndSample => {
    const targetU = Math.round(midU + zM * zDir * scale);
    const targetRow = clamp(Math.round(waterRow(clamp(targetU, 0, w - 1)) - Math.max(0.35, yM) * scale), 0, h - 1);
    let bestRow = targetRow;
    if (rowBounds[bestRow * 2] < 0) {
      for (let d = 1; d < 28; d++) {
        if (targetRow + d < h && rowBounds[(targetRow + d) * 2] >= 0) {
          bestRow = targetRow + d;
          break;
        }
        if (targetRow - d >= 0 && rowBounds[(targetRow - d) * 2] >= 0) {
          bestRow = targetRow - d;
          break;
        }
      }
    }
    const l = rowBounds[bestRow * 2];
    const r = rowBounds[bestRow * 2 + 1];
    const u = l >= 0 ? clamp(targetU, l + 1, Math.max(l + 1, r - 1)) : clamp(targetU, 0, w - 1);
    const idx = (bestRow * w + u) * 4;
    const R = rgba[idx];
    const G = rgba[idx + 1];
    const Bc = rgba[idx + 2];
    const light = (R + G + Bc) / 3;
    const spread = Math.max(R, G, Bc) - Math.min(R, G, Bc);
    const glazed = yM > sideHeightRefM * 0.82 && light < 68 && spread < 36;
    const lin = (c: number) => Math.min(0.86, Math.pow(c / 255, 2.2) * 1.08);
    return {
      colour: [lin(R), lin(G), lin(Bc)],
      glazed,
      source,
    };
  };

  return { view: view.view, source, sisterName, houseWidthShare, hullCrossFullness, sample };
}

export function resolveViews(input: ShipyardInput, primaryMeasured: Measurement): ResolveViewsResult {
  const primarySister = parseSister(input.sisterOf, input.sisterConfirmed);
  if (!primarySister.ok) return { ok: false, reason: 'sister-unconfirmed' };

  let ownPhotoCount = primarySister.name ? 0 : 1;
  const sisters = new Set<string>();
  if (primarySister.name) sisters.add(primarySister.name);

  let otherSide: ResolvedOtherSideView | null = null;
  let bow: ResolvedEndView | null = null;
  let stern: ResolvedEndView | null = null;

  // Keep the latest view per slot if multiple were passed.
  const byKind = new Map<ExtraViewKind, ExtraViewInput>();
  for (const extra of input.extraViews ?? []) byKind.set(extra.view, extra);

  for (const extra of byKind.values()) {
    const sis = parseSister(extra.sisterOf, extra.sisterConfirmed);
    if (!sis.ok) return { ok: false, reason: 'sister-unconfirmed' };
    if (sis.name) sisters.add(sis.name);
    else ownPhotoCount++;

    if (extra.view === 'otherSide') {
      const { photo, waterline } = orientBowLeft(extra);
      const cut = segmentShip(photo, waterline);
      if (!cut.ok) return cut;
      const sideInput: ShipyardInput = {
        ...photo,
        kind: input.kind,
        particulars: input.particulars,
        waterline,
        bowTo: 'left',
      };
      const measured = measureShip(sideInput, cut.mask, KIND_RULES[input.kind].houseWidth);
      const photoUv = (p: readonly number[]): [number, number] => {
        const u = clamp(measured.column(p[0], Math.abs(p[2])), 0, photo.width - 1);
        const y = clamp(measured.waterRow(u) - Math.max(0.35, p[1]) * measured.scale, 0, photo.height - 1);
        return [(u + 0.5) / photo.width, (y + 0.5) / photo.height];
      };
      otherSide = { photo, mask: cut.mask, measured, source: sis.source, sisterName: sis.name, photoUv };
    } else {
      const cut = segmentShip(extra, extra.waterline);
      if (!cut.ok) return cut;
      const refHeight = extra.view === 'bow' ? primaryMeasured.bowHeight : primaryMeasured.sternHeight;
      const endView = buildEndView(
        extra as ExtraViewInput & { readonly view: 'bow' | 'stern' },
        cut.mask,
        input,
        refHeight,
        sis.source,
        sis.name,
      );
      if (extra.view === 'bow') bow = endView;
      else stern = endView;
    }
  }

  return {
    ok: true,
    views: {
      primarySource: primarySister.source,
      primarySisterName: primarySister.name,
      otherSide,
      bow,
      stern,
      ownPhotoCount,
      sisterShips: [...sisters],
    },
  };
}
