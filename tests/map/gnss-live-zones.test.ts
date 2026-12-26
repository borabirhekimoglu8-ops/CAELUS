import { describe, expect, it } from 'vitest';
import type { GnssSafetyCell } from '../../src/domain/gnss';
import {
  buildLiveGnssSpoofingFeatureCollection,
  buildSpoofingAnomalyLayers,
  gnssSafetyCellsToJammingZones,
} from '../../src/map/SpoofingAnomalyLayer';
import { parseGnssSafetyEndpointReply } from '../../src/world/data/gnssSafety';

function makeCell(overrides: Partial<GnssSafetyCell> = {}): GnssSafetyCell {
  return {
    cellId: 'N60.0_E027.0',
    bbox: [27.0, 60.0, 27.5, 60.5],
    centerLon: 27.25,
    centerLat: 60.25,
    status: 'verified_warning',
    stale: false,
    pairedShips: 9,
    anomalousShips: 4,
    verifiedCommercialShips: 3,
    signals: ['S2B_CIRCULAR_RING'],
    windowStartUtc: '2026-12-25T10:00:00.000Z',
    windowEndUtc: '2026-12-25T10:15:00.000Z',
    sources: [
      {
        id: 'digitraffic',
        label: 'Fintraffic Digitraffic Marine',
        url: 'https://meri.digitraffic.fi',
        licence: 'CC-BY-4.0',
      },
    ],
    navWarningCitations: [],
    sha256: 'b1e2d3c4f5a60718293a4b5c6d7e8f90',
    ...overrides,
  };
}

describe('Route map live K8 GNSS jamming zones (zero hardcoded static circles)', () => {
  it('returns 0 GeoJSON features and 0 zones when verifiedCells is empty', () => {
    const fc = buildLiveGnssSpoofingFeatureCollection([]);
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(0);
    expect(gnssSafetyCellsToJammingZones([])).toEqual([]);
  });

  it('never promotes candidate, normal, unknown, or stale cells into verified warning polygons', () => {
    const nonVerifiedCells: GnssSafetyCell[] = [
      makeCell({ cellId: 'N40.5_E028.5', status: 'candidate', anomalousShips: 3 }),
      makeCell({ cellId: 'N36.0_E025.0', status: 'normal', anomalousShips: 0 }),
      makeCell({ cellId: 'N35.0_E033.0', status: 'unknown', anomalousShips: 0, pairedShips: 1 }),
      makeCell({ cellId: 'N55.0_E019.5', status: 'verified_warning', stale: true, anomalousShips: 5 }),
    ];

    expect(gnssSafetyCellsToJammingZones(nonVerifiedCells)).toEqual([]);
    expect(buildLiveGnssSpoofingFeatureCollection(nonVerifiedCells).features).toHaveLength(0);
  });

  it('converts a live verified_warning cell bbox [w, s, e, n] into an exact closed 5-vertex Polygon ring with metadata', () => {
    const cell = makeCell({
      cellId: 'N60.0_E027.0',
      bbox: [27.0, 60.0, 27.5, 60.5],
      anomalousShips: 4,
      pairedShips: 9,
      signals: ['S2B_CIRCULAR_RING'],
    });

    const fc = buildLiveGnssSpoofingFeatureCollection([cell]);
    expect(fc.features).toHaveLength(1);

    const feature = fc.features[0];
    expect(feature.geometry.type).toBe('Polygon');
    expect(feature.geometry.coordinates).toEqual([
      [
        [27.0, 60.0],
        [27.5, 60.0],
        [27.5, 60.5],
        [27.0, 60.5],
        [27.0, 60.0],
      ],
    ]);
    const ring = feature.geometry.coordinates[0];
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);

    expect(feature.properties).toMatchObject({
      cellId: 'N60.0_E027.0',
      severity: 'high',
      confirmedShips: 4,
      pairedShips: 9,
      sha256: 'b1e2d3c4f5a60718293a4b5c6d7e8f90',
    });
  });

  it('derives deterministic severity tiers from live verified cell counts and signals', () => {
    const moderate = makeCell({ cellId: 'N59.5_E024.5', anomalousShips: 3, signals: ['S1_IMPLIED_SOG_JUMP'] });
    const high = makeCell({ cellId: 'N60.0_E027.0', anomalousShips: 5, signals: ['S2B_CIRCULAR_RING'] });
    const severeByShips = makeCell({ cellId: 'N34.5_E033.5', anomalousShips: 6, signals: ['S2A_POINT_STACKING'] });
    const severeBySignals = makeCell({
      cellId: 'N43.0_E031.5',
      anomalousShips: 3,
      signals: ['S1_IMPLIED_SOG_JUMP', 'S3_SYNC_VECTOR_DRIFT'],
    });

    const zones = gnssSafetyCellsToJammingZones([moderate, high, severeByShips, severeBySignals]);
    expect(zones.map((z) => [z.cellId, z.severity, z.confirmedShips])).toEqual([
      ['N59.5_E024.5', 'moderate', 3],
      ['N60.0_E027.0', 'high', 5],
      ['N34.5_E033.5', 'severe', 6],
      ['N43.0_E031.5', 'severe', 3],
    ]);
  });

  it('skips malformed or inverted cell bounding boxes instead of emitting corrupt rings', () => {
    const badCells: GnssSafetyCell[] = [
      makeCell({ cellId: 'BAD_INV', bbox: [28.0, 60.0, 27.0, 60.5] }),
      makeCell({ cellId: 'BAD_NAN', bbox: [Number.NaN, 60.0, 27.5, 60.5] }),
    ];
    expect(buildLiveGnssSpoofingFeatureCollection(badCells).features).toHaveLength(0);
  });

  it('buildSpoofingAnomalyLayers with no zones passed produces 0 hardcoded jamming zone polygons', () => {
    const defaultLayers = buildSpoofingAnomalyLayers({});
    const zoneLayer = defaultLayers.find((l) => l.id === 'gnss-jamming-anomaly-zones');
    expect(zoneLayer).toBeDefined();
    expect(zoneLayer.props.data).toEqual([]);

    const liveZones = gnssSafetyCellsToJammingZones([makeCell()]);
    const liveLayers = buildSpoofingAnomalyLayers({ zones: liveZones });
    const liveZoneLayer = liveLayers.find((l) => l.id === 'gnss-jamming-anomaly-zones');
    expect(liveZoneLayer.props.data).toHaveLength(1);
    expect(liveZoneLayer.props.data[0].cellId).toBe('N60.0_E027.0');
  });

  it('degrades honestly to 0 features on HTTP 503 / network error endpoint replies', () => {
    const offlineReply = parseGnssSafetyEndpointReply({
      overall_status: 'unknown',
      reason: 'HTTP_503',
    });
    expect(offlineReply.verifiedCells).toEqual([]);
    expect(buildLiveGnssSpoofingFeatureCollection(offlineReply.verifiedCells).features).toHaveLength(0);

    const mixedReply = parseGnssSafetyEndpointReply({
      overall_status: 'verified_warning',
      stale: false,
      cells: [
        makeCell({ cellId: 'N60.0_E027.0', status: 'verified_warning' }),
        makeCell({ cellId: 'N41.0_E029.0', status: 'candidate' }),
        makeCell({ cellId: 'N51.5_E004.0', status: 'normal' }),
      ],
    });
    const fc = buildLiveGnssSpoofingFeatureCollection(mixedReply.verifiedCells);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].properties?.cellId).toBe('N60.0_E027.0');
  });
});
