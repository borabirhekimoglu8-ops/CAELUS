import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  applyStabilityAttitudeToHull,
  evaluateStabilityTrimAndGm,
} from '../../src/studio3d/StabilityTrimSim';
import {
  buildBridgeVisibilityThreeGroup,
  evaluateSolasBridgeVisibility,
} from '../../src/studio3d/BridgeVisibilityCone';
import {
  buildBerthRampThreeGroup,
  evaluateBerthRampSlope,
} from '../../src/studio3d/BerthRampCalibrator';

describe('CARBON DALGA 2 — Stüdyo 3B Yükleme/Stabilite/GM, SOLAS V/22 Görüş Konisi ve Ro-Ro Rampa', () => {
  it('1. IMO Hasarsız Stabilite Kodu: Sancak/iskele yük farkı doğru meyil (heel), kıç/baş farkı doğru trim ve GM üretir', () => {
    const balanced = evaluateStabilityTrimAndGm({
      loaMeters: 118,
      beamMeters: 18.4,
      designDraftMeters: 4.6,
      lightshipTons: 2600,
      foreLoadTons: 120,
      midLoadTons: 180,
      aftLoadTons: 120,
      portBiasTons: 0,
      starboardBiasTons: 0,
    });

    expect(balanced.gmEffectiveMeters).toBeGreaterThanOrEqual(0.15);
    expect(balanced.heelAngleDeg).toBeCloseTo(0, 2);
    expect(balanced.trimMeters).toBeCloseTo(0, 2);
    expect(balanced.imoCompliant).toBe(true);

    const stbdAftHeavy = evaluateStabilityTrimAndGm({
      loaMeters: 118,
      beamMeters: 18.4,
      designDraftMeters: 4.6,
      lightshipTons: 2600,
      foreLoadTons: 40,
      midLoadTons: 180,
      aftLoadTons: 260,
      portBiasTons: 0,
      starboardBiasTons: 55,
    });

    expect(stbdAftHeavy.heelAngleDeg).toBeGreaterThan(0.8); // Sancağa yatma (+1.07°)
    expect(stbdAftHeavy.trimMeters).toBeGreaterThan(0.1);   // Kıça trim (+)
    expect(stbdAftHeavy.aftDraftMeters).toBeGreaterThan(stbdAftHeavy.forwardDraftMeters);

    const hullGroup = new THREE.Group();
    applyStabilityAttitudeToHull(hullGroup, stbdAftHeavy, 4.6);
    expect(hullGroup.rotation.x).toBeGreaterThan(0);
    expect(hullGroup.rotation.z).toBeGreaterThan(0);
  });

  it('2. SOLAS Kural V/22 Köprüüstü Görüş Hattı: min(2×LOA, 500m) sınırını denetler ve 3B koni üretir', () => {
    const cleanView = evaluateSolasBridgeVisibility({
      loaMeters: 180,
      beamMeters: 26,
      bridgeEyeHeightAboveWaterMeters: 24,
      bowStemHeightAboveWaterMeters: 11,
      trimPitchDeg: 0,
    });

    expect(cleanView.solasMaxAllowedBlindMeters).toBe(360); // min(360, 500)
    expect(cleanView.blindZoneAheadOfBowMeters).toBeLessThan(360);
    expect(cleanView.solasCompliant).toBe(true);

    const obstructedView = evaluateSolasBridgeVisibility({
      loaMeters: 280,
      beamMeters: 38,
      bridgeEyeHeightAboveWaterMeters: 22,
      bowStemHeightAboveWaterMeters: 14,
      foredeckObstructionExtraMeters: 6.5, // Yüksek pruva konteyner istifi
      trimPitchDeg: 1.2, // Kıça trim pruvayı daha da kaldırır
    });

    expect(obstructedView.solasMaxAllowedBlindMeters).toBe(500); // min(560, 500)
    expect(obstructedView.blindZoneAheadOfBowMeters).toBeGreaterThan(500);
    expect(obstructedView.solasCompliant).toBe(false);
    expect(obstructedView.status).toBe('violation');

    const threeGroup = buildBridgeVisibilityThreeGroup(
      {
        loaMeters: 180,
        beamMeters: 26,
        bridgeEyeHeightAboveWaterMeters: 24,
        bowStemHeightAboveWaterMeters: 11,
      },
      cleanView
    );
    expect(threeGroup.children.length).toBe(3); // <= 3 draw calls
  });

  it('3. Ro-Ro Rıhtım & Gelgit Rampa Kalibratörü: Gelgit değişimine göre derece eğimini ve emniyet durumunu hesaplar', () => {
    const optimalTide = evaluateBerthRampSlope({
      loaMeters: 120,
      beamMeters: 20,
      rampLengthMeters: 12,
      shipHingeHeightAboveWaterMeters: 2.0,
      quayHeightAboveChartDatumMeters: 3.1,
      tideHeightMeters: 0.7, // Rıhtım su üstü kotu = 2.4m -> dz = +0.4m -> ~1.91°
    });
    expect(optimalTide.operationalStatus).toBe('optimal');
    expect(Math.abs(optimalTide.rampSlopeAngleDeg)).toBeLessThanOrEqual(7.0);

    const extremeLowTide = evaluateBerthRampSlope({
      loaMeters: 120,
      beamMeters: 20,
      rampLengthMeters: 10,
      shipHingeHeightAboveWaterMeters: 1.8,
      quayHeightAboveChartDatumMeters: 3.4,
      tideHeightMeters: -0.9, // Rıhtım su üstü kotu = 4.3m -> dz = +2.5m -> ~14.48° (> 10° sınır!)
    });
    expect(extremeLowTide.operationalStatus).toBe('unsafe');
    expect(extremeLowTide.rampSlopeAngleDeg).toBeGreaterThan(10.0);

    const rampGroup = buildBerthRampThreeGroup(
      {
        loaMeters: 120,
        beamMeters: 20,
        rampLengthMeters: 12,
        shipHingeHeightAboveWaterMeters: 2.0,
        quayHeightAboveChartDatumMeters: 3.1,
        tideHeightMeters: 0.7,
      },
      optimalTide
    );
    expect(rampGroup.children.length).toBe(2); // 2 draw calls
  });
});
