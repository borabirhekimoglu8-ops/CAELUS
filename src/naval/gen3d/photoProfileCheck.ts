/**
 * Checks a generated ship against the photo it came from, without any paid service: the side elevation
 * of the generated mesh (top height along the length) is compared with the ship's outline in the photo
 * (top of the segmented ship above the waterline along the length).
 *
 * Both profiles are cut into the same number of stations and normalised to their own height, so the
 * camera distance, the photo's scale and the generated model's unit size drop out. Thin spikes (masts,
 * aerials, a flag) are dropped per station, because they decide nothing about the ship's shape.
 *
 * The comparison gives two things:
 * - which end of the generated model matches which end of the photo, so the bow can follow the photo;
 * - how well the generated shape matches the photo at all, so a model that is not this ship (or not a
 *   ship) is caught instead of being shown as the photo's ship.
 */

export const PROFILE_STATIONS = 48;
/**
 * Below this the generated model is not taken as the photo's ship. Synthetic checks: the right ship scores
 * about 0.99, a ball or a plain box against a ship with a tall superstructure aft about 0.57–0.58, a tower
 * about 0.26; a real photo taken off the beam loses some points to perspective, hence the margin.
 */
export const MIN_PROFILE_AGREEMENT = 0.7;
/** Forward and reversed matches must differ by at least this much for the match direction to count. */
export const MIN_DIRECTION_MARGIN = 0.03;

const SUB_BINS = 4;

/** Per-station value that ignores thin spikes: the 70th percentile of the station's columns. */
function stationValue(values: number[]): number {
  if (!values.length) return 0;
  values.sort((a, b) => a - b);
  return values[Math.min(values.length - 1, Math.floor(0.7 * values.length))];
}

/** Normalises a profile to its 95th-percentile height (clipped to 1), so funnels and masts do not set the scale. */
export function normaliseProfile(raw: ArrayLike<number>): Float32Array {
  const sorted = Array.from(raw).sort((a, b) => a - b);
  const ref = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * (sorted.length - 1)))] || 0;
  const out = new Float32Array(raw.length);
  if (ref <= 0) return out;
  for (let i = 0; i < raw.length; i++) out[i] = Math.max(0, Math.min(1, raw[i] / ref));
  return out;
}

/**
 * Side profile of the ship in a photo, left to right as the photo shows it.
 * `bin` is the ship mask (1 = ship) of a `width`-wide plane whose waterline is the row `yWL`.
 */
export function photoSideProfile(p: { bin: Uint8Array; width: number; xMin: number; xMax: number; yWL: number }, stations = PROFILE_STATIONS): Float32Array {
  const { bin, width, xMin, xMax, yWL } = p;
  const span = xMax + 1 - xMin;
  if (span < stations / 2 || yWL <= 0) return new Float32Array(stations);
  const colHeight = new Float32Array(span);
  for (let x = xMin; x <= xMax; x++) {
    for (let y = 0; y < yWL; y++) {
      if (bin[y * width + x]) { colHeight[x - xMin] = yWL - y; break; }
    }
  }
  const raw = new Float32Array(stations);
  for (let k = 0; k < stations; k++) {
    const a = Math.floor((k * span) / stations), b = Math.max(a + 1, Math.floor(((k + 1) * span) / stations));
    const vals: number[] = [];
    for (let i = a; i < b && i < span; i++) vals.push(colHeight[i]);
    raw[k] = stationValue(vals);
  }
  return normaliseProfile(raw);
}

/**
 * Side profile of a generated mesh from its points: `along` runs over the length (any sign), `up` is height.
 * Station 0 is the low end of `along`.
 */
export function meshSideProfile(along: ArrayLike<number>, up: ArrayLike<number>, stations = PROFILE_STATIONS): Float32Array {
  const n = along.length;
  let aMin = Infinity, aMax = -Infinity, uMin = Infinity;
  for (let i = 0; i < n; i++) {
    if (along[i] < aMin) aMin = along[i];
    if (along[i] > aMax) aMax = along[i];
    if (up[i] < uMin) uMin = up[i];
  }
  const len = aMax - aMin;
  const fine = stations * SUB_BINS;
  const top = new Float32Array(fine).fill(-1);
  if (!(len > 0)) return new Float32Array(stations);
  for (let i = 0; i < n; i++) {
    const j = Math.min(fine - 1, Math.floor(((along[i] - aMin) / len) * fine));
    const h = up[i] - uMin;
    if (h > top[j]) top[j] = h;
  }
  fillGaps(top);
  const raw = new Float32Array(stations);
  for (let k = 0; k < stations; k++) raw[k] = stationValue(Array.from(top.subarray(k * SUB_BINS, (k + 1) * SUB_BINS)));
  return normaliseProfile(raw);
}

/** Bins no vertex fell in (a coarse mesh) take the height interpolated between their filled neighbours. */
function fillGaps(v: Float32Array): void {
  let prev = -1;
  for (let i = 0; i <= v.length; i++) {
    if (i < v.length && v[i] < 0) continue;
    if (i - prev > 1) {
      const a = prev >= 0 ? v[prev] : i < v.length ? v[i] : 0;
      const b = i < v.length ? v[i] : a;
      for (let k = prev + 1; k < i; k++) v[k] = a + ((b - a) * (k - prev)) / (i - prev);
    }
    prev = i;
  }
}

/** Overlap of two side silhouettes (each station a column from 0 up to its height): intersection over union, 0..1. */
export function profileAgreement(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let inter = 0, union = 0;
  for (let i = 0; i < n; i++) {
    inter += Math.min(a[i], b[i]);
    union += Math.max(a[i], b[i]);
  }
  return union > 0 ? inter / union : 0;
}

export interface ProfileMatch {
  /** Agreement when the generated model's high-`along` end is the photo's right end. */
  forward: number;
  /** Agreement when the generated model's high-`along` end is the photo's left end. */
  reversed: number;
  best: number;
  /** +1: high end ↔ photo right, −1: high end ↔ photo left, 0: the profile does not tell. */
  direction: 1 | -1 | 0;
}

/** Compares a generated profile (low → high `along`) with the photo's (left → right), both ways round. */
export function matchProfiles(generated: ArrayLike<number>, photo: ArrayLike<number>): ProfileMatch {
  const n = generated.length;
  const rev = Array.from({ length: n }, (_, i) => generated[n - 1 - i]);
  const forward = profileAgreement(generated, photo);
  const reversed = profileAgreement(rev, photo);
  const margin = forward - reversed;
  const direction: ProfileMatch['direction'] = Math.abs(margin) < MIN_DIRECTION_MARGIN ? 0 : margin > 0 ? 1 : -1;
  return { forward: +forward.toFixed(3), reversed: +reversed.toFixed(3), best: +Math.max(forward, reversed).toFixed(3), direction };
}
