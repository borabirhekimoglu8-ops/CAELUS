import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  apply6DofWaveMotionToHull,
  evaluateSeakeeping6DofAndMsi,
} from '../../src/studio3d/Seakeeping6DofMsi';
import {
  applyCrossSectionPlaneToHull,
  computeVesselCrossSection,
} from '../../src/studio3d/VesselCrossSection';

describe('CARBON GATE 4 — 6-DOF Dalga Tepkisi & ISO 2631 Deniz Tutması (MSI %) + 3B X-Ray Kesit Kaydırıcısı', () => {
  it('1. Sakin suda %0 MSI üretir; ağır dalgada (Hs=3.8m) MSI yükselir ve pruva/hız düzeltmesi önerir', () => {
    const calm = evaluateSeakeeping6DofAndMsi({
      loaMeters: 88,
      beamMeters: 16,
      draftMeters: 3.4,
      gmMeters: 1.8,
      shipSpeedKnots: 24,
      shipHeadingDeg: 0,
      waveHeightHm0Meters: 0,
      wavePeakPeriodSeconds: 6,
      waveFromDirectionDeg: 0,
      exposureDurationHours: 2,
    });
    expect(calm.msiTwoHourPct).toBe(0);
    expect(calm.comfortBand).toBe('comfortable');

    const roughHeadQuarterSea = evaluateSeakeeping6DofAndMsi({
      loaMeters: 88,
      beamMeters: 16,
      draftMeters: 3.4,
      gmMeters: 1.8,
      shipSpeedKnots: 26,
      shipHeadingDeg: 0,
      waveHeightHm0Meters: 3.8,
      wavePeakPeriodSeconds: 7.2,
      waveFromDirectionDeg: 35, // Baş omuzluk sert deniz
      exposureDurationHours: 2.5,
    });

    expect(roughHeadQuarterSea.heaveAmplitudeMeters).toBeGreaterThan(0.5);
    expect(roughHeadQuarterSea.pitchAmplitudeDeg).toBeGreaterThan(1.5);
    expect(roughHeadQuarterSea.rollAmplitudeDeg).toBeGreaterThan(0.6);
    expect(roughHeadQuarterSea.verticalRmsAccelMs2).toBeGreaterThan(0.4);
    expect(roughHeadQuarterSea.msiTwoHourPct).toBeGreaterThan(15);
    expect(roughHeadQuarterSea.comfortBand).not.toBe('comfortable');
    expect(roughHeadQuarterSea.recommendedSpeedKnots).toBeLessThan(26);

    // Borda dalgasında (90°) yalpa (roll) açısı belirgin şekilde artar
    const beamSea = evaluateSeakeeping6DofAndMsi({
      loaMeters: 88,
      beamMeters: 16,
      draftMeters: 3.4,
      gmMeters: 1.8,
      shipSpeedKnots: 16,
      shipHeadingDeg: 0,
      waveHeightHm0Meters: 3.8,
      wavePeakPeriodSeconds: 8.8,
      waveFromDirectionDeg: 90,
      exposureDurationHours: 2.0,
    });
    expect(beamSea.rollAmplitudeDeg).toBeGreaterThan(3.0);

    const hull = new THREE.Group();
    apply6DofWaveMotionToHull(hull, roughHeadQuarterSea, 1.35, 0.5, -0.2);
    expect(Math.abs(hull.position.y)).toBeGreaterThan(0);
  });

  it('2. 3B X-Ray Kesit Düzlemi (THREE.Plane) boyuna, enine ve su hattı kesitlerini milimetrik uygular', () => {
    const dims = { loaMeters: 120, beamMeters: 20, airDraftMeters: 28, draftMeters: 5.2 };

    const longCut = computeVesselCrossSection(
      { enabled: true, axis: 'longitudinal', normalizedOffset: 0.25 },
      dims
    );
    expect(longCut.enabled).toBe(true);
    expect(longCut.clippingPlane).not.toBeNull();
    expect(longCut.cutCoordinateMeters).toBeGreaterThan(10);

    const waterCut = computeVesselCrossSection(
      { enabled: true, axis: 'waterline', normalizedOffset: 0.0 },
      dims
    );
    expect(waterCut.clippingPlane?.normal.y).toBe(-1);

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshStandardMaterial()
    );
    const root = new THREE.Group();
    root.add(mesh);
    applyCrossSectionPlaneToHull(root, null, waterCut, true);
    expect((mesh.material as THREE.MeshStandardMaterial).clippingPlanes?.length).toBe(1);
  });
});
