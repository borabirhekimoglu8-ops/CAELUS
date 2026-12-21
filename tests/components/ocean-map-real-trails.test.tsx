import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { OceanMapLifeLayer } from '../../src/map/OceanMapLifeLayer';
import type { LiveAisVesselTarget } from '../../src/services/liveMaritimeFeeds';
import type { AisVesselTrackReply } from '../../src/contracts/aisHistory';

const VESSEL: LiveAisVesselTarget = {
  id: '271000777',
  imo: '9074729',
  mmsi: '271000777',
  name: 'MARMARA EXPRESS',
  vessel_type: 'Ro-Ro',
  lat: 41.05,
  lon: 29.02,
  sog_knots: 15.2,
  cog_deg: 35,
  heading_deg: 35,
  destination: 'TRIST',
  colreg_status: 'underway',
  source_mode: 'LIVE AIS',
  source_name: 'openwaters',
  source_url: 'https://example.invalid',
  fetched_at: '2026-12-21T12:00:00Z',
  reported_at_utc: '2026-12-21T12:00:00Z',
  age_seconds: 10,
  nav_status: 0,
  sha256: '0'.repeat(64),
};

function makeMockMap() {
  const sources = new Map<string, { data: GeoJSON.FeatureCollection; setData: (d: GeoJSON.FeatureCollection) => void }>();
  const layers = new Set<string>();
  const map = {
    isStyleLoaded: () => true,
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, spec: { data: GeoJSON.FeatureCollection }) => {
      const src = {
        data: spec.data,
        setData(next: GeoJSON.FeatureCollection) {
          this.data = next;
        },
      };
      sources.set(id, src);
    },
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (spec: { id: string }) => {
      layers.add(spec.id);
    },
    setPaintProperty: () => {},
    setLayoutProperty: () => {},
  };
  return { map: map as never, sources };
}

describe('OceanMapLifeLayer real 24h trails (prompt 26.2 / 21.6)', () => {
  it('draws nothing and says "İz: kayıt yok" when the AIS history store has no points', async () => {
    const { map, sources } = makeMockMap();
    const emptyReply: AisVesselTrackReply = {
      ok: true,
      mmsi: VESSEL.mmsi,
      requestedHours: 24,
      firstObservedUtc: null,
      coverageHours: 0,
      points: [],
    };

    render(
      <OceanMapLifeLayer
        map={map}
        styleVersion={1}
        locale="tr"
        routeCoords={[
          [28.9, 40.9],
          [29.1, 41.2],
        ]}
        shipLon={29.02}
        liveAisVessels={[VESSEL]}
        windSpeedKnots={10}
        windDirectionDeg={40}
        seaSample={null}
        loaMeters={120}
        beamMeters={20}
        loadVesselTrack={async () => emptyReply}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('map-ocean-trail-coverage').textContent).toBe('İz: kayıt yok');
    });
    expect(sources.get('caelus-ocean-trails-24h')?.data.features).toHaveLength(0);
    // Planned route projection remains rendered intact.
    expect(sources.get('caelus-route-flow-pulse')?.data.features).toHaveLength(1);
  });

  it('draws stored fixes only and shows real hour count ("İz: son 6 saatlik kayıt") when < 24h recorded', async () => {
    const { map, sources } = makeMockMap();
    const sixHourReply: AisVesselTrackReply = {
      ok: true,
      mmsi: VESSEL.mmsi,
      requestedHours: 24,
      firstObservedUtc: '2026-12-21T06:00:00Z',
      coverageHours: 6,
      points: [
        {
          bucketUtc: '2026-12-21T06:00:00Z',
          observedUtc: '2026-12-21T06:02:00Z',
          lat: 40.95,
          lon: 28.9,
          sogKn: 14,
          cogDeg: 35,
          navStatus: 0,
          source: 'openwaters',
        },
        {
          bucketUtc: '2026-12-21T08:00:00Z',
          observedUtc: '2026-12-21T08:01:00Z',
          lat: 40.98,
          lon: 28.94,
          sogKn: 14.5,
          cogDeg: 35,
          navStatus: 0,
          source: 'openwaters',
        },
        {
          bucketUtc: '2026-12-21T10:00:00Z',
          observedUtc: '2026-12-21T10:04:00Z',
          lat: 41.02,
          lon: 28.98,
          sogKn: 15,
          cogDeg: 35,
          navStatus: 0,
          source: 'openwaters',
        },
        {
          bucketUtc: '2026-12-21T12:00:00Z',
          observedUtc: '2026-12-21T12:00:00Z',
          lat: 41.05,
          lon: 29.02,
          sogKn: 15.2,
          cogDeg: 35,
          navStatus: 0,
          source: 'openwaters',
        },
      ],
    };

    render(
      <OceanMapLifeLayer
        map={map}
        styleVersion={1}
        locale="tr"
        routeCoords={[]}
        shipLon={29.02}
        liveAisVessels={[VESSEL]}
        windSpeedKnots={10}
        windDirectionDeg={40}
        seaSample={null}
        loaMeters={120}
        beamMeters={20}
        loadVesselTrack={async () => sixHourReply}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('map-ocean-trail-coverage').textContent).toBe(
        'İz: son 6 saatlik kayıt'
      );
    });
    // The map source is written in a separate effect after the coverage state
    // commits; wait for it instead of reading it in the same tick.
    await waitFor(() => {
      expect(sources.get('caelus-ocean-trails-24h')?.data.features.length).toBeGreaterThanOrEqual(3);
    });
  });
});
