import { describe, expect, it } from 'vitest';
import { computePhysicalSolarAngleCore } from '../../src/three/solarAngle';
import { daylightAt, shadeAt, shadeField } from '../../src/world/layers/sun';

/** December solstice, noon UTC. */
const NOON = Date.parse('2026-12-21T12:00:00Z');

describe('sun layer', () => {
  it('tells day, twilight and night apart', () => {
    expect([daylightAt(1), daylightAt(-6), daylightAt(-13)]).toEqual(['day', 'twilight', 'night']);
  });

  it('lights the day side and darkens the night side', () => {
    expect(shadeAt(30)[3]).toBeGreaterThan(0);
    expect(shadeAt(30)[0]).toBeGreaterThan(0);
    expect(shadeAt(0)[3]).toBe(0);
    expect(shadeAt(-30).slice(0, 3)).toEqual([0, 0, 0]);
    expect(shadeAt(-30)[3]).toBeGreaterThan(shadeAt(-3)[3]);
  });

  it('follows the real sun: noon at Greenwich, midnight on the date line, polar night in December', () => {
    expect(daylightAt(computePhysicalSolarAngleCore(NOON, 0, 0).elevationDeg)).toBe('day');
    expect(daylightAt(computePhysicalSolarAngleCore(NOON, 0, 180).elevationDeg)).toBe('night');
    const size = 32;
    const field = shadeField(NOON, size);
    const pixel = (row: number, column: number) => Array.from(field.subarray((row * size + column) * 4, (row * size + column) * 4 + 4));
    expect(pixel(0, size / 2)[0]).toBe(0); // far north at Greenwich noon: dark
    expect(pixel(size / 2, size / 2)[0]).toBeGreaterThan(0); // equator at Greenwich noon: lit
  });
});
