import { describe, it, expect } from 'vitest';
import {
  buildBerthingForceThreeGroup,
  evaluateBerthingForcesAndTugs,
} from '../../src/studio3d/BerthingForceSim';

describe('CARBON GATE 5 — Römorkör Çekiş Gücü (Bollard Pull) & Baş İtici 3B Yanaşma Fizik Simülatörü', () => {
  it('1. Hafif rüzgârda güçlü baş/kıç iticili gemi römorkörsüz emniyetle yanaşır', () => {
    const mildInput = {
      loaMeters: 118,
      beamMeters: 19,
      draftMeters: 4.5,
      freeboardMeters: 8.5,
      windSpeedKnots: 9,
      windRelativeBeamAngleDeg: 90,
      currentSpeedKnots: 0.3,
      currentRelativeBeamAngleDeg: 90,
      bowThrusterPowerKw: 1400,
      sternThrusterPowerKw: 900,
      singleTugBollardPullTons: 45,
    };

    const res = evaluateBerthingForcesAndTugs(mildInput);
    expect(res.selfBerthingSufficient).toBe(true);
    expect(res.requiredTugCount).toBe(0);
    expect(res.thrusterAvailableKn).toBeGreaterThan(res.totalEnvironmentalDemandKn);
  });

  it('2. Kuvvetli borda rüzgârı (32 kn) ve akıntıda (1.8 kn) itici yetersizliğini yakalar, römorkör sayısı/tonajını ve 3B vektörleri üretir', () => {
    const stormBerthInput = {
      loaMeters: 243.4,
      beamMeters: 32.2,
      draftMeters: 11.8,
      freeboardMeters: 16.5,
      windSpeedKnots: 32,
      windRelativeBeamAngleDeg: 90,
      currentSpeedKnots: 1.8,
      currentRelativeBeamAngleDeg: 90,
      bowThrusterPowerKw: 1800,
      sternThrusterPowerKw: 0,
      singleTugBollardPullTons: 50,
    };

    const res = evaluateBerthingForcesAndTugs(stormBerthInput);
    expect(res.selfBerthingSufficient).toBe(false);
    expect(res.totalEnvironmentalDemandTons).toBeGreaterThan(40);
    expect(res.netDeficitTons).toBeGreaterThan(25);
    expect(res.requiredTugCount).toBeGreaterThanOrEqual(2);
    expect(res.recommendedTugBollardPullTonsEach).toBeGreaterThanOrEqual(35);

    const vecGroup = buildBerthingForceThreeGroup(stormBerthInput, res);
    expect(vecGroup.children.length).toBeGreaterThanOrEqual(3); // Çevresel yük + Baş itici + Römorkör vektörleri
  });
});
