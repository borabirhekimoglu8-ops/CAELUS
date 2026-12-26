import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BathymetryUkcProfileStrip } from '../src/components/BathymetryUkcProfileStrip';
import { routeMapCopy } from '../src/components/route/routeMapCopy';
import { SeaRouteResultSchema } from '../src/contracts/route';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { ALL_LOCALES, I18nProvider, type UiLocale } from '../src/i18n';
import {
  buildRouteBathymetryProfile,
  computeMaritimeSeaRoute,
  type ComputedSeaRoute,
} from '../src/routing/maritimeSeaRouter';

function renderStrip(route: ComputedSeaRoute, voyageProgress: number, locale: UiLocale) {
  return render(
    React.createElement(I18nProvider, {
      initialLocale: locale,
      children: React.createElement(BathymetryUkcProfileStrip, {
        route,
        voyageProgress,
        playing4d: false,
        vesselSelected: true,
        draftKnown: true,
        onChangeProgress: () => {},
        onTogglePlay: () => {},
      }),
    })
  );
}

describe('Honest route bathymetry profile (zero synthetic wave bumps or fabricated shoals)', () => {
  const sampleCoords: [number, number][] = [
    [26.78, 38.19],
    [26.88, 37.97],
    [26.97, 37.75],
  ];

  it('returns an empty profile when either endpoint depth is unknown or non-positive', () => {
    expect(
      buildRouteBathymetryProfile({
        pathCoords: sampleCoords,
        totalDistanceNm: 30,
        originDepthM: null,
        destDepthM: 10.5,
        vesselDraftM: 4.0,
        speedKnots: 18,
      })
    ).toEqual([]);

    expect(
      buildRouteBathymetryProfile({
        pathCoords: sampleCoords,
        totalDistanceNm: 30,
        originDepthM: 6.8,
        destDepthM: null,
        vesselDraftM: 4.0,
        speedKnots: 18,
      })
    ).toEqual([]);

    expect(
      buildRouteBathymetryProfile({
        pathCoords: sampleCoords,
        totalDistanceNm: 30,
        originDepthM: 0,
        destDepthM: 10.5,
        vesselDraftM: 4.0,
        speedKnots: 18,
      })
    ).toEqual([]);
  });

  it('interpolates linearly between known port depths without inventing deep-water bumps or cosine shoals', () => {
    const originDepthM = 6.8;
    const destDepthM = 10.5;
    const profile = buildRouteBathymetryProfile({
      pathCoords: sampleCoords,
      totalDistanceNm: 31.4,
      originDepthM,
      destDepthM,
      minPassageDepthM: null,
      vesselDraftM: 3.2,
      speedKnots: 22,
    });

    expect(profile.length).toBe(37);
    // Exact port records at endpoints with estimated === false
    expect(profile[0].seabedDepthMeters).toBe(originDepthM);
    expect(profile[0].estimated).toBe(false);
    expect(profile[profile.length - 1].seabedDepthMeters).toBe(destDepthM);
    expect(profile[profile.length - 1].estimated).toBe(false);

    // Every intermediate sample is marked estimated === true and monotonically bounded by endpoint depths
    const maxDepth = Math.max(...profile.map((s) => s.seabedDepthMeters));
    const minDepth = Math.min(...profile.map((s) => s.seabedDepthMeters));
    expect(maxDepth).toBeLessThanOrEqual(Math.max(originDepthM, destDepthM));
    expect(minDepth).toBeGreaterThanOrEqual(Math.min(originDepthM, destDepthM));

    for (let i = 1; i < profile.length - 1; i++) {
      expect(profile[i].estimated).toBe(true);
      expect(profile[i].seabedDepthMeters).toBeGreaterThanOrEqual(profile[i - 1].seabedDepthMeters);
      expect(profile[i].seabedDepthMeters).toBeLessThanOrEqual(profile[i + 1].seabedDepthMeters);
    }
  });

  it('preserves shallow port depths below 4.2 m verbatim at endpoints instead of inflating them', () => {
    const profile = buildRouteBathymetryProfile({
      pathCoords: sampleCoords,
      totalDistanceNm: 12,
      originDepthM: 3.2,
      destDepthM: 3.8,
      minPassageDepthM: null,
      vesselDraftM: 1.8,
      speedKnots: 14,
    });

    expect(profile[0].seabedDepthMeters).toBe(3.2);
    expect(profile[profile.length - 1].seabedDepthMeters).toBe(3.8);
    expect(Math.max(...profile.map((s) => s.seabedDepthMeters))).toBe(3.8);
    expect(Math.min(...profile.map((s) => s.seabedDepthMeters))).toBe(3.2);
  });

  it('respects a shallower recorded strait limit without fabricating deeper water or dips below the strait depth', () => {
    const originDepthM = 22.5;
    const destDepthM = 20.0;
    const straitDepthM = 9.5; // e.g. Kiel Canal
    const profile = buildRouteBathymetryProfile({
      pathCoords: sampleCoords,
      totalDistanceNm: 450,
      originDepthM,
      destDepthM,
      minPassageDepthM: straitDepthM,
      vesselDraftM: 8.0,
      speedKnots: 16,
    });

    expect(profile[0].seabedDepthMeters).toBe(originDepthM);
    expect(profile[0].estimated).toBe(false);
    expect(profile[profile.length - 1].seabedDepthMeters).toBe(destDepthM);
    expect(profile[profile.length - 1].estimated).toBe(false);

    const maxDepth = Math.max(...profile.map((s) => s.seabedDepthMeters));
    const minDepth = Math.min(...profile.map((s) => s.seabedDepthMeters));
    expect(maxDepth).toBe(Math.max(originDepthM, destDepthM));
    expect(minDepth).toBe(Math.min(originDepthM, destDepthM, straitDepthM));

    for (let i = 1; i < profile.length - 1; i++) {
      expect(profile[i].estimated).toBe(true);
      expect(profile[i].seabedDepthMeters).toBeLessThanOrEqual(straitDepthM);
      expect(profile[i].seabedDepthMeters).toBeGreaterThanOrEqual(
        Math.min(originDepthM, destDepthM, straitDepthM)
      );
    }
  });

  it('produces an honest, schema-valid bathymetry profile for real sea routes without fake 85–140 m mid-sea humps', () => {
    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trsef, grsmi, 24, { vesselDraftMeters: 3.5 });

    expect(SeaRouteResultSchema.safeParse(route).success).toBe(true);
    expect(route.bathymetryProfile.length).toBeGreaterThan(2);

    const maxAllowed = Math.max(trsef.maxDepthMeters!, grsmi.maxDepthMeters!);
    const minAllowed = Math.min(trsef.maxDepthMeters!, grsmi.maxDepthMeters!);
    const depths = route.bathymetryProfile.map((s) => s.seabedDepthMeters);

    expect(Math.max(...depths)).toBeLessThanOrEqual(maxAllowed);
    expect(Math.min(...depths)).toBeGreaterThanOrEqual(minAllowed);
    expect(route.bathymetryProfile[0].seabedDepthMeters).toBe(trsef.maxDepthMeters);
    expect(route.bathymetryProfile[0].estimated).toBe(false);
    expect(route.bathymetryProfile[route.bathymetryProfile.length - 1].seabedDepthMeters).toBe(
      grsmi.maxDepthMeters
    );
    expect(route.bathymetryProfile[route.bathymetryProfile.length - 1].estimated).toBe(false);
  });

  it('displays localized estimate marker on BathymetryUkcProfileStrip mid-route and omits it at origin and destination', () => {
    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trsef, grsmi, 20, { vesselDraftMeters: 3.2 });

    // Origin (progress 0): exact port record, no estimate marker
    const originRender = renderStrip(route, 0, 'en');
    expect(screen.queryByTestId('bathymetry-estimated-mark')).toBeNull();
    originRender.unmount();

    // Destination (progress 1): exact port record, no estimate marker
    const destRender = renderStrip(route, 1, 'en');
    expect(screen.queryByTestId('bathymetry-estimated-mark')).toBeNull();
    destRender.unmount();

    // Mid-route (progress 0.5): displays localized estimate marker across all 14 UI locales
    for (const locale of ALL_LOCALES) {
      const { unmount } = renderStrip(route, 0.5, locale);
      const mark = screen.getByTestId('bathymetry-estimated-mark');
      expect(mark.textContent).toBe(` (${routeMapCopy(locale).depthEstimated})`);
      expect(routeMapCopy(locale).depthEstimated.trim().length).toBeGreaterThan(0);
      unmount();
    }

    // User-entered port limits keep yourFigureMark at endpoints while still omitting estimate mark
    const ownRoute: ComputedSeaRoute = {
      ...route,
      destination: { ...route.destination, ownLimits: true },
    };
    const ownDest = renderStrip(ownRoute, 1, 'tr');
    expect(screen.queryByTestId('bathymetry-estimated-mark')).toBeNull();
    expect(screen.getByTestId('voyage-4d-ukc-strip').textContent).toContain('(sizin değeriniz)');
    ownDest.unmount();

    const ownMid = renderStrip(ownRoute, 0.5, 'tr');
    expect(screen.getByTestId('bathymetry-estimated-mark').textContent).toBe(' (tahmin)');
    expect(screen.getByTestId('voyage-4d-ukc-strip').textContent).toContain('(sizin değeriniz)');
    ownMid.unmount();
  });

  it('keeps same-port routes flat at the recorded port depth with no invented 45 m bump', () => {
    const trsef = getPortByUnlocode('TRSEF')!;
    const samePort = computeMaritimeSeaRoute(trsef, trsef, 16, { vesselDraftMeters: 3.0 });
    expect(samePort.bathymetryProfile.length).toBe(37);
    for (const sample of samePort.bathymetryProfile) {
      expect(sample.seabedDepthMeters).toBe(trsef.maxDepthMeters);
    }
    expect(samePort.bathymetryProfile[0].estimated).toBe(false);
    expect(samePort.bathymetryProfile[36].estimated).toBe(false);
  });
});
