import { describe, expect, it } from 'vitest';
import { distanceKm, openingSentence, type Facts } from '../../src/world/sentence';

const none: Facts = { myShips: [], ships: null, cyclones: null, straits: null, waves: null };
const ship = { mmsi: '1', name: 'A', lat: 15, lon: 130, sogKn: null, headingDeg: null, reportedAt: '', source: '', lengthM: null, beamM: null, draughtM: null, destination: null, imo: null, shipType: null };
const storms = { status: 'ok' as const, storms: [{ name: 'S', position: [131, 15], maxWindKmh: 100 } as never], observedUtc: null, stale: false };
const waves = {
  model: 'm',
  step: 0,
  file: { version: 1 as const, generated_utc: '', model: 'm', step_deg: 10, lat_min: 0, lon_min: 0, nlat: 2, nlon: 2, steps: [{ valid_utc: '2026-12-22T00:00:00Z', wave_height_m: [1, null, 6.5, 2] }] },
};

describe('opening sentence', () => {
  it('says nothing when nothing is known', () => {
    expect(openingSentence(none)).toBeNull();
  });

  it('takes the highest real wave, with the model named', () => {
    const s = openingSentence({ ...none, waves })!;
    expect(s.text).toContain('6.5 m');
    expect(s.text).toContain('10°N 0°E');
    expect(s.source).toContain('m ·');
  });

  it('puts an active storm before the waves', () => {
    expect(openingSentence({ ...none, waves, cyclones: storms })!.text).toContain('S');
    expect(openingSentence({ ...none, waves, cyclones: { ...storms, storms: [] } })!.text).toContain('6.5');
  });

  it('puts the signed-in ships first: near a storm, then silent ones', () => {
    const myShips = [{ name: 'A', imo: '', mmsi: '1' }, { name: 'B', imo: '', mmsi: '' }];
    expect(openingSentence({ ...none, myShips, ships: [ship], cyclones: storms })!.text).toContain('km');
    expect(openingSentence({ ...none, myShips, ships: [ship] })!.text).toContain('1 of your 2');
    expect(distanceKm(15, 130, 15, 131)).toBeGreaterThan(100);
  });
});
