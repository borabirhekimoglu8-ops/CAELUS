/**
 * Prompt 21.6: how far the own ship's map icon swings at a moment, from the real sea state at its
 * position (roll amplitude from `computeWaveMotion`, wave period from the forecast). With no wave
 * data there is no swing: a calm icon never stands in for an unknown sea.
 */
export const MAX_ICON_SWAY_DEG = 8;

export function vesselSwayOffsetDeg(rollAmpDeg: number | null, wavePeriodS: number | null, nowMs: number): number {
  if (rollAmpDeg === null || wavePeriodS === null || !(wavePeriodS > 0) || !(rollAmpDeg > 0)) return 0;
  const amp = Math.min(MAX_ICON_SWAY_DEG, rollAmpDeg);
  return Number((amp * Math.sin((2 * Math.PI * nowMs) / (wavePeriodS * 1000))).toFixed(2));
}
