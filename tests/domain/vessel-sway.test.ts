import { describe, expect, it } from 'vitest';
import { MAX_ICON_SWAY_DEG, vesselSwayOffsetDeg } from '../../src/domain/seaState/vesselSway';

describe('Prompt 21.6: ship icon sways with the real sea', () => {
  it('does not move without wave data', () => {
    expect(vesselSwayOffsetDeg(null, 8, 1000)).toBe(0);
    expect(vesselSwayOffsetDeg(4, null, 1000)).toBe(0);
    expect(vesselSwayOffsetDeg(0, 8, 1000)).toBe(0);
  });
  it('swings with the roll amplitude at the wave period', () => {
    // A quarter of an 8 s period is the peak of the swing.
    expect(vesselSwayOffsetDeg(4, 8, 2000)).toBe(4);
    expect(vesselSwayOffsetDeg(4, 8, 6000)).toBe(-4);
    expect(Math.abs(vesselSwayOffsetDeg(4, 8, 8000))).toBeLessThan(1e-9 + 0.01);
  });
  it('caps the swing so a storm reading never spins the icon', () => {
    expect(vesselSwayOffsetDeg(25, 8, 2000)).toBe(MAX_ICON_SWAY_DEG);
  });
});
