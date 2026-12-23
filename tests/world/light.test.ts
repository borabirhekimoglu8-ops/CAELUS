import { describe, expect, it } from 'vitest';
import { keepLightChoice, lightAt, readLightChoice } from '../../src/world/light';
import { waveColour } from '../../src/world/layers/waves';

describe('the light of the world screen', () => {
  it('follows the sun: day above the horizon, dusk to 12 degrees under it, then night', () => {
    expect([lightAt(20), lightAt(-5), lightAt(-30)]).toEqual(['day', 'dusk', 'night']);
  });

  it('keeps the chosen light, and falls back to the sun for anything else', () => {
    keepLightChoice('bridge');
    expect(readLightChoice()).toBe('bridge');
    localStorage.setItem('caelus.world.light', 'purple');
    expect(readLightChoice()).toBe('auto');
  });

  it('draws the sea pale by day and only red on the bridge', () => {
    expect(waveColour(0, 'day')[0]).toBeGreaterThan(150);
    for (const h of [0, 3, 9, 20]) {
      const [r, g, b] = waveColour(h, 'bridge');
      expect(r).toBeGreaterThan(g);
      expect(r).toBeGreaterThan(b);
    }
  });
});
