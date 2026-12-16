import { describe, expect, it } from 'vitest';
import wrecksFixture from '../fixtures/seaLayers/emodnet-wwshipwrecks-bosphorus.json';
import gdacsFixture from '../fixtures/seaLayers/gdacs-tc-eventlist-murasu.json';
import { isOlderThanCadence, okEnvelope, parseBbox, unknownEnvelope } from '../../src/domain/seaLayers/layerMeta';
import { parseWrecksGeoJson, wrecksWfsUrl } from '../../src/domain/seaLayers/wrecks';
import { gdacsUtc, isGdacsUrl, packObservedUtc, parseGdacsEventList, parseGdacsTcGeometry, thinRing } from '../../src/domain/seaLayers/cyclones';
import { earthSearchUrl, isSentinelPreviewUrl, parseEarthSearchLatest } from '../../src/domain/seaLayers/sentinel2';
import { stationsFromCoverage } from '../../src/domain/seaLayers/stations';
import { gridAxes, pickStepIndex, windFromUv } from '../../src/domain/seaLayers/grid';

const NOW = Date.parse('2026-12-16T12:00:00Z');

describe('sea layer envelope and stale rule', () => {
  it('marks data older than the source cadence as stale, like the TrustDot', () => {
    expect(isOlderThanCadence('2026-12-16T11:00:00Z', 3600, NOW)).toBe(false);
    expect(isOlderThanCadence('2026-12-16T10:59:00Z', 3600, NOW)).toBe(true);
    expect(isOlderThanCadence(null, 3600, NOW)).toBe(true);
  });

  it('degrades to bilinmiyor with no data when a feed fails', () => {
    const env = unknownEnvelope('wrecks', 'EMODnet 503 döndü.', NOW);
    expect(env).toMatchObject({ status: 'bilinmiyor', data: null, stale: true, reason: 'EMODnet 503 döndü.' });
    expect(env.attribution).toMatch(/EMODnet/);
  });

  it('carries source, licence and credit on every ok answer', () => {
    const env = okEnvelope('sentinel2', { x: 1 }, '2026-12-15T10:56:41.102Z', NOW);
    expect(env.status).toBe('ok');
    expect(env.stale).toBe(false);
    expect(env.attribution).toBe('Contains modified Copernicus Sentinel data');
    expect(env.licence).toMatch(/Copernicus/);
  });

  it('accepts only sane, small boxes', () => {
    expect(parseBbox('40.7,28.4,41.6,29.6', 6)).toEqual({ south: 40.7, west: 28.4, north: 41.6, east: 29.6 });
    expect(parseBbox('40,20,50,30', 6)).toBeNull();
    expect(parseBbox('41,28,40,29', 6)).toBeNull();
    expect(parseBbox('a,b,c,d', 6)).toBeNull();
    expect(parseBbox(null, 6)).toBeNull();
  });
});

describe('EMODnet worldwide wrecks (real feature captured 2026-12-16)', () => {
  it('turns "n/a" into null and keeps the charted facts', () => {
    const page = parseWrecksGeoJson(wrecksFixture);
    expect(page).not.toBeNull();
    expect(page!.wrecks).toHaveLength(1);
    expect(page!.wrecks[0]).toMatchObject({
      id: '82666',
      lat: 41.2666667,
      lon: 29.0833333,
      category: 'Non-dangerous wreck',
      name: null,
      vesselType: null,
      depthM: null,
      waterDepthM: 38,
      lastAmended: '20150616',
    });
    expect(page!.matched).toBe(122);
    expect(page!.truncated).toBe(true);
    expect(page!.newestAmendmentUtc).toBe('2015-06-16T00:00:00Z');
  });

  it('asks WFS 2.0 with latitude first and a capped count', () => {
    const u = new URL(wrecksWfsUrl({ south: 40.7, west: 28.4, north: 41.6, east: 29.6 }, 5000));
    expect(u.origin).toBe('https://ows.emodnet-humanactivities.eu');
    expect(u.searchParams.get('typeNames')).toBe('emodnet:wwshipwrecks');
    expect(u.searchParams.get('count')).toBe('500');
    expect(u.searchParams.get('bbox')).toBe('40.7,28.4,41.6,29.6,urn:ogc:def:crs:EPSG::4326');
  });

  it('rejects answers that are not a FeatureCollection', () => {
    expect(parseWrecksGeoJson({ error: 'x' })).toBeNull();
  });
});

