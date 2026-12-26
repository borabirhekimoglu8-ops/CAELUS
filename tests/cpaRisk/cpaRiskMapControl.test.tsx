import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CpaRiskMapControl, toOwnShip } from '../../src/map/CpaRiskMapControl';
import type { ComputedSeaRoute } from '../../src/routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../../src/data/imoVesselsRegistry';
import type { LiveAisVesselTarget } from '../../src/services/liveMaritimeFeeds';

const SAMPLE_ROUTE = {
  pathCoords: [
    [-5.75, 35.95],
    [-5.55, 36.02],
  ],
} as unknown as ComputedSeaRoute;

function makeVessel(overrides: Partial<VerifiedImoVessel> = {}): VerifiedImoVessel {
  return {
    imo: '9357597',
    mmsi: '255814000',
    name: 'CORONA SEA',
    operator: '—',
    flag: 'PT',
    vesselClassLabel: 'IMO-Registered Vessel',
    hullType: 'container_ulcv',
    yearBuilt: 2007,
    builder: '—',
    loaMeters: 187,
    beamMeters: 26,
    draftMeters: 6.8,
    airDraftMeters: 0,
    grossTonnage: 17500,
    serviceSpeedKnots: 15.5,
    maxSpeedKnots: 0,
    paxCapacity: 0,
    carCapacity: 0,
    propulsionSummary: '—',
    mainEngineKw: 0,
    fuelBurnKgPerHourAtService: 0,
    classificationSociety: null,
    hasVerifiedParticulars: true,
    photoUrl: '',
    photoAttribution: 'IMO 9357597',
    ...overrides,
  };
}

const LIVE_VESSELS: LiveAisVesselTarget[] = [
  {
    id: '224000002',
    imo: '9000002',
    mmsi: '224000002',
    name: 'TARGET HEAD-ON',
    vessel_type: 'cargo',
    lat: 36.02,
    lon: -5.65,
    sog_knots: 14,
    cog_deg: 260,
    heading_deg: 260,
    destination: '',
    colreg_status: 'underway',
    nav_status: 0,
    source_mode: 'LIVE AIS',
    source_name: 'test',
    source_url: 'https://example.invalid/',
    fetched_at: new Date().toISOString(),
    reported_at_utc: new Date().toISOString(),
    age_seconds: 0,
    freshness: 'live',
    stale: false,
    estimated: false,
    sha256: 'test',
  },
];

const ACCURACY_RESPONSE = {
  ok: true,
  source_url: 'https://example.invalid/sea_twin_accuracy.json',
  generatedAtUtc: new Date().toISOString(),
  firstRunAtUtc: new Date().toISOString(),
  runs: 10,
  minSamplesToShow: 50,
  sampleRetentionDays: 8,
  buckets: [
    {
      area: 'gibraltar',
      horizonH: 1,
      method: 'all',
      n: 211,
      p50Nm: 0.09,
      p90Nm: 5.56,
      baselineP50Nm: 0.08,
      baselineP90Nm: 7.77,
      firstScoredAtUtc: new Date().toISOString(),
      lastScoredAtUtc: new Date().toISOString(),
    },
  ],
  measuredHorizons: { gibraltar: [1] },
};

describe('toOwnShip — zero fabricated default own-ship parameters', () => {
  it('returns null when vessel is null (never fabricates 14 kn / 100 m / 18 m / 5.4 m)', () => {
    expect(toOwnShip(SAMPLE_ROUTE, null, 0)).toBeNull();
  });

  it('returns null when vessel.serviceSpeedKnots is missing, zero, negative, or non-finite', () => {
    expect(toOwnShip(SAMPLE_ROUTE, makeVessel({ serviceSpeedKnots: 0 }), 0)).toBeNull();
    expect(toOwnShip(SAMPLE_ROUTE, makeVessel({ serviceSpeedKnots: -12 }), 0)).toBeNull();
    expect(toOwnShip(SAMPLE_ROUTE, makeVessel({ serviceSpeedKnots: Number.NaN }), 0)).toBeNull();
    expect(toOwnShip(SAMPLE_ROUTE, makeVessel({ serviceSpeedKnots: Number.POSITIVE_INFINITY }), 0)).toBeNull();
    expect(
      toOwnShip(SAMPLE_ROUTE, makeVessel({ serviceSpeedKnots: undefined as unknown as number }), 0)
    ).toBeNull();
  });

  it('returns null when route has fewer than 2 path coordinates', () => {
    const shortRoute = { pathCoords: [[-5.75, 35.95]] } as unknown as ComputedSeaRoute;
    expect(toOwnShip(shortRoute, makeVessel(), 0)).toBeNull();
  });

  it('uses real recorded speed and dimensions when a vessel with positive service speed is selected', () => {
    const own = toOwnShip(SAMPLE_ROUTE, makeVessel(), 0);
    expect(own).not.toBeNull();
    expect(own!.sogKnots).toBe(15.5);
    expect(own!.loaMeters).toBe(187);
    expect(own!.beamMeters).toBe(26);
    expect(own!.draftMeters).toBe(6.8);
    expect(own!.position).toEqual([-5.75, 35.95]);
    expect(Number.isFinite(own!.cogDeg)).toBe(true);
  });

  it('never fabricates 100 m LOA, 18 m beam, or 5.4 m draft when dimensions are unrecorded', () => {
    const own = toOwnShip(
      SAMPLE_ROUTE,
      makeVessel({
        serviceSpeedKnots: 12.5,
        loaMeters: 0,
        beamMeters: Number.NaN,
        draftMeters: -2,
      }),
      0
    );
    expect(own).not.toBeNull();
    expect(own!.sogKnots).toBe(12.5);
    expect(own!.loaMeters).toBe(0);
    expect(own!.beamMeters).toBe(0);
    expect(own!.draftMeters).toBe(0);
  });
});

