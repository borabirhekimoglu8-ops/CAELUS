import { describe, expect, it } from 'vitest';
import { liveAisHeading } from '../../functions/api/v1/_live_maritime_edge';

describe('live AIS heading source (prompt 13 §5 item 2)', () => {
  it('uses the true heading when the ship sends one', () => {
    expect(liveAisHeading({ headingDeg: 87, cogDeg: 92 })).toEqual({ headingDeg: 87, headingSource: 'true_heading' });
  });
  it('falls back to course over ground and flags it', () => {
    expect(liveAisHeading({ headingDeg: null, cogDeg: 92 })).toEqual({ headingDeg: 92, headingSource: 'cog' });
  });
  it('flags unknown instead of pointing north', () => {
    expect(liveAisHeading({ headingDeg: null, cogDeg: null })).toEqual({ headingDeg: 0, headingSource: 'unknown' });
  });
});
