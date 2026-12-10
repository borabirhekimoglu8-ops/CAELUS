import { describe, expect, it } from 'vitest';
import { SeaRouter, greatCircleNm, type MarnetGraphData } from '../../src/domain/voyage/seaRoute';
import marnet from '../../src/domain/voyage/marnetGraph.json';
import { decodeAisEta, estimateEta } from '../../src/domain/voyage/eta';
import {
  computeWaveMotion,
  parseOpenMeteoSeaState,
  sampleAt,
  waveMotionAttitude,
} from '../../src/domain/seaState/seaState';

const router = new SeaRouter(marnet as MarnetGraphData);
const IST = { lat: 41.0, lon: 28.98 };
const RTM = { lat: 51.95, lon: 4.05 };
const IZM = { lat: 38.44, lon: 27.14 };
const SHA = { lat: 31.23, lon: 121.47 };

describe('sea-lane routing', () => {
  it('routes Istanbul to Rotterdam round Europe, longer than the straight line', () => {
    const r = router.route(IST, RTM)!;
    expect(r.method).toBe('sea-network');
    const gc = greatCircleNm(IST.lat, IST.lon, RTM.lat, RTM.lon);
    // Real voyage via the Dardanelles, Gibraltar and the Channel is about 3,000 nm.
    expect(r.distanceNm).toBeGreaterThan(2700);
    expect(r.distanceNm).toBeLessThan(3500);
    expect(r.distanceNm).toBeGreaterThan(gc * 1.5);
    expect(r.passages).toEqual(['gibraltar', 'dover']);
  });

  it('routes Izmir to Istanbul through the Dardanelles (about 330 nm)', () => {
    const r = router.route(IZM, IST)!;
    expect(r.distanceNm).toBeGreaterThan(250);
    expect(r.distanceNm).toBeLessThan(420);
  });

  it('routes Rotterdam to Shanghai via Suez (about 10,500 nm), not overland', () => {
    const r = router.route(RTM, SHA)!;
    expect(r.distanceNm).toBeGreaterThan(9500);
    expect(r.distanceNm).toBeLessThan(12500);
    expect(r.passages).toEqual(expect.arrayContaining(['dover', 'gibraltar', 'suez', 'babelmandeb', 'malacca']));
    expect(r.passages).not.toContain('northeast');
  });

  it('uses a straight line inside one harbour', () => {
    const r = router.route({ lat: 41.0, lon: 28.98 }, { lat: 41.01, lon: 28.99 })!;
    expect(r.method).toBe('great-circle');
    expect(r.distanceNm).toBeLessThan(1);
  });
});

describe('ETA', () => {
  it('decodes the AIS ETA bit field and picks the year', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const pack = (mo: number, d: number, h: number, mi: number) => (mo << 16) | (d << 11) | (h << 6) | mi;
    expect(decodeAisEta(pack(12, 14, 6, 30), now)).toBe('2026-12-14T06:30:00.000Z');
    expect(decodeAisEta(pack(1, 3, 22, 0), now)).toBe('2027-01-03T22:00:00.000Z');
    expect(decodeAisEta(pack(0, 0, 24, 60), now)).toBeNull();
    expect(decodeAisEta(null, now)).toBeNull();
  });

  it('computes distance / speed and refuses when stopped or speed unknown', () => {
    expect(estimateEta({ distanceNm: 240, speedKn: 12, fromUtc: '2026-12-10T00:00:00Z' })).toEqual({
      reason: 'ok',
      etaUtc: '2026-12-10T20:00:00.000Z',
      hours: 20,
    });
    expect(estimateEta({ distanceNm: 240, speedKn: 0.1, fromUtc: '2026-12-10T00:00:00Z' }).reason).toBe('stopped');
    expect(estimateEta({ distanceNm: 240, speedKn: null, fromUtc: '2026-12-10T00:00:00Z' }).reason).toBe('no_speed');
  });
});

describe('sea state', () => {
  const marine = {
    current: { time: '2026-12-10T12:00', wave_height: 2.4, wave_direction: 270, wave_period: 7.5, swell_wave_height: 1.1, ocean_current_velocity: 1.852 },
    hourly: { time: ['2026-12-10T12:00', '2026-12-10T13:00'], wave_height: [2.4, null], wave_direction: [270, 275], wave_period: [7.5, 7.6] },
  };
  const weather = {
    current: { time: '2026-12-10T12:00', wind_speed_10m: 22, wind_direction_10m: 265, visibility: 18520 },
    hourly: { time: ['2026-12-10T12:00', '2026-12-10T13:00'], wind_speed_10m: [22, 24] },
  };

  it('merges marine and wind answers and keeps missing values null', () => {
    const s = parseOpenMeteoSeaState(54, 10, marine, weather);
    expect(s.current?.waveHeightM).toBe(2.4);
    expect(s.current?.windKn).toBe(22);
    expect(s.current?.visibilityNm).toBe(10);
    expect(s.current?.currentKn).toBe(1);
    expect(s.current?.seaTempC).toBeNull();
    expect(s.hourly).toHaveLength(2);
    expect(s.hourly[1].waveHeightM).toBeNull();
    expect(s.hourly[1].windKn).toBe(24);
    expect(sampleAt(s, '2026-12-10T13:20:00Z')?.timeUtc).toBe('2026-12-10T13:00:00.000Z');
    expect(sampleAt(s, '2026-12-20T13:00:00Z')).toBeNull();
  });

  it('returns no current block when neither model answered', () => {
    const s = parseOpenMeteoSeaState(54, 10, null, null);
    expect(s.current).toBeNull();
    expect(s.hourly).toHaveLength(0);
  });

  it('rolls more in beam seas and pitches more in head seas', () => {
    const base = { waveHeightM: 3, wavePeriodS: 8, waveFromDeg: 0, loaMeters: 180, beamMeters: 30 };
    const head = computeWaveMotion({ ...base, headingDeg: 0 });
    const beam = computeWaveMotion({ ...base, headingDeg: 90 });
    expect(head.relativeWaveDeg).toBe(0);
    expect(beam.relativeWaveDeg).toBe(90);
    expect(beam.rollAmpRad).toBeGreaterThan(head.rollAmpRad * 5);
    expect(head.pitchAmpRad).toBeGreaterThan(beam.pitchAmpRad * 5);
    // 3 m, 8 s on a 30 m beam: a few degrees of roll, never capsizing numbers.
    expect((beam.rollAmpRad * 180) / Math.PI).toBeGreaterThan(2);
    expect((beam.rollAmpRad * 180) / Math.PI).toBeLessThan(8);
    expect(head.waveLengthM).toBeCloseTo(99.9, 0);
  });

  it('shortens the encounter period when steaming into the waves and flags unknown heading', () => {
    const base = { waveHeightM: 2, wavePeriodS: 8, waveFromDeg: 0, loaMeters: 120, beamMeters: 20 };
    const still = computeWaveMotion({ ...base, headingDeg: 0, speedKn: 0 });
    const into = computeWaveMotion({ ...base, headingDeg: 0, speedKn: 15 });
    expect(still.encounterPeriodS).toBeCloseTo(8, 1);
    expect(into.encounterPeriodS).toBeLessThan(6);
    const unknown = computeWaveMotion({ ...base, headingDeg: null });
    expect(unknown.headingKnown).toBe(false);
    expect(unknown.relativeWaveDeg).toBe(45);
    const calm = computeWaveMotion({ ...base, waveHeightM: 0, headingDeg: 0 });
    expect(waveMotionAttitude(calm, 3).rollRad).toBe(0);
  });
});
