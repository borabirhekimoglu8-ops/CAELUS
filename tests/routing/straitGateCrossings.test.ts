import { afterEach, describe, expect, it } from 'vitest';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { setActiveLocale } from '../../src/i18n/activeLocale';
import {
  computeMaritimeSeaRoute,
  detectStraitGateCrossings,
  labelTransitedStraits,
} from '../../src/routing/maritimeSeaRouter';

describe('Route summary straits — Turkish Straits are found from the route line itself', () => {
  afterEach(() => setActiveLocale('en'));

  it('finds the Dardanelles on a Marmara to Aegean line and the Bosphorus on a Black Sea to Marmara line, in route order', () => {
    const marmaraToAegean: [number, number][] = [
      [27.5, 40.7],
      [26.68, 40.4],
      [26.4, 40.15 + 0.05],
      [26.38, 40.08],
      [26.0, 39.85],
    ];
    expect(detectStraitGateCrossings(marmaraToAegean)).toEqual(['dardanelles']);

    const blackSeaToAegean: [number, number][] = [
      [29.1, 41.3],
      [29.06, 41.12],
      [29.05, 41.05],
      [28.9, 40.9],
      [27.5, 40.7],
      [26.68, 40.4],
      [26.39, 40.1],
      [26.0, 39.85],
    ];
    expect(detectStraitGateCrossings(blackSeaToAegean)).toEqual(['bosphorus', 'dardanelles']);
    const aegeanToBlackSea = blackSeaToAegean.map((_, i) => blackSeaToAegean[blackSeaToAegean.length - 1 - i]);
    expect(detectStraitGateCrossings(aegeanToBlackSea)).toEqual(['dardanelles', 'bosphorus']);
  });

  it('finds no strait on an open Aegean line', () => {
    const aegean: [number, number][] = [
      [26.7, 38.2],
      [26.2, 38.0],
      [25.0, 37.8],
      [23.6, 37.9],
    ];
    expect(detectStraitGateCrossings(aegean)).toEqual([]);
  });

  it('replaces the general Turkish Straits passage with the named straits and keeps other passages', () => {
    setActiveLocale('en');
    expect(labelTransitedStraits(['bosporus'], ['bosphorus', 'dardanelles'])).toEqual([
      'Bosphorus Strait',
      'Dardanelles Strait',
    ]);
    expect(labelTransitedStraits(['suez'], ['dardanelles'])).toEqual(['Suez Canal', 'Dardanelles Strait']);
    expect(labelTransitedStraits(['bosporus'], [])).toEqual(['Turkish Straits (Bosphorus & Dardanelles)']);
    setActiveLocale('tr');
    expect(labelTransitedStraits([], ['dardanelles'])).toEqual(['Çanakkale Boğazı']);
    setActiveLocale('fr');
    expect(labelTransitedStraits([], ['bosphorus'])).toEqual(['Détroit du Bosphore']);
  });

  it('Istanbul (TRIST) to Piraeus (GRPIR) reports the Dardanelles', () => {
    setActiveLocale('en');
    const route = computeMaritimeSeaRoute(getPortByUnlocode('TRIST')!, getPortByUnlocode('GRPIR')!, 14);
    expect(route.chokepointsTransited).toContain('Dardanelles Strait');
  });

  it('Sığacık (TRSEF) to Samos (GRSMI) reports no strait', () => {
    const route = computeMaritimeSeaRoute(getPortByUnlocode('TRSEF')!, getPortByUnlocode('GRSMI')!, 28.5);
    expect(route.chokepointsTransited).toEqual([]);
  });
});
