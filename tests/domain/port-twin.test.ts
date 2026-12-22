import { describe, expect, it } from 'vitest';
import { PORT_TWINS, TYPICAL_LENGTH_M, buildPortTwinSnapshot, categoryOf, validImo } from '../../src/domain/seaTwin/portTwin';
import { SEA_TWIN_AREAS, isInBox } from '../../src/domain/seaTwin/areas';
// @ts-expect-error plain ESM script without types
import { OSM_ATTRIBUTION, kindOf, loadPortTwins, overpassQuery, parsePortTwinsSource, toFeatures, validatePortTwinGeoJson } from '../../scripts/build-port-twin.mjs';

const T0 = Date.parse('2026-12-21T16:00:00Z');
const RTM = PORT_TWINS[0];

describe('Port twin (Task 13, Track A4)', () => {
  it('sits inside its sea twin area observe box', () => {
    for (const p of PORT_TWINS) {
      const area = SEA_TWIN_AREAS.find((a) => a.id === p.area)!;
      expect(isInBox(p.box[0], p.box[1], area.observeBox) && isInBox(p.box[2], p.box[3], area.observeBox)).toBe(true);
    }
  });

  it('covers three ports on three continents, each inside its area predict box so its bands apply', () => {
    expect(PORT_TWINS.map((p) => p.unlocode)).toEqual(['NLRTM', 'SGSIN', 'USHOU']);
    expect(new Set(PORT_TWINS.map((p) => p.area)).size).toBe(3);
    for (const p of PORT_TWINS) {
      const area = SEA_TWIN_AREAS.find((a) => a.id === p.area)!;
      expect(isInBox(p.box[0], p.box[1], area.predictBox) && isInBox(p.box[2], p.box[3], area.predictBox)).toBe(true);
    }
  });

  it('classes AIS ship types', () => {
    expect(categoryOf(52)).toBe('tug');
    expect(categoryOf(50)).toBe('pilot');
    expect(categoryOf(84)).toBe('tanker');
    expect(categoryOf(71)).toBe('cargo');
    expect(categoryOf(60)).toBe('passenger');
    expect(categoryOf(null)).toBe('other');
  });

  it('keeps fresh ships in the box, uses AIS length when sent and marks the rest, with no identity', () => {
    const snap = buildPortTwinSnapshot(
      RTM,
      [
        { lat: 51.95, lon: 4.05, sogKn: 0, cogDeg: 12, headingDeg: 270, navStatus: 5, shipType: 71, lengthM: 366, imo: '9074729', tMs: T0 - 10 * 60_000 },
        { lat: 51.96, lon: 4.1, sogKn: 6, cogDeg: 90, headingDeg: null, navStatus: 0, shipType: 52, lengthM: null, tMs: T0 },
        { lat: 51.96, lon: 4.1, sogKn: 0, cogDeg: 90, headingDeg: null, navStatus: 1, shipType: 80, lengthM: 2000, tMs: T0 },
        { lat: 51.95, lon: 4.05, sogKn: 0, cogDeg: 0, navStatus: 5, shipType: 71, lengthM: 200, tMs: T0 - 3 * 3_600_000 },
        { lat: 50.0, lon: 4.05, sogKn: 0, cogDeg: 0, navStatus: 5, shipType: 71, lengthM: 200, tMs: T0 },
      ],
      T0
    );
    expect(snap.ships).toHaveLength(3);
    const cargo = snap.ships.find((s) => s.category === 'cargo')!;
    expect(cargo).toMatchObject({ lengthM: 366, lengthFromType: false, headingDeg: 270, cogDeg: 12, ageMin: 10, imo: '9074729' });
    expect(snap.ships.filter((x) => x.imo === null)).toHaveLength(2);
    const tug = snap.ships.find((s) => s.category === 'tug')!;
    expect(tug).toMatchObject({ lengthM: TYPICAL_LENGTH_M.tug, lengthFromType: true, headingDeg: 90 });
    // A 2 km length is not believable: drawn at the type's size. Stopped with no heading: no direction.
    const tanker = snap.ships.find((s) => s.category === 'tanker')!;
    expect(tanker).toMatchObject({ lengthFromType: true, headingDeg: null });
    expect(snap.counts).toMatchObject({ cargo: 1, tug: 1, tanker: 1 });
    expect(Object.keys(cargo).sort()).toEqual(['ageMin', 'category', 'cogDeg', 'headingDeg', 'imo', 'lat', 'lengthFromType', 'lengthM', 'lon', 'navStatus', 'sogKn']);
  });

  it('keeps only IMO numbers that pass the check digit', () => {
    expect(validImo('9074729')).toBe('9074729');
    expect(validImo('IMO 9074729')).toBe('9074729');
    expect(validImo('9074728')).toBeNull();
    expect(validImo('123')).toBeNull();
    expect(validImo(null)).toBeNull();
  });

  it('turns Overpass elements into twin features', () => {
    expect(overpassQuery(RTM.box)).toContain('51.86,3.3,52.12,4.4');
    expect(kindOf({ man_made: 'quay' })).toBe('quay');
    expect(kindOf({ 'seamark:type': 'anchorage' })).toBe('anchorage');
    expect(kindOf({ highway: 'primary' })).toBeNull();
    const ring = [
      { lat: 51.9, lon: 4.0 },
      { lat: 51.91, lon: 4.0 },
      { lat: 51.91, lon: 4.01 },
      { lat: 51.9, lon: 4.0 },
    ];
    const f = toFeatures({
      elements: [
        { type: 'way', id: 1, tags: { man_made: 'quay', name: 'Amazonehaven' }, geometry: ring.slice(0, 2) },
        { type: 'way', id: 2, tags: { 'seamark:type': 'anchorage', name: 'Maas Center' }, geometry: ring },
        { type: 'node', id: 3, lat: 51.95, lon: 4.02, tags: { 'seamark:type': 'berth', 'seamark:berth:ref': '7' } },
        { type: 'way', id: 4, tags: { highway: 'primary' }, geometry: ring },
      ],
    });
    expect(f.map((x: { properties: { kind: string }; geometry: { type: string } }) => [x.properties.kind, x.geometry.type])).toEqual([
      ['quay', 'LineString'],
      ['anchorage', 'Polygon'],
      ['berth', 'Point'],
    ]);
    expect(f[2].properties.ref).toBe('7');
  });

  it('reads PORT_TWINS directly from portTwin.ts so adding a port is one list entry', () => {
    const loaded = loadPortTwins();
    expect(loaded).toEqual(PORT_TWINS.map((p) => ({ unlocode: p.unlocode, box: [...p.box] })));

    const syntheticSource = `
      export const PORT_TWINS: readonly PortTwinDef[] = [
        { unlocode: 'NLRTM', name: 'Rotterdam', area: 'rotterdam_approaches', box: [51.86, 3.3, 52.12, 4.4] },
        { unlocode: 'GRPIR', name: 'Piraeus', area: 'aegean_marmara', box: [37.9, 23.58, 37.98, 23.68] },
      ];
    `;
    expect(parsePortTwinsSource(syntheticSource)).toEqual([
      { unlocode: 'NLRTM', box: [51.86, 3.3, 52.12, 4.4] },
      { unlocode: 'GRPIR', box: [37.9, 23.58, 37.98, 23.68] },
    ]);
  });

  it('drops non-finite Overpass coordinates and validates GeoJSON geometry and ODbL credit', () => {
    const features = toFeatures({
      elements: [
        { type: 'node', id: 10, lat: 51.95, lon: Number.NaN, tags: { 'seamark:type': 'berth' } },
        {
          type: 'way',
          id: 11,
          tags: { man_made: 'quay' },
          geometry: [
            { lat: 51.9, lon: 4.0 },
            { lat: Number.NaN, lon: 4.01 },
            { lat: 51.91, lon: 4.02 },
          ],
        },
        {
          type: 'way',
          id: 12,
          tags: { 'seamark:type': 'anchorage' },
          geometry: [
            { lat: 51.9, lon: 4.0 },
            { lat: 51.91, lon: 4.01 },
            { lat: 51.9, lon: 4.0 },
            { lat: 51.9, lon: 4.0 },
          ],
        },
      ],
    });
    // Node with NaN lon dropped; way 11 keeps 2 finite points; degenerate 2-vertex ring degrades to LineString
    expect(features).toHaveLength(2);
    expect(features[0].geometry).toEqual({ type: 'LineString', coordinates: [[4, 51.9], [4.02, 51.91]] });
    expect(features[1].geometry.type).toBe('LineString');

    expect(OSM_ATTRIBUTION).toBe('© OpenStreetMap contributors, ODbL');
    const validFc = {
      type: 'FeatureCollection',
      attribution: OSM_ATTRIBUTION,
      features,
    };
    expect(validatePortTwinGeoJson(validFc)).toEqual({ valid: true, errors: [] });

    const missingCredit = validatePortTwinGeoJson({ type: 'FeatureCollection', features });
    expect(missingCredit.valid).toBe(false);

    const badPoly = validatePortTwinGeoJson({
      type: 'FeatureCollection',
      attribution: OSM_ATTRIBUTION,
      features: [
        {
          type: 'Feature',
          properties: { kind: 'basin' },
          geometry: { type: 'Polygon', coordinates: [[[4.0, 51.9], [4.1, 51.9], [4.1, 51.95], [4.0, 51.95]]] },
        },
      ],
    });
    expect(badPoly.valid).toBe(false);
  });
});
