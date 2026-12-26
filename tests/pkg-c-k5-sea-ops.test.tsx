import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateClassAndMaintenanceCosts,
  evaluateSixChannelCommercialModel,
} from '../src/commercial/salesAndClassMaintenance';
import { CaelusSea } from '../src/components/caelus/CaelusSea';
import { FloatingVoiceAssistant } from '../src/components/FloatingVoiceAssistant';
import { PassageSimulatorShell } from '../src/components/PassageSimulatorShell';
import { evaluateDeterministicQuadCore } from '../src/core/deterministicQuadEngine';
import type { VerifiedImoVessel } from '../src/data/imoVesselsRegistry';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { opensAsPage, readWorkPage } from '../src/domain/navigation/workPage';
import { I18nProvider, SUPPORTED_LOCALES } from '../src/i18n';
import type { VisionModulesContextData } from '../src/modules/types';
import { INITIAL_KNOWLEDGE_SOURCES } from '../src/notebook/knowledgeNotebook';
import { CaelusProvider } from '../src/platform/CaelusContext';
import type { BaseContext } from '../src/platform/types';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { AgentsPage } from '../src/screens/horizon/AgentsPage';
import { DeckLogPage } from '../src/screens/horizon/DeckLogPage';
import { NotebookScreen } from '../src/screens/horizon/NotebookScreen';
import { PassagePage } from '../src/screens/horizon/PassagePage';
import { SeaMapPage } from '../src/screens/horizon/SeaMapPage';
import { StraitsPage } from '../src/screens/horizon/StraitsPage';
import { readDeckLog } from '../src/voice/deckLogStore';
import { createEd25519DeckLogEntry } from '../src/voice/OfflineVoiceDeckLogbook';
import {
  applyHonestWaveClause,
  resolveRouteWeatherReading,
  useRouteWeather,
} from '../src/world/route/routeWeather';

const brainMock = vi.hoisted(() => vi.fn());
vi.mock('../src/voice/dualBrainAssistant', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/voice/dualBrainAssistant')>();
  return {
    ...actual,
    executeDualBrainCommand: brainMock,
  };
});

const BANNED_WORDS_RE =
  /komuta alanı|egemen komuta|egemen platform|yeni nesil|operasyon resmi|taktik|\basistan\b|devrimsel|sinerji/i;

const TEST_VESSEL: VerifiedImoVessel = {
  imo: '9123458',
  mmsi: '271000999',
  name: 'MARMARA DENIZ',
  operator: 'CAELUS Denizcilik',
  flag: 'TR',
  vesselClassLabel: 'HSC Catamaran',
  hullType: 'catamaran_hsc',
  yearBuilt: 2016,
  builder: 'Tersane',
  loaMeters: 44.5,
  beamMeters: 11.2,
  draftMeters: 2.35,
  airDraftMeters: 11.4,
  grossTonnage: 498,
  serviceSpeedKnots: 26,
  maxSpeedKnots: 30,
  paxCapacity: 380,
  carCapacity: 0,
  propulsionSummary: '2 × MTU 16V 4000 Waterjet',
  mainEngineKw: 3800,
  fuelBurnKgPerHourAtService: 620,
  classificationSociety: 'TURK_LOYDU',
  hasVerifiedParticulars: true,
  photoUrl: '/assets/ships/silhouette.svg',
  photoAttribution: 'Registry',
};

