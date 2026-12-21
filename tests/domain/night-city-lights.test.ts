import { describe, expect, it } from 'vitest';
import {
  NIGHT_LIGHTS_COPY,
  NIGHT_LIGHTS_MAX_ZOOM,
  NIGHT_LIGHTS_TILE_TEMPLATE,
  isNightCityLightsEligible,
  shouldRenderNightCityLightsLayer,
} from '../../src/domain/map/nightCityLights';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

describe('Prompt 27 (Part A.4): Night city lights visibility & attribution copy', () => {
  it('activates ONLY when flag is on, lighting is night, not CAD, and userEnabled is true', () => {
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: true,
        bridgeLighting: 'night',
        blueprintCadMode: false,
        userEnabled: true,
      })
    ).toBe(true);

    // Must never show in day or dusk lighting modes
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: true,
        bridgeLighting: 'day',
        blueprintCadMode: false,
        userEnabled: true,
      })
    ).toBe(false);
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: true,
        bridgeLighting: 'dusk',
        blueprintCadMode: false,
        userEnabled: true,
      })
    ).toBe(false);

    // Must stay off when flag is false, CAD is active, or toggled off
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: false,
        bridgeLighting: 'night',
        blueprintCadMode: false,
        userEnabled: true,
      })
    ).toBe(false);
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: true,
        bridgeLighting: 'night',
        blueprintCadMode: true,
        userEnabled: true,
      })
    ).toBe(false);
    expect(
      shouldRenderNightCityLightsLayer({
        flagEnabled: true,
        bridgeLighting: 'night',
        blueprintCadMode: false,
        userEnabled: false,
      })
    ).toBe(false);

    expect(isNightCityLightsEligible(true, 'night', false)).toBe(true);
    expect(isNightCityLightsEligible(true, 'day', false)).toBe(false);
    expect(NIGHT_LIGHTS_MAX_ZOOM).toBe(8);
    expect(NIGHT_LIGHTS_TILE_TEMPLATE).toBe('/api/v1/sea-layers/night-lights/{z}/{y}/{x}');
  });

  it('includes NASA GIBS ESDIS attribution across all 4 locales with zero forbidden words', () => {
    for (const locale of ['tr', 'en', 'el', 'fr'] as const) {
      const copy = NIGHT_LIGHTS_COPY[locale];
      expect(copy.attributionShort).toContain('NASA GIBS');
      expect(copy.attributionFull).toContain('GIBS');
      for (const value of Object.values(copy)) {
        expect(value.trim().length).toBeGreaterThan(0);
        expect(findForbiddenJargon(value)).toEqual([]);
      }
    }
  });
});
