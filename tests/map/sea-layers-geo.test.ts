import { describe, expect, it } from 'vitest';
import { cyclonesToGeoJson, sceneCorners, stationsToGeoJson, waveGridToGeoJson, windGridToGeoJson, wrecksToGeoJson } from '../../src/map/seaLayersGeo';
import type { WaveGridFile, WindGridFile } from '../../src/domain/seaLayers/grid';
import type { CyclonePack } from '../../src/domain/seaLayers/cyclones';
import { parseWrecksGeoJson } from '../../src/domain/seaLayers/wrecks';
import wrecksFixture from '../fixtures/seaLayers/emodnet-wwshipwrecks-bosphorus.json';

const header = { version: 1 as const, generated_utc: '2026-12-16T09:40:00Z', step_deg: 2.5, lat_min: 40, lon_min: 25, nlat: 2, nlon: 2 };
const NOW = Date.parse('2026-12-16T10:00:00Z');

describe('sea layer GeoJSON converters', () => {
  it('draws one polygon per wave cell that has a value, never guessing the gaps', () => {
    const file = {
      ...header,
      model: 'ncep_gfswave025',
      steps: [
        { valid_utc: '2026-12-16T09:00:00Z', wave_height_m: [1.2, null, 0.4, 3.1] },
        { valid_utc: '2026-12-16T12:00:00Z', wave_height_m: [9, 9, 9, 9] },
      ],
    } as unknown as WaveGridFile;
    const { geo, validUtc } = waveGridToGeoJson(file, NOW);
    expect(validUtc).toBe('2026-12-16T09:00:00Z');
    expect(geo.features.map((f) => f.properties?.h)).toEqual([1.2, 0.4, 3.1]);
    const ring = (geo.features[0].geometry as GeoJSON.Polygon).coordinates[0];
    expect(ring[0]).toEqual([23.75, 38.75]);
    expect(ring[2]).toEqual([26.25, 41.25]);
  });

  it('points wind segments downwind and carries speed in knots', () => {
    const file = {
      ...header,
      model: 'ecmwf_ifs025',
      steps: [{ valid_utc: '2026-12-16T09:00:00Z', u_ms: [10, null, 0.1, 0], v_ms: [0, null, 0.1, -10] }],
    } as unknown as WindGridFile;
    const { geo } = windGridToGeoJson(file, NOW);
    expect(geo.features).toHaveLength(2);
    const east = geo.features[0];
    const [a, b] = (east.geometry as GeoJSON.LineString).coordinates;
    expect(b[0]).toBeGreaterThan(a[0]);
    expect(east.properties?.from).toBe(270);
    expect(east.properties?.kn).toBeCloseTo(19.4, 1);
    const south = (geo.features[1].geometry as GeoJSON.LineString).coordinates;
    expect(south[1][1]).toBeLessThan(south[0][1]);
  });

  it('splits a cyclone into cone, wind buffers, track and current position', () => {
    const pack = {
      version: 1,
      generated_utc: '2026-12-16T09:00:00Z',
      source_url: 'https://www.gdacs.org',
      listed_events: 1,
      cyclones: [
        {
          name: 'TEST',
          alertLevel: 'Orange',
          maxWindKmh: 150,
          position: [120, 15],
          geometry: {
            track: [[121, 14], [120, 15], [118, 17]],
            cone: [[[119, 14], [122, 14], [122, 18], [119, 14]]],
            windBuffers: [{ level: 'Red', ring: [[119.5, 14.5], [120.5, 14.5], [120.5, 15.5], [119.5, 14.5]] }],
          },
        },
      ],
    } as unknown as CyclonePack;
    const g = cyclonesToGeoJson(pack);
    expect(g.areas.features.map((f) => f.properties?.kind)).toEqual(['cone', 'wind_Red']);
    expect(g.tracks.features).toHaveLength(1);
    expect(g.points.features[0].geometry).toEqual({ type: 'Point', coordinates: [120, 15] });
  });

  it('marks dangerous wrecks from the real EMODnet sample', () => {
    const page = parseWrecksGeoJson(wrecksFixture);
    expect(page).not.toBeNull();
    const geo = wrecksToGeoJson(page!);
    expect(geo.features).toHaveLength(page!.wrecks.length);
    for (const f of geo.features) expect(typeof f.properties?.dangerous).toBe('boolean');
  });

  it('keeps stations to kind and rounded position only', () => {
    const geo = stationsToGeoJson([{ lat: 41, lon: 29, kind: 'shore' } as never]);
    expect(Object.keys(geo.features[0].properties ?? {})).toEqual(['kind']);
  });

  it('orders image corners top-left, top-right, bottom-right, bottom-left', () => {
    expect(sceneCorners([3, 51, 4.5, 52])).toEqual([[3, 52], [4.5, 52], [4.5, 51], [3, 51]]);
  });
});
