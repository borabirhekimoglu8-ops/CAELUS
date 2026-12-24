import { describe, expect, it } from 'vitest';
import type { WaveGridFile } from '../src/domain/seaLayers/grid';
import table from '../src/domain/seaState/sameSea.json';
import { isSameSea } from '../src/domain/seaState/sameSea';
import { sampleWaveGridAsOpenMeteoMarine } from '../src/domain/seaState/waveGridMarine';

const NOW = Date.parse('2026-12-23T21:30:00Z');
/** The sea cells of the real grid of 23 December 2026 around the places below, with their heights. */
const CELLS: Record<string, number> = {
  '40_25': 1.3, '37.5_25': 0.5, '35_25': 0.9, '32.5_32.5': 1, '35_35': 0.8, '27.5_35': 0.1, '2.5_105': 1.2, '0_105': 0.5,
  '-25_-47.5': 0.8, '-25_-45': 1.1, '-5_40': 1.7, '37.5_20': 1, '35_-7.5': 2.2, '10_-80': 1, '7.5_-80': 0.7, '-17.5_-180': 1.7,
  '42.5_35': 0, '42.5_30': 0, '45_30': 0,
};
const grid: WaveGridFile = {
  version: 1, generated_utc: '2026-12-23T21:27:05Z', model: 'ncep_gfswave025', step_deg: 2.5, lat_min: -77.5, lon_min: -180, nlat: 63, nlon: 144,
  steps: [{ valid_utc: '2026-12-23T21:00:00Z', wave_height_m: Array.from({ length: 63 * 144 }, (_, i) => CELLS[`${-77.5 + Math.floor(i / 144) * 2.5}_${-180 + (i % 144) * 2.5}`] ?? null) }],
};
const waveAt = (lat: number, lon: number) => sampleWaveGridAsOpenMeteoMarine(grid, lat, lon, NOW);

describe('the wave of the same sea', () => {
  it.each([
    ['Tekirdag', 40.97, 27.5],
    ['Bandirma', 40.35, 27.97],
    ['the middle of Marmara', 40.7, 28.2],
    ['Suez', 29.95, 32.55],
    ['Gelibolu, between Marmara and the Gulf of Saros', 40.41, 26.67],
    ['Itea, in the Gulf of Corinth', 38.43, 22.42],
    ['Istanbul, at the Black Sea', 41.24, 29.12],
    ['Constanta, on the Black Sea', 44.1, 28.7],
    ['Bischofshofen, in the Alps', 47.42, 13.22],
  ])('stays unknown at %s', (_, lat, lon) => {
    expect(waveAt(lat, lon)).toBeNull();
  });

  it.each([
    ['Piraeus', 37.94, 23.62, 0.5],
    ['Singapore', 1.26, 103.82, 1.2],
    ['Santos', -23.98, -46.3, 0.8],
    ['Mombasa', -4.05, 39.68, 1.7],
    ['Izmir', 38.44, 27.14, 0.5],
    ['Canakkale, outside the closed strait', 40.05, 26.2, 1.3],
    ['Port Said, on the Mediterranean end of the canal', 31.25, 32.3, 1],
    ['Tangier, on the Atlantic side', 35.79, -5.8, 2.2],
    ['Fiji, across the date line', -17.5, 179.4, 1.7],
  ])('is kept at %s', (_, lat, lon, heightM) => {
    expect(waveAt(lat, lon)?.marine.current?.wave_height).toBe(heightM);
  });

  it('takes the Pacific at Balboa, though the Caribbean is nearer across the isthmus', () => {
    expect(waveAt(8.95, -79.57)).toMatchObject({ cellLat: 7.5, cellLon: -80 });
    expect(waveAt(9.36, -79.9)).toMatchObject({ cellLat: 10, cellLon: -80 });
  });

  it('says how far away the wave is', () => {
    expect(waveAt(37.94, 23.62)!.distanceNm).toBeGreaterThan(65);
    expect(waveAt(37.94, 23.62)!.distanceNm).toBeLessThan(75);
  });

  it('answers for any point, and never for a cell that is not next to it', () => {
    expect(isSameSea({ lat: 31.3, lon: -41.2 }, { lat: 32.5, lon: -40 })).toBe(true);
    expect(isSameSea({ lat: 31.3, lon: -41.2 }, { lat: 40, lon: -40 })).toBe(false);
    expect(isSameSea({ lat: 90, lon: 0 }, { lat: 77.5, lon: 0 })).toBe(false);
    expect(isSameSea({ lat: -17.5, lon: 180 }, { lat: -17.5, lon: 180 })).toBe(true);
    expect(isSameSea({ lat: -17.5, lon: -180 }, { lat: -17.5, lon: 177.5 })).toBe(true);
  });

  it('covers the whole world, square by square', () => {
    expect(table.rows * table.step_deg).toBe(160);
    expect(table.cols * table.step_deg).toBe(360);
    expect(table.closed_straits).toEqual(expect.arrayContaining(['Dardanelles', 'Bosphorus', 'Gibraltar', 'Bab el Mandeb']));
  });
});
