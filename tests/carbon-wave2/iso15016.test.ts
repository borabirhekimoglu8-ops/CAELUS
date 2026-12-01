import { describe, it, expect } from 'vitest';
import {
  buildIso15016WaveLossLayer,
  evaluateIso15016WaveWindLoss,
} from '../../src/map/Iso15016WaveLoss';

describe('CARBON DALGA 2 — ISO 15016 Dalga & Rüzgâr Hız Kaybı ve Ek Yakıt Katmanı', () => {
  // Tam kuzeye (000°) uzanan 60 NM açık deniz koridoru
  const northboundTrack: [number, number][] = [
    [25.0, 36.0],
    [25.0, 36.5],
    [25.0, 37.0],
  ];

  it('1. Sakin denizde (Hs = 0, rüzgâr = 0) hız kaybı ve ek yakıt sıfırdır', () => {
    const calm = evaluateIso15016WaveWindLoss({
      pathCoords: northboundTrack,
      calmWaterSpeedKnots: 22.0,
      displacementTons: 4200,
      loaMeters: 120,
      waveHeightMeters: 0,
      waveFromDirectionDeg: 0,
      windSpeedKnots: 0,
      windFromDirectionDeg: 0,
    });

    expect(calm.maxSpeedLossKnots).toBe(0);
    expect(calm.totalExtraFuelKg).toBe(0);
    expect(calm.averageEffectiveSpeedKnots).toBeCloseTo(22.0, 1);
  });

  it('2. Pruva dalgası (0° karşılaşma), borda (90°) ve pupa dalgasından (180°) kesin olarak daha yüksek hız kaybı ve ek yakıt üretir', () => {
    const headSea = evaluateIso15016WaveWindLoss({
      pathCoords: northboundTrack,
      calmWaterSpeedKnots: 22.0,
      displacementTons: 2800,
      loaMeters: 95,
      waveHeightMeters: 3.2,
      waveFromDirectionDeg: 0, // Kuzeyden gelen tam pruva dalgası
      windSpeedKnots: 28,
      windFromDirectionDeg: 0,
    });

    const beamSea = evaluateIso15016WaveWindLoss({
      pathCoords: northboundTrack,
      calmWaterSpeedKnots: 22.0,
      displacementTons: 2800,
      loaMeters: 95,
      waveHeightMeters: 3.2,
      waveFromDirectionDeg: 90, // Doğudan gelen borda dalgası
      windSpeedKnots: 28,
      windFromDirectionDeg: 90,
    });

    const followingSea = evaluateIso15016WaveWindLoss({
      pathCoords: northboundTrack,
      calmWaterSpeedKnots: 22.0,
      displacementTons: 2800,
      loaMeters: 95,
      waveHeightMeters: 3.2,
      waveFromDirectionDeg: 180, // Güneyden gelen pupa dalgası
      windSpeedKnots: 28,
      windFromDirectionDeg: 180,
    });

    expect(headSea.maxSpeedLossKnots).toBeGreaterThan(beamSea.maxSpeedLossKnots);
    expect(beamSea.maxSpeedLossKnots).toBeGreaterThan(followingSea.maxSpeedLossKnots);
    expect(headSea.totalExtraFuelKg).toBeGreaterThan(beamSea.totalExtraFuelKg);
    expect(beamSea.totalExtraFuelKg).toBeGreaterThan(followingSea.totalExtraFuelKg);
    expect(headSea.totalTimePenaltyMinutes).toBeGreaterThan(5);

    const layer = buildIso15016WaveLossLayer(headSea, false);
    expect(layer.id).toBe('iso15016-wave-wind-speed-loss');
  });
});
