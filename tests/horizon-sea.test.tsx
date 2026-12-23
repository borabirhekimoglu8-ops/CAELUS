import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HorizonSea } from '../src/sea/HorizonSea';
import { seaInputs, spectrumScale, UNKNOWN_SEA, waveSystems } from '../src/sea/forecast';
import { exposure, skyAt, skyLight, sunLight } from '../src/sea/sky';

afterEach(cleanup);

/** Significant wave height (four sigma) of a JONSWAP spectrum with this scale. */
function heightOf(scale: number, period: number, sharp: number) {
  const wp = (2 * Math.PI) / period;
  let area = 0;
  for (let w = wp * 0.5; w < wp * 8; w += wp * 0.002) {
    const sg = w < wp ? 0.07 : 0.09;
    area += w ** -5 * Math.exp(-1.25 * (wp / w) ** 4) * sharp ** Math.exp(-((w / wp - 1) ** 2) / (2 * sg * sg)) * wp * 0.002;
  }
  return 4 * Math.sqrt(scale * area);
}

describe('horizon sea', () => {
  it('builds waves as high as the forecast, from the small to the very high', () => {
    for (const waveM of [0.2, 1.5, 4, 11]) {
      const f = { ...UNKNOWN_SEA, waveM, periodS: 9, windMs: 12 };
      const w = waveSystems(f);
      expect(Math.hypot(w.swellHeight, w.windHeight)).toBeCloseTo(waveM, 2);
      const { swell, windSea } = seaInputs(f);
      const total = Math.hypot(heightOf(swell[0], w.period, 2.2), heightOf(windSea[0], w.windPeriod, 3.3));
      expect(total / waveM).toBeGreaterThan(0.97);
      expect(total / waveM).toBeLessThan(1.03);
    }
    expect(heightOf(spectrumScale(2, 7, 3.3), 7, 3.3)).toBeCloseTo(2, 1);
  });

  it('draws a quiet dusk, with every number finite, when nothing is known', () => {
    const s = seaInputs(UNKNOWN_SEA);
    expect(s.height).toBeLessThan(1);
    expect(s.sky.sun[1]).toBeLessThan(0);
    expect(s.cloud).toEqual([0, 0, 0]);
    const numbers = [...s.swell, ...s.windSea, ...s.swellDir, ...s.windDir, s.wind, s.timeS, ...skyLight([0, 1, 0], s.sky.sun)];
    expect(numbers.every(Number.isFinite)).toBe(true);
    expect(seaInputs({ ...UNKNOWN_SEA, waveM: Number.NaN, windMs: Number.NaN }).height).toBe(s.height);
  });

  it('puts the sun where it stands for the place and time', () => {
    // Noon at the equator on the March equinox: nearly overhead. Midnight: far below.
    expect(skyAt(Date.parse('2026-03-20T12:07:00Z'), 0, 0).sun[1]).toBeGreaterThan(0.99);
    expect(skyAt(Date.parse('2026-03-20T00:07:00Z'), 0, 0).sun[1]).toBeLessThan(-0.99);
    // December noon in the North Atlantic: low in the south.
    const [east, up, north] = skyAt(Date.parse('2026-12-23T13:20:00Z'), 57.8, -20.8).sun;
    expect(up).toBeGreaterThan(0);
    expect(up).toBeLessThan(0.2);
    expect(north).toBeLessThan(-0.9);
    expect(Math.abs(east)).toBeLessThan(0.1);
    expect(sunLight([0, -0.5, -0.86])).toEqual([0, 0, 0]);
    expect(exposure(-0.3)).toBeGreaterThan(exposure(0.5));
  });

  it('is an unnamed backdrop that writes no number on the screen', () => {
    render(<HorizonSea forecast={UNKNOWN_SEA} />);
    const sea = screen.getByTestId('horizon-sea');
    expect(sea).toHaveAttribute('aria-hidden', 'true');
    expect(sea.textContent).toBe('');
  });
});