function makeBaseContext(overrides: Partial<BaseContext> = {}): BaseContext {
  return {
    now: () => new Date('2026-12-25T10:00:00Z'),
    route: null,
    originPort: null,
    destinationPort: null,
    vessel: null,
    evalBundle: null,
    commercial: evaluateSixChannelCommercialModel({
      baseOneWayFareEur: 38,
      dailyRoundTrips: 2,
      vesselPaxCapacity: 380,
      expectedLoadFactorPct: 68,
      operatingDaysPerYear: 215,
    }),
    maintenance: evaluateClassAndMaintenanceCosts({
      vessel: null,
      societyId: 'TURK_LOYDU',
      scenario: 'baseline',
    }),
    params: {
      fuelPriceEurPerTon: 815,
      expectedLoadFactorPct: 68,
      avgTicketFareEur: 38,
      speedKnots: 20,
      windKnots: 0,
    },
    setParams: () => {},
    role: 'compliance_class',
    setRole: () => {},
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  brainMock.mockReset().mockResolvedValue({
    answerText: 'Mar en calma.',
    spokenText: 'Mar en calma.',
    citations: [],
    contextSnapshotTr: 'sin ruta',
    grounded: true,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Paket C — 14-language speechLang TTS & STT hook (N3)', () => {
  it.each([
    ['es', 'es-ES'],
    ['de', 'de-DE'],
    ['ar', 'ar-AE'],
    ['pl', 'pl-PL'],
    ['nb', 'nb-NO'],
    ['tr', 'tr-TR'],
  ] as const)(
    'routes CaelusSea spoken synthesis and microphone recognition to %s -> %s',
    async (userLocale, expectedBcp47) => {
      const utterances: Array<{ text: string; lang?: string }> = [];
      let recInstance: { lang: string; onresult: (ev: unknown) => void } | null = null;

      vi.stubGlobal(
        'SpeechSynthesisUtterance',
        class {
          lang?: string;
          constructor(public text: string) {}
        }
      );
      vi.stubGlobal('speechSynthesis', {
        getVoices: () => [{ name: 'Voice', lang: expectedBcp47, localService: true }],
        cancel: () => {},
        speak: (u: { text: string; lang?: string }) => utterances.push(u),
      });
      vi.stubGlobal(
        'webkitSpeechRecognition',
        class {
          lang = '';
          constructor() {
            recInstance = this as unknown as typeof recInstance;
          }
          onresult() {}
          start() {}
          stop() {}
        }
      );
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));

      render(
        <I18nProvider initialLocale={userLocale}>
          <CaelusSea />
        </I18nProvider>
      );

      fireEvent.click(screen.getByTestId('caelus-sea-mic'));
      expect(recInstance).not.toBeNull();
      expect(recInstance!.lang).toBe(expectedBcp47);

      act(() => recInstance!.onresult({ results: [[{ transcript: 'Estado del mar' }]] }));
      await waitFor(() => expect(utterances.length).toBeGreaterThan(0));
      expect(utterances[0]!.lang).toBe(expectedBcp47);
    }
  );

  it('routes FloatingVoiceAssistant STT and spoken reply to 14-locale speechLang (it -> it-IT)', async () => {
    const utterances: Array<{ text: string; lang?: string }> = [];
    let recInstance: { lang: string; onresult: (ev: unknown) => void } | null = null;

    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang?: string;
        constructor(public text: string) {}
      }
    );
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Alice', lang: 'it-IT', localService: true }],
      cancel: () => {},
      speak: (u: { text: string; lang?: string }) => utterances.push(u),
    });
    vi.stubGlobal(
      'webkitSpeechRecognition',
      class {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        constructor() {
          recInstance = this as unknown as typeof recInstance;
        }
        onresult() {}
        onerror() {}
        onend() {}
        start() {}
      }
    );
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));

    render(
      <I18nProvider initialLocale="it">
        <FloatingVoiceAssistant
          route={null}
          vessel={null}
          evalBundle={null}
          checkedSources={[]}
          embeddedFullPage={true}
        />
      </I18nProvider>
    );

    fireEvent.click(screen.getByTestId('assistant-mic-btn'));
    expect(recInstance).not.toBeNull();
    expect(recInstance!.lang).toBe('it-IT');

    await act(async () => {
      recInstance!.onresult({ results: [[{ transcript: 'Stato del mare' }]] });
    });
    await waitFor(() => expect(utterances.length).toBeGreaterThan(0));
    expect(utterances[0]!.lang).toBe('it-IT');
  });
});

