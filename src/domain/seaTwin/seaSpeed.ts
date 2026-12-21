/**
 * Sea-state speed model for the sea twin's projections (Task 13, Track A1: "speed adjusted for
 * forecast sea state (labelled model)").
 *
 * A ship's AIS speed already carries today's weather. What the forecast adds is the change: if the
 * wind or waves build over the next hours, the ship slows; if they ease, it speeds up again. So the
 * model scales the reported speed by the ratio of the forecast involuntary speed loss to the speed
 * loss now, averaged over the horizon:
 *
 *   factor(h) = mean over the next h hours of (1 - loss(t)) / (1 - loss(now))
 *
 * `loss` is a Kwon-type involuntary speed loss for a loaded merchant ship, driven by an equivalent
 * Beaufort number from the wind and, where the forecast has it, the significant wave height (the
 * same mapping as src/map/Iso15016WaveLoss.ts). Relative wave direction is not known per ship here,
 * so the mean directional reduction of the Kwon table is used.
 *
 * This is a model, not a measurement. It runs only as a challenger: the hourly batch scores it next
 * to plain dead reckoning on the same ships, and it must win on measured numbers before any
 * projection uses it.
 */

import { SEA_TWIN_HORIZONS_H } from './accuracy';
import type { WindowSample } from './windows';

/** Mean of the Kwon directional reduction over head, bow, beam, quartering and following seas. */
const MEAN_DIRECTION_FACTOR = (1.0 + 0.84 + 0.56 + 0.34 + 0.16) / 5;
/** Displacement assumed for a loaded merchant ship, tonnes. */
const ASSUMED_DISPLACEMENT_T = 50_000;

export function beaufortFrom(windKn: number | null, waveM: number | null): number | null {
  const fromWind = windKn === null || !Number.isFinite(windKn) ? null : Math.min(12, Math.pow(Math.max(0, windKn) / 1.62, 0.66));
  const fromWave = waveM === null || !Number.isFinite(waveM) ? null : Math.min(12, Math.pow(Math.max(0, waveM) / 0.075, 0.52));
  if (fromWind === null && fromWave === null) return null;
  return Math.max(fromWind ?? 0, fromWave ?? 0);
}

/** Involuntary speed loss as a fraction of calm-water speed (0..0.5). */
export function kwonLossFraction(bn: number): number {
  const pct = (0.5 * bn + Math.pow(bn, 6.5) / (2.7 * Math.pow(ASSUMED_DISPLACEMENT_T, 2 / 3))) * MEAN_DIRECTION_FACTOR;
  return Math.max(0, Math.min(50, pct)) / 100;
}

const FACTOR_MIN = 0.5;
const FACTOR_MAX = 1.5;

/**
 * Mean speed factor over each sea twin horizon from `fromMs`, or null where the forecast does not
 * cover at least three quarters of the horizon's hours or today's sea state is unknown.
 */
export function meanSpeedFactors(current: WindowSample | null, hourly: readonly WindowSample[], fromMs: number): Array<number | null> {
  const bnNow = current ? beaufortFrom(current.windKn, current.waveHeightM) : null;
  if (bnNow === null) return SEA_TWIN_HORIZONS_H.map(() => null);
  const keepNow = 1 - kwonLossFraction(bnNow);
  const byHour = new Map<number, number>();
  for (const s of hourly) {
    const t = Date.parse(s.timeUtc);
    const bn = beaufortFrom(s.windKn, s.waveHeightM);
    if (!Number.isFinite(t) || bn === null) continue;
    byHour.set(Math.round(t / 3_600_000), (1 - kwonLossFraction(bn)) / keepNow);
  }
  const startHour = Math.round(fromMs / 3_600_000);
  return SEA_TWIN_HORIZONS_H.map((h) => {
    const vals: number[] = [];
    for (let k = 1; k <= h; k++) {
      const v = byHour.get(startHour + k);
      if (v !== undefined) vals.push(v);
    }
    if (vals.length < Math.ceil(0.75 * h)) return null;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Math.round(Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, mean)) * 1000) / 1000;
  });
}