describe('CpaRiskMapControl — honest empty state without selected vessel or recorded speed', () => {
  beforeEach(() => {
    window.localStorage.setItem('caelus:flags', JSON.stringify({ sea_twin_beta: true }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/sea-twin/accuracy')) {
          return new Response(JSON.stringify(ACCURACY_RESPONSE), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it.each([
    ['tr', /kayıtlı hızı olan bir gemi seçin/i],
    ['en', /recorded service speed/i],
    ['el', /καταγεγραμμένη υπηρεσιακή ταχύτητα/i],
    ['fr', /vitesse de service enregistrée/i],
  ])('renders localized cpa-risk-no-data in %s and zero CPA cards when vessel is null', async (locale, pattern) => {
    render(
      <CpaRiskMapControl
        map={null}
        styleVersion={0}
        locale={locale}
        liveVessels={LIVE_VESSELS}
        route={SAMPLE_ROUTE}
        vessel={null}
        voyageProgress={0}
        onClose={() => {}}
        enabled={true}
      />
    );

    fireEvent.click(screen.getByTestId('cpa-risk-toggle'));
    expect(screen.getByTestId('cpa-risk-drawer')).toBeInTheDocument();

    const noData = screen.getByTestId('cpa-risk-no-data');
    expect(noData).toHaveTextContent(pattern);

    await waitFor(() => {
      expect(screen.getByTestId('cpa-risk-horizon-1')).toBeEnabled();
    });
    fireEvent.click(screen.getByTestId('cpa-risk-horizon-1'));

    expect(screen.getByTestId('cpa-risk-no-data')).toHaveTextContent(pattern);
    expect(document.querySelectorAll('[data-testid^="cpa-risk-card-"]')).toHaveLength(0);
  });

  it('renders cpa-risk-no-data and zero CPA cards when selected vessel has no recorded service speed', async () => {
    render(
      <CpaRiskMapControl
        map={null}
        styleVersion={0}
        locale="en"
        liveVessels={LIVE_VESSELS}
        route={SAMPLE_ROUTE}
        vessel={makeVessel({ serviceSpeedKnots: 0 })}
        voyageProgress={0}
        onClose={() => {}}
        enabled={true}
      />
    );

    fireEvent.click(screen.getByTestId('cpa-risk-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('cpa-risk-horizon-1')).toBeEnabled();
    });
    fireEvent.click(screen.getByTestId('cpa-risk-horizon-1'));

    expect(screen.getByTestId('cpa-risk-no-data')).toHaveTextContent(/recorded service speed/i);
    expect(document.querySelectorAll('[data-testid^="cpa-risk-card-"]')).toHaveLength(0);
  });

  it('computes real CPA risk cards when a vessel with recorded service speed is selected', async () => {
    render(
      <CpaRiskMapControl
        map={null}
        styleVersion={0}
        locale="tr"
        liveVessels={LIVE_VESSELS}
        route={SAMPLE_ROUTE}
        vessel={makeVessel({ serviceSpeedKnots: 15.5 })}
        voyageProgress={0}
        onClose={() => {}}
        enabled={true}
      />
    );

    fireEvent.click(screen.getByTestId('cpa-risk-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('cpa-risk-horizon-1')).toBeEnabled();
    });
    fireEvent.click(screen.getByTestId('cpa-risk-horizon-1'));

    await waitFor(() => {
      expect(screen.getByTestId('cpa-risk-card-224000002')).toBeInTheDocument();
    });
  });
});