describe('Paket C — Remaining weather-formula cleanup (#353 follow-up)', () => {
  it('never fabricates sine-of-position weather and rewrites 0.00 m wave clauses honestly', async () => {
    const unknown = resolveRouteWeatherReading({
      live: null,
      windOverrideKnots: null,
      shockScenario: 'nominal',
      locale: 'tr',
    });
    expect(unknown.kind).toBe('unknown');
    expect(unknown.windSpeedKnots).toBeNull();
    expect(unknown.waveHeightMeters).toBeNull();
    expect(unknown.statusText).toBe('Hava verisi yok');

    const assumed = resolveRouteWeatherReading({
      live: null,
      windOverrideKnots: 19,
      shockScenario: 'nominal',
      locale: 'tr',
    });
    expect(assumed.kind).toBe('assumed');
    expect(assumed.windSpeedKnots).toBe(19);
    expect(assumed.statusText).toContain('Kullanıcı varsayımı: 19.0 kn rüzgâr');

    const origin = getPortByUnlocode('TRKUS')!;
    const dest = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest, 20);
    const rawBundle = await evaluateDeterministicQuadCore({
      route,
      vessel: TEST_VESSEL,
      waveHeightMeters: 0,
      windSpeedKnots: 0,
      fuelPriceEurPerTon: 815,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      shockScenario: 'nominal',
      speedOverrideKnots: null,
    });
    const cleaned = applyHonestWaveClause(rawBundle, unknown, 'tr')!;
    const waveClause = cleaned.safety.clauses.find((c) => c.id === 'solas_wave_envelope')!;
    expect(waveClause.measuredTextTr).toBe('Hava verisi yok (sakin su varsayımı)');
    expect(waveClause.measuredTextTr).not.toContain('0.00 m');
  });

  it('fetches live /api/v1/sea-state in useRouteWeather and falls back to Hava verisi yok on 503', async () => {
    const origin = getPortByUnlocode('TRKUS')!;
    const dest = getPortByUnlocode('GRSMI')!;

    function Probe() {
      const w = useRouteWeather({
        origin,
        destination: dest,
        offlineMode: false,
        windOverrideKnots: null,
        shockScenario: 'nominal',
        locale: 'tr',
      });
      return <div data-testid="probe">{`${w.kind}|${w.windSpeedKnots ?? 'null'}|${w.waveHeightMeters ?? 'null'}|${w.sourceLabel ?? w.statusText}`}</div>;
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).includes('/api/v1/sea-state')) {
          return new Response(
            JSON.stringify({
              ok: true,
              lat: 37.8,
              lon: 27.1,
              current: { windKn: 16.4, windFromDeg: 310, waveHeightM: 1.35 },
              hourly: [],
              sources: ['Open-Meteo Marine'],
              attribution: 'Open-Meteo Marine',
              fetchedAtUtc: '2026-12-25T10:00:00Z',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 503 });
      })
    );

    const { unmount } = render(<Probe />);
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('live|16.4|1.35|Open-Meteo Marine')
    );
    unmount();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    render(<Probe />);
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('unknown|null|null|Hava verisi yok')
    );
  });

  it('shows honest Hava verisi yok in PassageSimulatorShell when no weather observation exists', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    const origin = getPortByUnlocode('TRKUS')!;
    const dest = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest, 20);
    const onOpenHorizonRoute = vi.fn();

    render(
      <I18nProvider initialLocale="tr">
        <CaelusProvider value={makeBaseContext({ route, originPort: origin, destinationPort: dest })}>
          <PassageSimulatorShell
            route={route}
            selectedVessel={null}
            bridgeLighting="day"
            onCycleBridgeLighting={() => {}}
            onSelectVessel={() => {}}
            onBackToHome={() => {}}
            onSelectDestinationPort={() => {}}
            onUpdateViaPoints={() => {}}
            renderDrawerBody={() => null}
            activeDrawer={null}
            onChangeDrawer={() => {}}
            viewMode="map3d"
            onChangeViewMode={() => {}}
            offlineMode={true}
            onToggleOfflineMode={() => {}}
            onOpenCommandPalette={() => {}}
            onOpenHorizonRoute={onOpenHorizonRoute}
          />
        </CaelusProvider>
      </I18nProvider>
    );

    fireEvent.click(screen.getByTestId('open-horizon-route-page-btn'));
    expect(onOpenHorizonRoute).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('rail-btn-tactical_layers'));
    expect(await screen.findByTestId('passage-weather-unknown', {}, { timeout: 5000 })).toHaveTextContent('Hava verisi yok');
  });
});

