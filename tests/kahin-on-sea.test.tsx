import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaelusSea } from '../src/components/caelus/CaelusSea';
import { RouteResultPanel } from '../src/components/route/RouteResultPanel';
import { addShipCertificate } from '../src/data/browserCertificateStore';
import { I18nProvider } from '../src/i18n';
import { askKahin, type KahinPlan } from '../src/rattle/kahin';
import type { ComputedSeaRoute } from '../src/routing/maritimeSeaRouter';
import { formatCompactDelay, formatCompactMetres } from '../src/sea/kahinSea';
import { spokenDuration, whatToSay } from '../src/views/PortEntry/kahin/words';
import type { AssistantScreenContext } from '../src/voice/dualBrainAssistant';

const programBytes = new Uint8Array(readFileSync(path.resolve('public/rattle/kahin.elf')));

const ROUTE: ComputedSeaRoute = {
  origin: {
    unlocode: 'TRIST',
    name: 'İstanbul',
    country: 'TR',
    continentLabel: 'Europe',
    regionLabel: 'Marmara',
    lat: 41.005,
    lon: 28.976,
    maxDepthMeters: 14.5,
    maxLoaMeters: 320,
    schengenGate: false,
    customs24h: true,
    ecaZone: false,
    breakwaterExit: [28.98, 40.99],
  },
  destination: {
    unlocode: 'NLRTM',
    name: 'Rotterdam',
    country: 'NL',
    continentLabel: 'Europe',
    regionLabel: 'North Sea',
    lat: 51.95,
    lon: 4.14,
    maxDepthMeters: 24,
    maxLoaMeters: 400,
    schengenGate: true,
    customs24h: true,
    ecaZone: true,
    breakwaterExit: [4.05, 51.99],
  },
  viaPoints: [],
  pathCoords: [
    [28.976, 41.005],
    [4.14, 51.95],
  ],
  timestamps: [0, 360000],
  totalDistanceNm: 1800,
  estimatedHours: 120,
  minChannelDepthMeters: 14.5,
  chokepointsTransited: ['Gibraltar'],
  bathymetryProfile: [],
  originTurningBasin: {
    portUnlocode: 'TRIST',
    centerCoord: [28.98, 40.99],
    diameterMeters: 500,
    radiusMeters: 250,
    polygonRing: [],
    windDriftVector: { fromCoord: [28.98, 40.99], toCoord: [28.98, 40.99], driftSpeedKnots: 0, driftHeadingDeg: 0 },
  },
  destinationTurningBasin: {
    portUnlocode: 'NLRTM',
    centerCoord: [4.05, 51.99],
    diameterMeters: 500,
    radiusMeters: 250,
    polygonRing: [],
    windDriftVector: { fromCoord: [4.05, 51.99], toCoord: [4.05, 51.99], driftSpeedKnots: 0, driftHeadingDeg: 0 },
  },
  routingEngine: 'eurostat-marnet',
  crossesLand: false,
  waypointsUsed: [],
  straitNotesTr: [],
  routeStatus: 'OPTIMAL',
  haversineDistanceNm: 1450,
  detourRatio: 1.24,
};

function buildContext(overrides: Partial<AssistantScreenContext> = {}): AssistantScreenContext {
  return {
    screen: 'home',
    homeTab: 'passage',
    activeDrawer: null,
    viewMode: 'globe3d',
    route: ROUTE,
    vessel: null,
    evalBundle: null,
    commercial: null,
    maintenance: null,
    selectedClassId: 'DNV',
    maintenanceScenario: 'baseline',
    checkedSources: [],
    speedOverrideKnots: 15,
    offlineMode: false,
    watchlistAlertCount: 0,
    ...overrides,
  };
}

const FIXED_ARRIVAL_MS = Date.parse('2027-01-10T08:00:00.000Z');
const ARRIVAL_WAVE_M = 0.6;