describe('GDACS tropical cyclones', () => {
  it('parses the real event list entry (MURASU-26, captured 2026-12-16)', () => {
    const events = parseGdacsEventList(gdacsFixture);
    expect(events).toHaveLength(1);
    expect(events![0]).toMatchObject({
      eventId: 1001346,
      episodeId: 10,
      name: 'MURASU-26',
      alertLevel: 'Red',
      isCurrent: false,
      fromUtc: '2026-11-01T00:00:00.000Z',
      toUtc: '2026-11-03T06:00:00.000Z',
      agency: 'JTWC',
      maxWindKmh: 157,
      position: [80.2, 15.8],
      geometryUrl: 'https://www.gdacs.org/gdacsapi/api/polygons/getgeometry?eventtype=TC&eventid=1001346&episodeid=10',
    });
  });

  it('reads GDACS zone-less dates as UTC and follows only GDACS https links', () => {
    expect(gdacsUtc('2026-11-04T06:01:20')).toBe('2026-11-04T06:01:20.000Z');
    expect(gdacsUtc('soon')).toBeNull();
    expect(isGdacsUrl('https://www.gdacs.org/x')).toBe(true);
    expect(isGdacsUrl('https://gdacs.org.evil.test/x')).toBe(false);
    expect(isGdacsUrl('http://www.gdacs.org/x')).toBe(false);
  });

  it('joins track segments in order and keeps cone and wind buffers (GDACS class names)', () => {
    // Parser logic test: class names as measured in the real geometry document, tiny coordinates.
    const ring = (x: number) => [[[x, 10], [x + 1, 10], [x + 1, 11], [x, 10]]];
    const geo = parseGdacsTcGeometry({
      type: 'FeatureCollection',
      features: [
        { geometry: { type: 'LineString', coordinates: [[80.3, 15.5], [80.2, 15.8]] }, properties: { Class: 'Line_Line_1' } },
        { geometry: { type: 'LineString', coordinates: [[80.5, 15.0], [80.3, 15.5]] }, properties: { Class: 'Line_Line_0' } },
        { geometry: { type: 'Polygon', coordinates: ring(80) }, properties: { Class: 'Poly_Cones' } },
        { geometry: { type: 'Polygon', coordinates: ring(81) }, properties: { Class: 'Poly_Red' } },
        { geometry: { type: 'Polygon', coordinates: ring(82) }, properties: { Class: 'Point_Polygon_Point_0' } },
        { geometry: { type: 'Point', coordinates: [80.2, 15.8] }, properties: { Class: 'Point_Centroid' } },
      ],
    });
    expect(geo!.track).toEqual([[80.5, 15.0], [80.3, 15.5], [80.2, 15.8]]);
    expect(geo!.cone).toHaveLength(1);
    expect(geo!.windBuffers.map((b) => b.level)).toEqual(['Red']);
  });

  it('thins long rings but keeps the closing vertex', () => {
    const ring = Array.from({ length: 1000 }, (_, i) => [i / 10, 0] as [number, number]);
    const thin = thinRing(ring, 100);
    expect(thin.length).toBeLessThanOrEqual(101);
    expect(thin[thin.length - 1]).toEqual(ring[999]);
  });

  it('uses the build time as observation when nothing is current', () => {
    expect(packObservedUtc({ version: 1, generated_utc: '2026-12-16T09:23:00Z', source_url: '', cyclones: [], listed_events: 15 })).toBe(
      '2026-12-16T09:23:00Z'
    );
  });
});