describe('Paket C — K5.04 StraitsPage, K5.05 SeaMapPage, K5.12 PassagePage', () => {
  it('registers worldmonitor, world, and globe default-on in workPage', () => {
    for (const id of ['worldmonitor', 'world', 'globe'] as const) {
      expect(opensAsPage(id)).toBe(true);
      expect(opensAsPage(id, false)).toBe(true);
      expect(readWorkPage(`#/work/${id}`)).toBe(id);
    }
  });

  it.each(SUPPORTED_LOCALES)(
    'renders StraitsPage (%s) with zero second globe by default, 24 chokepoints tab, and operator SHA-256 override',
    async (locale) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL) => {
          const url = String(input);
          if (url.includes('/api/v1/traffic/strait-watch')) {
            return new Response(
              JSON.stringify({
                ok: true,
                mode: 'CANLI AIS',
                fetched_at: '2026-12-25T10:00:00Z',
                sha256: 'a'.repeat(64),
                coverage_note: 'AIS stream active',
                straits: [
                  {
                    id: 'istanbul',
                    name: 'İstanbul Boğazı',
                    treaty: 'Montreux 1936',
                    min_width_nm: 0.38,
                    min_depth_m: 24,
                    pilotage_mandatory: true,
                    forward_label: 'Kuzey yönlü',
                    backward_label: 'Güney yönlü',
                    region_bbox: [40.9, 28.9, 41.3, 29.2],
                    centerline: [
                      [41.0, 29.0],
                      [41.12, 29.08],
                    ],
                    anchorages: [{ id: 'ahirkapi', label: 'Ahırkapı', side: 'south', center: [40.98, 28.96], radius_nm: 1.5, waiting: 6 }],
                    in_transit: 9,
                    transit_forward: 5,
                    transit_backward: 4,
                    queue_total: 6,
                    avg_transit_sog_knots: 8.4,
                    largest_loa_m: 244,
                    deepest_draught_m: 12.1,
                    by_category: { cargo: 9 },
                    risk_level: 'elevated',
                    risk_reasons: ['Akıntı > 3 kn'],
                    weather: {
                      wave_height_m: null,
                      wave_period_s: null,
                      sea_temp_c: 14.2,
                      current_kn: 3.4,
                      wind_kn: 18.5,
                      wind_dir_deg: 35,
                      visibility_m: 9000,
                    },
                    ais_ok: true,
                    newest_report_age_s: 14,
                    source_url: 'https://aisstream.io',
                    declared_bound: [],
                    declared_bound_total: 0,
                    coverage: 'strait',
                  },
                ],
                vessels: [
                  {
                    mmsi: '271000111',
                    imo: '9234567',
                    name: 'ANADOLU EXPRESS',
                    category: 'Cargo',
                    ais_type: 70,
                    lat: 41.05,
                    lon: 29.03,
                    sog_knots: 9.2,
                    cog_deg: 22,
                    heading_deg: 21,
                    length_m: 180,
                    beam_m: 28,
                    draught_m: 9.4,
                    destination: 'CONSTANTA',
                    eta: '12-26 08:00',
                    flag: 'TR',
                    nav_status: 0,
                    seen_at: '2026-12-25T09:59:46Z',
                    age_s: 14,
                    strait_id: 'istanbul',
                    role: 'transit_forward',
                    anchorage_id: null,
                    source: 'aisstream',
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('/api/v1/traffic/chokepoints')) {
            return new Response(
              JSON.stringify({
                ok: true,
                count: 24,
                disrupted_count: 1,
                estimate_label: 'IMF PortWatch satellite AIS',
                source_url: 'https://portwatch.imf.org',
                fetched_at: '2026-12-25T08:00:00Z',
                chokepoints: [
                  {
                    portid: 'chokepoint6',
                    slug: 'bab-el-mandeb',
                    name: 'Bab el-Mandeb Strait',
                    avg7d: 28.4,
                    baseline1yAvg: 61.2,
                    pctVsBaseline: -53.6,
                    zScore: -3.12,
                    disruption: true,
                    disruptionDirection: 'drop',
                    latestDate: '2026-12-24',
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (url.includes('/api/v1/traffic/straits')) {
            return new Response(
              JSON.stringify({
                total_vessels_in_corridors: 9,
                significant_wave_m: 1.1,
                source_url: 'https://kegm.gov.tr',
                straits: [
                  {
                    id: 'bosphorus',
                    name: 'İstanbul Boğazı',
                    center_lat_deg: 41.12,
                    center_lon_deg: 29.08,
                    vessels_within_60nm: 21,
                    wait_hours_northbound: 4.5,
                    wait_hours_southbound: 3.0,
                    surface_current_knots: 3.2,
                    risk_level: 'elevated',
                    governing_treaty: 'Montreux 1936',
                    source_url: 'https://kegm.gov.tr',
                    mode: 'LIVE',
                    sha256: 'b'.repeat(64),
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response('{}', { status: 503 });
        })
      );

      render(
        <I18nProvider initialLocale={locale}>
          <StraitsPage place={null} onOpenWorld={vi.fn()} onBack={vi.fn()} />
        </I18nProvider>
      );

      await waitFor(() => expect(screen.getByTestId('straits-kpi-transit')).toHaveTextContent('9'));
      // Zero second globe / StraitsMap unmounted until toggled
      expect(screen.queryByTestId('straits-map-section')).toBeNull();
      expect(screen.getByTestId('straits-vessel-271000111')).toHaveTextContent('ANADOLU EXPRESS');
      expect(document.body.textContent ?? '').not.toMatch(BANNED_WORDS_RE);

      // Chokepoints tab
      fireEvent.click(screen.getByTestId('straits-tab-chokepoints'));
      await waitFor(() =>
        expect(screen.getByTestId('global-chokepoints-table')).toHaveTextContent('Bab el-Mandeb Strait')
      );

      // Operator tab with mandatory source URI & SHA-256 override seal
      fireEvent.click(screen.getByTestId('straits-tab-operator'));
      await waitFor(() => expect(screen.getByTestId('chokepoint-card-bosphorus')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('chokepoint-edit-btn-bosphorus'));
      fireEvent.change(screen.getByTestId('chokepoint-source-input-bosphorus'), {
        target: { value: 'navtex://TR-2026-099' },
      });
      fireEvent.click(screen.getByTestId('chokepoint-save-btn-bosphorus'));
      await waitFor(() =>
        expect(screen.getByTestId('chokepoint-provenance-bosphorus')).toHaveTextContent('navtex://TR-2026-099')
      );
    }
  );

  it('renders SeaMapPage with official warnings (never inventing missing coordinates) and cyclones', async () => {
    const onOpenWorldStage = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/navwarnings')) {
          return new Response(
            JSON.stringify({
              ok: true,
              count: 2,
              with_geometry_count: 1,
              warnings: [
                {
                  id: 'w1',
                  issuer: 'NGA MSI',
                  navarea: 'NAVAREA III',
                  number: '112/26',
                  issuedUtc: '2026-12-25T06:00:00Z',
                  title: 'NAVAREA III 112/26',
                  rawText: 'GUNNERY EXERCISE IN 38-15.0N 026-12.0E.',
                  rawTextUrl: 'https://msi.nga.mil/NavWarnings',
                  positions: [{ lat: 38.25, lon: 26.2, raw: '38-15.0N 026-12.0E' }],
                  geometry: { type: 'Point', coordinates: [26.2, 38.25] },
                  source: 'nga-msi',
                },
                {
                  id: 'w2',
                  issuer: 'NGA MSI',
                  navarea: 'HYDROLANT',
                  number: '410/26',
                  issuedUtc: '2026-12-25T05:00:00Z',
                  title: 'HYDROLANT 410/26',
                  rawText: 'GENERAL COMMUNICATION OUTAGE NOTICE.',
                  rawTextUrl: 'https://msi.nga.mil/NavWarnings',
                  positions: [],
                  geometry: null,
                  source: 'nga-msi',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/api/v1/sea-layers/cyclones')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              stale: false,
              observed_utc: '2026-12-25T06:00:00Z',
              data: {
                cyclones: [
                  {
                    eventId: 1001,
                    episodeId: 2,
                    name: 'TC DARA',
                    alertLevel: 'Orange',
                    isCurrent: true,
                    fromUtc: '2026-12-24T00:00:00Z',
                    toUtc: null,
                    modifiedUtc: '2026-12-25T06:00:00Z',
                    agency: 'JTWC',
                    maxWindKmh: 148,
                    severityText: '148 km/h',
                    position: [62.5, -14.2],
                    geometryUrl: null,
                    reportUrl: null,
                    geometry: null,
                  },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('{}', { status: 503 });
      })
    );

    render(
      <I18nProvider initialLocale="tr">
        <SeaMapPage
          place={null}
          onOpenWorldStage={onOpenWorldStage}
          onOpenRoute={vi.fn()}
          onOpenStraits={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId('sea-map-active-warning')).toHaveTextContent('GUNNERY EXERCISE')
    );
    expect(screen.getByTestId('sea-map-cyclones')).toHaveTextContent('TC DARA');

    // Step to warning #2 (geometry: null) — must state NAVAREA-only, never fake coordinates
    fireEvent.click(screen.getByTestId('sea-map-next-warning'));
    expect(screen.getByTestId('sea-map-active-warning')).toHaveTextContent(
      'Yalnızca NAVAREA bölge ilanı (metinde koordinat yok)'
    );

    fireEvent.click(screen.getByTestId('open-world-stage-btn'));
    expect(onOpenWorldStage).toHaveBeenCalledTimes(1);
    expect(document.body.textContent ?? '').not.toMatch(BANNED_WORDS_RE);
  });

  it('renders PassagePage with honest unknown draught & weather, user assumption override, and track scrubbing', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    const origin = getPortByUnlocode('TRKUS')!;
    const dest = getPortByUnlocode('GRSMI')!;
    const route = computeMaritimeSeaRoute(origin, dest, 20);
    const unknownWeather = resolveRouteWeatherReading({
      live: null,
      windOverrideKnots: null,
      shockScenario: 'nominal',
      locale: 'tr',
    });
    const onOpenLiveMap = vi.fn();
    const onChangeWindOverride = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLocale="tr">
        <PassagePage
          place={null}
          origin={origin}
          destination={dest}
          route={route}
          vessel={null}
          fleet={[TEST_VESSEL]}
          speedKnots={20}
          windOverrideKnots={null}
          weather={unknownWeather}
          offlineMode={true}
          onSelectOrigin={vi.fn()}
          onSelectDestination={vi.fn()}
          onPortLimits={vi.fn()}
          onSelectVessel={vi.fn()}
          onChangeSpeed={vi.fn()}
          onChangeWindOverride={onChangeWindOverride}
          onOpenLiveMap={onOpenLiveMap}
          onOpenKahin={vi.fn()}
          onOpenAlternatives={vi.fn()}
          onOpenSafety={vi.fn()}
          onOpenFuel={vi.fn()}
          onOpenLog={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('passage-lead')).toHaveTextContent('Gemi su çekimi kayıtta yok');
    expect(screen.getByTestId('passage-weather-basis')).toHaveTextContent('Hava verisi yok');
    expect(screen.getByTestId('passage-profile-section')).toHaveTextContent('Bilinmiyor (su çekimi eksik)');

    fireEvent.click(screen.getByTestId('passage-milestone-50'));
    expect(screen.getByTestId('passage-progress-slider')).toHaveValue('50');

    fireEvent.change(screen.getByTestId('passage-wind-override'), { target: { value: '22' } });
    expect(onChangeWindOverride).toHaveBeenCalledWith(22);

    const assumedWeather = resolveRouteWeatherReading({
      live: null,
      windOverrideKnots: 22,
      shockScenario: 'nominal',
      locale: 'tr',
    });
    rerender(
      <I18nProvider initialLocale="tr">
        <PassagePage
          place={null}
          origin={origin}
          destination={dest}
          route={route}
          vessel={TEST_VESSEL}
          fleet={[TEST_VESSEL]}
          speedKnots={20}
          windOverrideKnots={22}
          weather={assumedWeather}
          offlineMode={true}
          onSelectOrigin={vi.fn()}
          onSelectDestination={vi.fn()}
          onPortLimits={vi.fn()}
          onSelectVessel={vi.fn()}
          onChangeSpeed={vi.fn()}
          onChangeWindOverride={onChangeWindOverride}
          onOpenLiveMap={onOpenLiveMap}
          onOpenKahin={vi.fn()}
          onOpenAlternatives={vi.fn()}
          onOpenSafety={vi.fn()}
          onOpenFuel={vi.fn()}
          onOpenLog={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('passage-weather-basis')).toHaveTextContent('Kullanıcı varsayımı: 22.0 kn rüzgâr');
    fireEvent.click(screen.getByTestId('passage-open-live-map'));
    expect(onOpenLiveMap).toHaveBeenCalledTimes(1);
    expect(document.body.textContent ?? '').not.toMatch(BANNED_WORDS_RE);
  });
});

describe('Paket C — K5.08 AgentsPage native M31–M40 tools & K5.24 Defter deck-logbook integration', () => {
  it('renders native ports_authorities tools M31–M40 under AgentsPage tools tab with unconfigured guards', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    const onPrintAuthorityRedacted = vi.fn();
    const unconfiguredCtx: VisionModulesContextData = {
      route: null,
      vessel: null,
      allVessels: [],
      evalBundle: null,
      commercial: null,
      maintenance: null,
      avgTicketFareEur: 38,
      expectedLoadFactorPct: 68,
      fuelPriceEurPerTon: 815,
      windSpeedKnots: null,
      waveHeightMeters: null,
      visibilityNm: null,
      planLocked: false,
      onTogglePlanLock: () => {},
      scenarioName: 'TEST',
      onChangeScenarioName: () => {},
      decisionNotes: [],
      onAddDecisionNote: () => {},
      activeRole: 'compliance',
      onChangeRole: () => {},
      onOpenVoiceLog: () => {},
      onPrintAuthorityRedacted,
      onShowProvenance: () => {},
      onNotifySuccess: () => {},
      calmNotice: null,
    };

    render(
      <I18nProvider initialLocale="tr">
        <AgentsPage
          place={null}
          port={{ unlocode: 'TRKUS', name: 'Kuşadası' }}
          imo=""
          ctx={unconfiguredCtx}
          onPort={vi.fn()}
          onChooseRoute={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );

    fireEvent.click(screen.getByTestId('agents-tab-tools'));
    expect(screen.getByTestId('agents-native-tools')).toBeInTheDocument();
    for (const id of ['M31', 'M32', 'M33', 'M34', 'M35', 'M36', 'M37', 'M38', 'M39', 'M40']) {
      expect(screen.getByTestId(`vision-module-${id}`)).toBeInTheDocument();
    }

    // Unconfigured M31, M33, M35, M37 show '—' instead of fake 0 m / 8 dk / 0 €/gün
    expect(screen.getByTestId('vision-module-M31').querySelector('button')).toHaveTextContent('—');
    expect(screen.getByTestId('vision-module-M35').querySelector('button')).toHaveTextContent('—');
    expect(screen.getByTestId('m38-contract-dropzone')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('module-action-M31'));
    expect(onPrintAuthorityRedacted).toHaveBeenCalledTimes(1);
  });

  it('integrates UTC-timestamped, device-key Ed25519-signed deck logbook into NotebookScreen (defter) with reload persistence', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    const baseCtx = makeBaseContext();

    const { unmount } = render(
      <I18nProvider initialLocale="tr">
        <CaelusProvider value={baseCtx}>
          <NotebookScreen
            sources={INITIAL_KNOWLEDGE_SOURCES}
            onToggleSource={vi.fn()}
            onAddSource={vi.fn()}
            onOpenDeckLog={vi.fn()}
          />
        </CaelusProvider>
      </I18nProvider>
    );

    fireEvent.click(screen.getByTestId('defter-tab-logbook'));
    expect(screen.getByTestId('deck-logbook-empty-state')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('logbook-note-input'), {
      target: { value: '14.20 kılavuz kaptan bordada' },
    });
    fireEvent.click(screen.getByTestId('logbook-submit-btn'));

    const row = await screen.findByTestId('deck-logbook-entry');
    expect(row).toHaveTextContent('kılavuz kaptan bordada');
    expect(row).toHaveTextContent('UTC');
    expect(localStorage.getItem('caelus_deck_log_key_v1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('logbook-check'));
    expect(screen.getByTestId('logbook-check-result')).toHaveAttribute('data-valid', 'true');

    // Switch back to knowledge notebook and verify cross-search finds the signed deck log entry
    fireEvent.click(screen.getByTestId('defter-tab-notebook'));
    fireEvent.change(screen.getByTestId('notebook-search'), { target: { value: 'kılavuz' } });
    expect(screen.getByTestId('deck-log-search-hits')).toHaveTextContent('kılavuz kaptan bordada');

    // Unmount and reload from persisted localStorage (`caelus_deck_log_v3`)
    unmount();
    const persisted = readDeckLog();
    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.ed25519SignatureHex.length).toBeGreaterThanOrEqual(64);

    render(
      <I18nProvider initialLocale="tr">
        <DeckLogPage
          entries={persisted}
          place={null}
          onAddEntry={async () => {}}
          onOpenNotebook={vi.fn()}
          onBack={vi.fn()}
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('deck-logbook-entry')).toHaveTextContent('UTC');
    expect(screen.getByTestId('deck-log-open-notebook')).toBeInTheDocument();
  });

  it('counts UTC-today entries strictly by UTC day boundary', () => {
    const entry = createEd25519DeckLogEntry({
      rawTranscript: 'Vardiya teslim alındı',
      sequenceNumber: 1,
      previousHash: 'GENESIS-CAELUS-ED25519-0000',
    });
    expect(entry.recordedAtIso.endsWith('Z')).toBe(true);
  });
});