function stubFetchWithWave(waveM: number | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/rattle/kahin.elf')) {
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => Uint8Array.from(programBytes).buffer,
        } as Response;
      }
      if (url.includes('/api/v1/sea-layers/waves')) {
        if (waveM === null) {
          return new Response(JSON.stringify({ status: 'unknown' }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            status: 'ok',
            attribution: 'NOAA GFS-Wave',
            stale: false,
            data: {
              version: 1,
              generated_utc: '2027-01-10T06:00:00.000Z',
              model: 'GFS-Wave',
              step_deg: 2.5,
              lat_min: 50,
              lon_min: 2.5,
              nlat: 2,
              nlon: 2,
              steps: [{ valid_utc: '2027-01-10T08:00:00.000Z', wave_height_m: [waveM, waveM, waveM, waveM] }],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }),
  );
}

const submitAnswer = (value: string) => {
  fireEvent.change(screen.getByTestId('caelus-kahin-input'), { target: { value } });
  fireEvent.click(screen.getByTestId('caelus-kahin-tell'));
};

describe('Kâhin on the horizon sea (K3)', () => {
  const spoken: string[] = [];

  beforeEach(() => {
    localStorage.clear();
    spoken.length = 0;
    stubFetchWithWave(ARRIVAL_WAVE_M);
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      voice?: unknown;
      lang?: string;
      rate?: number;
      onstart?: () => void;
      onend?: () => void;
      onerror?: (e: unknown) => void;
      onboundary?: (e: unknown) => void;
      constructor(public text: string) {}
    });
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      getVoices: () => [{ name: 'Yelda', lang: 'tr-TR', localService: true }],
      cancel: () => {},
      speak: (u: { text: string }) => spoken.push(u.text),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('displays exact outputs from askKahin (including stay > 400 h), raises the sea to waveM + waveRiseCm / 100, and adds no sound under a device voice', async () => {
    const audioSpy = vi.fn();
    vi.stubGlobal('AudioContext', audioSpy);

    addShipCertificate('9074729', { kind: 'smc', expiresOn: '2027-02-15' });
    const ctx = buildContext({
      vessel: {
        imo: '9074729',
        mmsi: '244000000',
        name: 'NORTHERN STAR',
        operator: 'CAELUS',
        flag: 'NL',
        vesselClassLabel: 'Ro-Pax',
        hullType: 'monohull_ropax',
        yearBuilt: 2020,
        builder: 'Damen',
        loaMeters: 180,
        beamMeters: 26,
        draftMeters: 6.4,
        airDraftMeters: 38,
        grossTonnage: 24000,
        serviceSpeedKnots: 15,
        maxSpeedKnots: 20,
        paxCapacity: 600,
        carCapacity: 180,
        propulsionSummary: 'Diesel',
        mainEngineKw: 12000,
        fuelBurnKgPerHourAtService: 1600,
        classificationSociety: 'DNV',
        photoUrl: '',
        photoAttribution: '',
        hasVerifiedParticulars: true,
        shipTypeUnknown: false,
      },
    });

    render(
      <I18nProvider initialLocale="tr">
        <CaelusSea context={ctx} arrivalEtaMs={FIXED_ARRIVAL_MS} />
      </I18nProvider>,
    );

    // Open Kâhin via the ready chip on CAELUS sea.
    fireEvent.click(screen.getByRole('button', { name: 'Planımı ne bozar?' }));
    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Rıhtım size ne zaman açılıyor?'),
    );
    await waitFor(() => expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · açıkta dalga 0,6 m'));

    // Answer all 7 questions — including a 480-hour stay (> 400) to verify zero TypeScript cap.
    submitAnswer('2027-01-10T06:00');
    await waitFor(() => expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Peki ne zaman kapanıyor?'));

    submitAnswer('2027-01-10T20:00');
    await waitFor(() => expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Limanda kaç saat kalacaksınız?'));

    submitAnswer('480');
    await waitFor(() => expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Geminin su çekimi kaç metre?'));

    submitAnswer('10,5');
    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Omurganın altında kaç metre pay istiyorsunuz?'),
    );

    submitAnswer('1,0');
    await waitFor(() => expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Rıhtımda su kaç metre derin?'));

    submitAnswer('14');
    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('En çok kaç metre dalgada yanaşırsınız?'),
    );

    submitAnswer('2,5');

    // Compute the reference answer directly from Rattle (`askKahin`) for the exact same plan.
    const expectedPlan: KahinPlan = {
      etaMs: FIXED_ARRIVAL_MS,
      windowOpensMs: Date.parse('2027-01-10T06:00Z'),
      windowClosesMs: Date.parse('2027-01-10T20:00Z'),
      stayHours: 480,
      draftM: 10.5,
      marginM: 1.0,
      depthM: 14,
      waveM: ARRIVAL_WAVE_M,
      waveLimitM: 2.5,
      certificateEndsMs: [Date.parse('2027-02-15T23:59:00Z')],
    };
    const rattleAnswer = askKahin(programBytes, expectedPlan);
    const expectedSentence = whatToSay(
      {
        answer: rattleAnswer,
        arrival: '10 Ocak 08:00 UTC',
        waveKnown: true,
        certificateCount: 1,
        certificatesDated: true,
        certificate: 'Emniyet Yönetim Belgesi',
        last: { field: 'waveLimit', skipped: false },
        next: null,
      },
      'tr',
    );

    await waitFor(() => expect(screen.getByTestId('caelus-kahin-verdict')).toBeInTheDocument());
    expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent(expectedSentence);

    // Every figure on the water and in the 4 margin bars equals Rattle's exact output.
    expect(screen.getByTestId('caelus-kahin-margin-delay')).toHaveTextContent(
      formatCompactDelay(rattleAnswer.leastDelayMin, 'tr').text,
    );
    expect(screen.getByTestId('caelus-kahin-margin-water')).toHaveTextContent(
      formatCompactMetres(rattleAnswer.waterLossCm, 'tr').text,
    );
    expect(screen.getByTestId('caelus-kahin-margin-wave')).toHaveTextContent(
      formatCompactMetres(rattleAnswer.waveRiseCm, 'tr').text,
    );
    expect(screen.getByTestId('caelus-kahin-bar-window')).toHaveTextContent(
      spokenDuration(rattleAnswer.windowDelayMin!, 'tr'),
    );
    expect(screen.getByTestId('caelus-kahin-bar-certificate')).toHaveTextContent(
      formatCompactDelay(rattleAnswer.certificateDelayMin, 'tr').text,
    );

    // Ending state raises the sea to waveM + waveRiseCm / 100 (0.6 + 1.91 = 2.51 -> 2,5 m) and toggles back cleanly.
    const expectedRaised = (ARRIVAL_WAVE_M + rattleAnswer.waveRiseCm! / 100).toLocaleString('tr-TR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent(`Rotterdam · planı bozan dalga ${expectedRaised} m`);
    const waveToggle = screen.getByTestId('caelus-kahin-wave-toggle');
    expect(waveToggle).toHaveTextContent('Varıştaki 0,6 metrelik denize dön');

    fireEvent.click(waveToggle);
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · açıkta dalga 0,6 m');
    expect(waveToggle).toHaveTextContent(`Planı bozan ${expectedRaised} metrelik denizi göster`);

    expect(audioSpy).not.toHaveBeenCalled();
  });

  it('catches out-of-range values rejected by askKahin without showing a fake result and re-asks the same question', async () => {
    render(
      <I18nProvider initialLocale="tr">
        <CaelusSea context={buildContext()} arrivalEtaMs={FIXED_ARRIVAL_MS} openKahinNonce={1} />
      </I18nProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Rıhtım size ne zaman açılıyor?'),
    );
    fireEvent.click(screen.getByTestId('caelus-kahin-skip'));
    fireEvent.click(screen.getByTestId('caelus-kahin-skip'));
    fireEvent.click(screen.getByTestId('caelus-kahin-skip'));

    // Now on `draft` ("Geminin su çekimi kaç metre?"). Pass -5 straight to askKahin -> RangeError.
    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent('Geminin su çekimi kaç metre?'),
    );
    submitAnswer('-5');

    const alert = await screen.findByTestId('caelus-kahin-problem');
    expect(alert).toHaveTextContent('Girilen sayılardan biri geçerli aralığın dışında.');
    expect(alert).toHaveTextContent('Geminin su çekimi kaç metre?');
    // No fake verdict is rendered, and the input is STILL asking for `draft`!
    expect(screen.queryByTestId('caelus-kahin-verdict')).toBeNull();
    expect(screen.getByTestId('caelus-kahin-input')).toHaveAttribute('aria-label', 'Geminin su çekimi (m)');

    // Entering a valid draft clears the alert and advances to `margin`.
    submitAnswer('9,4');
    await waitFor(() => expect(screen.queryByTestId('caelus-kahin-problem')).toBeNull());
    expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent(
      'Omurganın altında kaç metre pay istiyorsunuz?',
    );
  });

  it('does not raise the sea or render the wave toggle when arrival wave is unknown, and marks arrival unknown when speed is missing', async () => {
    stubFetchWithWave(null);
    render(
      <I18nProvider initialLocale="tr">
        <CaelusSea
          context={buildContext({ speedOverrideKnots: null, vessel: null })}
          openKahinNonce={1}
        />
      </I18nProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent(
        'Geminin ne zaman varacağını henüz bilmiyorum.',
      ),
    );
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · dalga bilinmiyor');

    // Skip first 6 fields and enter a wave limit; because waveM is null, waveRiseCm stays null and toggle is hidden.
    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(screen.getByTestId('caelus-kahin-skip'));
    }
    submitAnswer('2,5');

    await waitFor(() => expect(screen.getByTestId('caelus-kahin-verdict')).toBeInTheDocument());
    expect(screen.getByTestId('caelus-kahin-margin-delay')).toHaveTextContent('bilinmiyor');
    expect(screen.getByTestId('caelus-kahin-margin-wave')).toHaveTextContent('bilinmiyor');
    expect(screen.queryByTestId('caelus-kahin-wave-toggle')).toBeNull();
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · dalga bilinmiyor');
  });

  it('opens Kâhin from the route screen summary panel action button', () => {
    const onOpenKahin = vi.fn();
    render(
      <I18nProvider initialLocale="tr">
        <RouteResultPanel
          route={ROUTE}
          vesselSelected={false}
          onJumpToProgress={() => {}}
          onOpenKahin={onOpenKahin}
        />
      </I18nProvider>,
    );
    const btn = screen.getByTestId('route-open-kahin-btn');
    expect(btn).toHaveTextContent('Planımı ne bozar?');
    fireEvent.click(btn);
    expect(onOpenKahin).toHaveBeenCalledTimes(1);
  });

  it('keeps arrival wave unknown (null) when live wave grid is known (0.6 m) and map waveM is passed but ship speed / ETA is unknown', async () => {
    // `beforeEach` already stubs the live wave grid with ARRIVAL_WAVE_M = 0.6 m right now.
    // Even with a live 0.6 m grid AND a tapped map point waveM = 1.4 m, missing ship speed leaves ETA null,
    // so Kâhin must receive waveM = null ("bilinmiyor") instead of using now's 0.6 m wave ("1,91 m").
    render(
      <I18nProvider initialLocale="tr">
        <CaelusSea
          context={buildContext({ speedOverrideKnots: null, vessel: null })}
          waveM={1.4}
          openKahinNonce={1}
        />
      </I18nProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('caelus-kahin-speech')).toHaveTextContent(
        'Geminin ne zaman varacağını henüz bilmiyorum.',
      ),
    );
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · dalga bilinmiyor');

    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(screen.getByTestId('caelus-kahin-skip'));
    }
    submitAnswer('2,5');

    const expectedRattle = askKahin(programBytes, {
      etaMs: null,
      windowOpensMs: null,
      windowClosesMs: null,
      stayHours: null,
      draftM: null,
      marginM: null,
      depthM: null,
      waveM: null,
      waveLimitM: 2.5,
      certificateEndsMs: [],
    });
    expect(expectedRattle.waveRiseCm).toBeNull();

    await waitFor(() => expect(screen.getByTestId('caelus-kahin-verdict')).toBeInTheDocument());
    expect(screen.getByTestId('caelus-kahin-margin-wave')).toHaveTextContent('bilinmiyor');
    expect(screen.getByTestId('caelus-kahin-margin-wave')).not.toHaveTextContent('1,91');
    expect(screen.getByTestId('caelus-kahin-speech')).not.toHaveTextContent('1,91');
    expect(screen.queryByTestId('caelus-kahin-wave-toggle')).toBeNull();
    expect(screen.getByTestId('caelus-sea-wave')).toHaveTextContent('Rotterdam · dalga bilinmiyor');
  });
});
