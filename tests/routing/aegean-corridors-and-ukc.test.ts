import { describe, expect, it } from 'vitest';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { TEST_HSC_VESSEL, TEST_ROPAX_VESSEL } from '../fixtures/vesselTestFixtures';
import {
  computeMaritimeSeaRoute,
  segmentCrossesAnyLand,
} from '../../src/routing/maritimeSeaRouter';
import {
  classifyNavalVesselClass,
  computeBarrassSquatMeters,
  computeRouteSafetySnapshot,
} from '../../src/routing/routeSafetySnapshot';
import {
  createProvenanceEnvelope,
  createSimClock,
} from '../../src/core/provenance';

describe('CARBON P0 — Aegean Sea Router V-Detour Fix, Barrass Squat & Fail-Closed RouteSafetySnapshot', () => {
  const clock = createSimClock('2026-07-15T09:00:00.000Z');

  it('1. TRSEF (Sığacık/Teos) -> GRSMI (Samos/Vathy) eliminates 124.5 NM V-detour: 26–38 NM, 55–85 min @ 28.5 kn, 0 land hits', () => {
    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    expect(trsef).toBeDefined();
    expect(grsmi).toBeDefined();

    const route = computeMaritimeSeaRoute(trsef, grsmi, 28.5);
    expect(route.totalDistanceNm).toBeGreaterThanOrEqual(26);
    expect(route.totalDistanceNm).toBeLessThanOrEqual(38);

    const durationMinutes = route.estimatedHours * 60;
    expect(durationMinutes).toBeGreaterThanOrEqual(55);
    expect(durationMinutes).toBeLessThanOrEqual(85);
    expect(route.crossesLand).toBe(false);
    expect(route.routeStatus).not.toBe('ROUTE_DEGRADED');

    for (let i = 0; i < route.pathCoords.length - 1; i++) {
      expect(
        segmentCrossesAnyLand(route.pathCoords[i], route.pathCoords[i + 1])
      ).toBe(false);
    }
  });

  it('2. TRCES (Çeşme) -> GRJKH (Chios/Sakız) resolves cleanly within 7–12 NM with 0 land intersections', () => {
    const trces = getPortByUnlocode('TRCES')!;
    const grjkh = getPortByUnlocode('GRJKH')!;
    const route = computeMaritimeSeaRoute(trces, grjkh, 26);

    expect(route.totalDistanceNm).toBeGreaterThanOrEqual(7);
    expect(route.totalDistanceNm).toBeLessThanOrEqual(12);
    expect(route.crossesLand).toBe(false);

    for (let i = 0; i < route.pathCoords.length - 1; i++) {
      expect(
        segmentCrossesAnyLand(route.pathCoords[i], route.pathCoords[i + 1])
      ).toBe(false);
    }
  });

  it('3. TRKUS (Kuşadası) -> GRSMI (Samos) resolves cleanly within 10–18 NM with 0 land intersections', () => {
    const trkus = getPortByUnlocode('TRKUS')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trkus, grsmi, 28);

    expect(route.totalDistanceNm).toBeGreaterThanOrEqual(10);
    expect(route.totalDistanceNm).toBeLessThanOrEqual(18);
    expect(route.crossesLand).toBe(false);

    for (let i = 0; i < route.pathCoords.length - 1; i++) {
      expect(
        segmentCrossesAnyLand(route.pathCoords[i], route.pathCoords[i + 1])
      ).toBe(false);
    }
  });

  it('4. Fail-Closed: selectedVessel === null returns UNCONFIGURED_NO_VESSEL with zero phantom draft or UKC', () => {
    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trsef, grsmi, 28.5);

    const snap = computeRouteSafetySnapshot({
      selectedVessel: null,
      route,
      speedKnots: 28.5,
      clock,
    });

    expect(snap.provenance.status).toBe('UNVERIFIED');
    expect(snap.status).toBe('UNCONFIGURED_NO_VESSEL');
    expect(snap.vesselImo).toBeNull();
    expect(snap.vesselDraftM).toBeNull();
    expect(snap.cursorPoint).toBeNull();
    expect(snap.routeMinimum).toBeNull();
    expect(snap.hasRoRoRamp).toBe(false);
  });

  it('5. Vessel Class & Ro-Ro Ramp Invariant: HSC_CATAMARAN -> false, RO_PAX -> true, Dynamic Barrass Squat deducted from UKC', () => {
    const hsc = TEST_HSC_VESSEL;
    const ropax = TEST_ROPAX_VESSEL;
    expect(classifyNavalVesselClass(hsc).vesselClass).toBe('HSC_CATAMARAN');
    expect(classifyNavalVesselClass(hsc).hasRoRoRamp).toBe(false);
    expect(classifyNavalVesselClass(ropax).vesselClass).toBe('RO_PAX');
    expect(classifyNavalVesselClass(ropax).hasRoRoRamp).toBe(true);

    // Barrass squat increases with speed and shallower water
    const squatSlowDeep = computeBarrassSquatMeters({
      speedKnots: 12,
      draftMeters: 2.2,
      depthMeters: 35,
      blockCoefficient: 0.44,
    });
    const squatFastShallow = computeBarrassSquatMeters({
      speedKnots: 30,
      draftMeters: 2.2,
      depthMeters: 5.5,
      blockCoefficient: 0.44,
    });
    expect(squatFastShallow).toBeGreaterThan(squatSlowDeep);
    expect(squatFastShallow).toBeGreaterThan(0.2);

    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trsef, grsmi, 28.5);

    const hscSnap = computeRouteSafetySnapshot({
      selectedVessel: hsc,
      route,
      speedKnots: 28.5,
      cursorProgressRatio: 0.5,
      clock,
    });

    expect(hscSnap.vesselClass).toBe('HSC_CATAMARAN');
    expect(hscSnap.hasRoRoRamp).toBe(false);
    expect(hscSnap.cursorPoint).not.toBeNull();
    const cp = hscSnap.cursorPoint!;
    expect(cp.squatM).toBeGreaterThan(0);
    expect(cp.netUkcM).toBeCloseTo(cp.depthM - hsc.draftMeters - cp.squatM, 2);
    expect(hscSnap.safetyProof.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('6. StalenessGuard TTL Kill-Switch: expired bathymetry envelope locks RouteSafetySnapshot in BLOCKED_MISSING_DATA', () => {
    const hsc = TEST_HSC_VESSEL;
    const expiredBathymetry = createProvenanceEnvelope({
      value: [
        { distanceNm: 0, depthM: 12 },
        { distanceNm: 15, depthM: 45 },
        { distanceNm: 30, depthM: 14 },
      ],
      origin: 'INGEST_CACHE',
      sourceUri: 'caelus://bathymetry/s102-cache',
      observedAtIso: '2026-07-01T00:00:00.000Z',
      ttlSeconds: 3600, // 1 hour TTL, evaluated 14 days later
      clock,
    });

    const trsef = getPortByUnlocode('TRSEF')!;
    const grsmi = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(trsef, grsmi, 28.5);

    const snap = computeRouteSafetySnapshot({
      selectedVessel: hsc,
      route,
      speedKnots: 28.5,
      bathymetryEnvelope: expiredBathymetry,
      clock,
    });

    expect(snap.status).toBe('BLOCKED_MISSING_DATA');
    expect(snap.staleWarnings.length).toBeGreaterThan(0);
    expect(snap.safetyProof.ukcInvariantHolds).toBe(false);
  });
});
