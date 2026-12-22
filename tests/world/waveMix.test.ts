import { describe, expect, it } from 'vitest';
import type { WaveGridFile } from '../../src/domain/seaLayers/grid';
import { waveColour, waveField, waveMix } from '../../src/world/layers/waves';

const times = ['2026-12-22T00:00:00Z', '2026-12-22T06:00:00Z'];
const at = (h: number) => Date.parse(times[0]!) + h * 3_600_000;

describe('wave light between model steps', () => {
  it('moves between two steps in sixths and never past the model times', () => {
    expect(waveMix(times, at(3))).toEqual({ from: 0, to: 1, part: 0.5 });
    expect(waveMix(times, at(7))).toEqual({ from: 1, to: 1, part: 0 });
    expect(waveMix(times, at(20))).toBeNull();
  });

  it('mixes metres, then colours', () => {
    const step = (valid_utc: string, h: number) => ({ valid_utc, wave_height_m: Array(17 * 36).fill(h) });
    const file: WaveGridFile = { version: 1, generated_utc: times[0]!, model: 'fixture', step_deg: 10, lat_min: -80, lon_min: -180, nlat: 17, nlon: 36, steps: [step(times[0]!, 2), step(times[1]!, 10)] };
    const pixels = waveField(file, 0, 32, 1, 0.5);
    const middle = (16 * 32 + 16) * 4;
    // The smoothing sums to 6 m less a rounding error, so a channel may land one step off.
    waveColour(6).forEach((channel, i) => expect(Math.abs(pixels[middle + i]! - channel)).toBeLessThanOrEqual(1));
  });

  it('still tells a 14 m sea from an 8 m one', () => {
    expect(waveColour(14)).not.toEqual(waveColour(8));
  });
});