describe('Sentinel-2 latest scene (Earth Search STAC)', () => {
  const item = {
    type: 'FeatureCollection',
    features: [
      {
        id: 'S2C_31UET_20261215_0_L2A',
        bbox: [3.0, 51.3, 4.6, 52.3],
        properties: { datetime: '2026-12-15T10:56:41.102000Z', 'eo:cloud_cover': 92.029238, platform: 'sentinel-2c' },
        assets: {
          thumbnail: {
            href: 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/31/U/ET/2026/12/S2C_31UET_20261215_0_L2A/preview.jpg',
          },
        },
      },
    ],
  };

  it('keeps the id, time, cloud cover and the public preview (values seen in the 2026-12-16 probe)', () => {
    expect(parseEarthSearchLatest(item)).toMatchObject({
      id: 'S2C_31UET_20261215_0_L2A',
      datetimeUtc: '2026-12-15T10:56:41.102Z',
      cloudPct: 92,
      platform: 'sentinel-2c',
    });
  });

  it('refuses previews from any other host and tells "no scene" from "unreadable"', () => {
    expect(isSentinelPreviewUrl('https://evil.test/preview.jpg')).toBe(false);
    const bad = structuredClone(item);
    bad.features[0]!.assets.thumbnail.href = 'https://evil.test/p.jpg';
    expect(parseEarthSearchLatest(bad)).toBeUndefined();
    expect(parseEarthSearchLatest({ type: 'FeatureCollection', features: [] })).toBeNull();
  });

  it('searches the last 30 days, newest first, with a cloud limit', () => {
    const u = new URL(earthSearchUrl({ south: 51.8, west: 3.9, north: 52.1, east: 4.4 }, NOW));
    expect(u.searchParams.get('bbox')).toBe('3.9,51.8,4.4,52.1');
    expect(u.searchParams.get('sortby')).toBe('-properties.datetime');
    expect(u.searchParams.get('datetime')).toBe('2026-11-16T12:00:00.000Z/2026-12-16T12:00:00.000Z');
    expect(JSON.parse(u.searchParams.get('query')!)).toEqual({ 'eo:cloud_cover': { lt: 60 } });
  });
});

describe('station layer privacy', () => {
  it('rounds to 0.1° and drops station id and label even for exact opt-in positions', () => {
    const out = stationsFromCoverage({
      stations: [
        { station_id: 'st_abc', label: 'Ahmet’s roof', station_kind: 'shore', lat: 41.01234, lon: 28.97891, precision_deg: 0.0001, last_seen_utc: '2026-12-16T11:50:00Z', range_nm: 31.5, messages_per_hour: 420 },
        { station_id: 'st_def', label: 'x', station_kind: 'ship', lat: null, lon: null, last_seen_utc: null },
      ],
    });
    expect(out!.stations).toEqual([{ lat: 41, lon: 29, kind: 'shore', lastSeenUtc: '2026-12-16T11:50:00Z', rangeNm: 31.5, messagesPerHour: 420 }]);
    expect(JSON.stringify(out)).not.toMatch(/st_abc|Ahmet/);
    expect(out!.newestUtc).toBe('2026-12-16T11:50:00Z');
  });
});

describe('coarse wave/wind grid', () => {
  it('covers the globe at 2.5° between 77.5°S and 77.5°N', () => {
    const { lats, lons } = gridAxes();
    expect(lats[0]).toBe(-77.5);
    expect(lats[lats.length - 1]).toBe(77.5);
    expect(lats).toHaveLength(63);
    expect(lons).toHaveLength(144);
  });

  it('picks the latest step that is not in the future', () => {
    const steps = ['2026-12-16T09:00:00Z', '2026-12-16T12:00:00Z', '2026-12-16T15:00:00Z'];
    expect(pickStepIndex(steps, NOW)).toBe(1);
    expect(pickStepIndex(steps, Date.parse('2026-12-16T08:00:00Z'))).toBe(0);
  });

  it('turns u/v into knots and the direction the wind comes from', () => {
    expect(windFromUv(0, -10)).toEqual({ speedKn: 19.4, fromDeg: 0 });
    expect(windFromUv(-10, 0)).toEqual({ speedKn: 19.4, fromDeg: 90 });
  });
});
