import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import {
  applyManualFieldEdit,
  buildFirstRunDraftFromOnboardResponse,
  getDraftManualKeys,
  getDraftMissingKeys,
  shouldHideEmptyOperationalPanel,
  shouldShowPublicLivePreview,
  type PublicLiveAisShip,
} from '../src/domain/onboarding/firstRunModel';
import { FIRST_RUN_COPY } from '../src/domain/onboarding/firstRunCopy';
import { resolveImoOnboardingBundle } from '../functions/api/v1/fleet/imo/[imo]/onboard';
import { buildPublicLiveFleetPreview } from '../functions/api/v1/fleet/public-live-preview';
import { DayPlanBand } from '../src/components/home/DayPlan';
import { PublicLiveAisFleetStrip } from '../src/components/onboarding/PublicLiveAisFleetStrip';

const SAMPLE_LIVE_AIS_SHIPS: PublicLiveAisShip[] = [
  {
    imo: '9878319',
    mmsi: '230992970',
    name: 'AURORA BOTNIA',
    shipType: 60,
    lat: 63.125,
    lon: 21.551,
    sogKn: 16.2,
    headingDeg: 284,
    destination: 'UMEA',
    reportedAtUtc: '2026-12-15T21:55:00Z',
    aisSource: 'Fintraffic Digitraffic AIS',
    aisSourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/vessels/230992970',
    photoUrl: '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Faurora.jpg',
    photoArtist: 'Commons Photographer',
    photoLicense: 'CC BY-SA 4.0',
    photoPageUrl: 'https://commons.wikimedia.org/wiki/File:Aurora_Botnia.jpg',
  },
  {
    imo: '9976965',
    mmsi: '215628000',
    name: 'BG RED',
    shipType: 70,
    lat: 60.155,
    lon: 24.945,
    sogKn: 13.8,
    headingDeg: 112,
    destination: 'HELSINKI',
    reportedAtUtc: '2026-12-15T21:56:00Z',
    aisSource: 'Fintraffic Digitraffic AIS',
    aisSourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/vessels/215628000',
    photoUrl: '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fbgred.jpg',
    photoArtist: 'Marine Photographer',
    photoLicense: 'CC BY 4.0',
    photoPageUrl: 'https://commons.wikimedia.org/wiki/File:BG_Red.jpg',
  },
  {
    imo: '8405880',
    mmsi: '230150000',
    name: 'OTSO',
    shipType: 50,
    lat: 60.167,
    lon: 24.968,
    sogKn: 0.1,
    headingDeg: 45,
    destination: 'HELSINKI',
    reportedAtUtc: '2026-12-15T21:57:00Z',
    aisSource: 'Fintraffic Digitraffic AIS',
    aisSourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/vessels/230150000',
    photoUrl: '/api/v1/fleet/photo-proxy?url=https%3A%2F%2Fupload.wikimedia.org%2Fotso.jpg',
    photoArtist: 'Icebreaker Archive',
    photoLicense: 'CC BY-SA 3.0',
    photoPageUrl: 'https://commons.wikimedia.org/wiki/File:Otso.jpg',
  },
];

describe('Task 11 PR 4 — First-Run IMO Onboarding, Designed Empty States & 3 Live Public AIS Ships', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('tracks official auto-filled fields vs missing gaps and tags hand-entered values as manual ("manuel")', () => {
    const draft = buildFirstRunDraftFromOnboardResponse({
      ok: true,
      imo: '9016882',
      found: true,
      fields: {
        name: 'STOLT PELICAN',
        flagIso2: 'GB',
        grossTonnage: null,
        buildYear: null,
        loaMeters: 144.2,
        beamMeters: null,
        draftMeters: null,
        mmsi: '235083501',
        shipType: 'chemical_tanker',
      },
      fieldSources: {
        name: 'wikidata',
        flagIso2: 'wikidata',
        grossTonnage: null,
        buildYear: null,
        loaMeters: 'uscg-psix',
      },
      photo: {
        url: '/assets/ships/IMO_9016882.webp',
        artist: 'VesselFinder',
        license: 'VesselFinder Registry Reference',
        sourceRegistry: 'VesselFinder',
        pageUrl: null,
      },
      lastPosition: null,
      sources: [{ id: 'wikidata', url: 'https://www.wikidata.org/entity/Q1' }],
      elapsedMs: 120,
      fetchedAtUtc: '2026-12-15T22:00:00Z',
    });

    expect(draft.fields.name.provenance).toBe('official');
    expect(draft.fields.name.sourceId).toBe('wikidata');
    expect(getDraftMissingKeys(draft)).toEqual(['grossTonnage', 'buildYear', 'beamMeters', 'draftMeters']);
    expect(getDraftManualKeys(draft)).toEqual([]);

    const edited = applyManualFieldEdit(draft, 'buildYear', '2009');
    expect(edited.fields.buildYear.value).toBe('2009');
    expect(edited.fields.buildYear.provenance).toBe('manual');
    expect(getDraftManualKeys(edited)).toEqual(['buildYear']);
    expect(FIRST_RUN_COPY.tr.manualTag).toBe('manuel');
    expect(FIRST_RUN_COPY.en.manualTag).toBe('manual');
    expect(FIRST_RUN_COPY.tr.headline).toBe('İlk gemini 30 saniyede ekle');
    expect(FIRST_RUN_COPY.tr.publicNotYourFleetBadge).toBe('Herkese açık canlı gemi, senin filon değil');
  });

  it('resolveImoOnboardingBundle rejects invalid check digit (422) and merges keyless sources without inventing gaps', async () => {
    const invalid = await resolveImoOnboardingBundle('9074720', null);
    expect(invalid.status).toBe(422);
    expect(invalid.body.ok).toBe(false);

    const valid = await resolveImoOnboardingBundle('9016882', null, {
      lookupLocalIndex: async () => ({
        imo: '9016882',
        name: 'Stolt Pelican',
        flag: 'GB',
        mmsi: '235083501',
      }),
      assetExists: async () => true,
      queryWikidata: async () => ({
        entityUrl: 'https://www.wikidata.org/entity/Q9016882',
        vesselName: 'STOLT PELICAN',
        mmsi: 235083501,
        callSign: 'MABC1',
        flagIso2: 'GB',
        builderName: 'Kitanihon',
        buildYear: 1995,
        grossTonnage: 11240,
        classLabel: 'chemical tanker',
        loaMm: 144200,
        beamMm: 22000,
        draftMm: null,
        imageUrl: null,
        imageUrls: [],
        commonsCategory: null,
      }),
      queryPsix: async () => null,
      queryDigitrafficImo: async () => null,
      queryDigitrafficMmsi: async () => null,
      findPosition: async () => ({
        position: {
          lat: 51.905,
          lon: 4.462,
          sogKn: 11.4,
          cogDeg: 270,
          headingDeg: 268,
          reportedAtUtc: '2026-12-15T21:50:00Z',
          source: 'digitraffic-ais',
          sourceUrl: 'https://meri.digitraffic.fi/api/ais/v1/locations?mmsi=235083501',
        },
        voyage: { mmsi: 235083501, name: 'STOLT PELICAN', destination: 'NLRTM', reportedEtaUtc: null, draughtM: null },
      }),
    });

    expect(valid.status).toBe(200);
    expect(valid.body.ok).toBe(true);
    if (valid.body.ok) {
      expect(valid.body.fields.name).toBe('STOLT PELICAN');
      expect(valid.body.fields.flagIso2).toBe('GB');
      expect(valid.body.fields.grossTonnage).toBe(11240);
      expect(valid.body.fields.buildYear).toBe(1995);
      expect(valid.body.fields.loaMeters).toBe(144.2);
      expect(valid.body.fields.draftMeters).toBeNull(); // genuine gap, never fabricated
      expect(valid.body.photo?.url).toBe('/assets/ships/IMO_9016882.webp');
      expect(valid.body.lastPosition?.lat).toBe(51.905);
    }
  });

  it('buildPublicLiveFleetPreview returns 3 live AIS ships with verified photos and returns [] offline', async () => {
    // Offline case -> zero fake ships
    const offlineResp = await buildPublicLiveFleetPreview({
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
      nowFn: () => Date.parse('2026-12-15T22:00:00Z'),
    });
    expect(offlineResp.ok).toBe(true);
    expect(offlineResp.offline).toBe(true);
    expect(offlineResp.ships).toEqual([]);

    // Online mocked Digitraffic + Wikidata + Commons + warmPhoto -> returns 3 live ships
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/ais/v1/vessels')) {
        return new Response(
          JSON.stringify([
            { imo: 9878319, mmsi: 230992970, name: 'AURORA BOTNIA', shipType: 60, destination: 'UMEA' },
            { imo: 9976965, mmsi: 215628000, name: 'BG RED', shipType: 70, destination: 'HELSINKI' },
            { imo: 8405880, mmsi: 230150000, name: 'OTSO', shipType: 50, destination: 'HELSINKI' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/ais/v1/locations')) {
        return new Response(
          JSON.stringify({
            features: [
              { mmsi: 230992970, geometry: { coordinates: [21.55, 63.12] }, properties: { sog: 16.2, heading: 280 } },
              { mmsi: 215628000, geometry: { coordinates: [24.94, 60.15] }, properties: { sog: 13.8, heading: 112 } },
              { mmsi: 230150000, geometry: { coordinates: [24.96, 60.16] }, properties: { sog: 0.2, heading: 45 } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('query.wikidata.org')) {
        return new Response(
          JSON.stringify({
            results: {
              bindings: [
                { imo: { value: '9878319' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Aurora.jpg' } },
                { imo: { value: '9976965' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/BgRed.jpg' } },
                { imo: { value: '8405880' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Otso.jpg' } },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              '1': {
                title: 'File:Aurora.jpg',
                imageinfo: [{ thumburl: 'https://upload.wikimedia.org/aurora.jpg', extmetadata: { Artist: { value: 'Author A' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }],
              },
              '2': {
                title: 'File:BgRed.jpg',
                imageinfo: [{ thumburl: 'https://upload.wikimedia.org/bgred.jpg', extmetadata: { Artist: { value: 'Author B' }, LicenseShortName: { value: 'CC BY 4.0' } } }],
              },
              '3': {
                title: 'File:Otso.jpg',
                imageinfo: [{ thumburl: 'https://upload.wikimedia.org/otso.jpg', extmetadata: { Artist: { value: 'Author C' }, LicenseShortName: { value: 'CC BY-SA 3.0' } } }],
              },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const onlineResp = await buildPublicLiveFleetPreview({
      fetchFn: mockFetch as unknown as typeof fetch,
      warmPhoto: async (u) => ({ ok: true, proxiedUrl: `/api/v1/fleet/photo-proxy?url=${encodeURIComponent(u)}`, sha256: 'abc' }),
      nowFn: () => Date.parse('2026-12-15T22:00:00Z'),
    });

    expect(onlineResp.ok).toBe(true);
    expect(onlineResp.offline).toBe(false);
    expect(onlineResp.ships).toHaveLength(3);
    expect(onlineResp.ships[0].photoUrl).toContain('/api/v1/fleet/photo-proxy?url=');
    expect(onlineResp.ships[0].photoArtist).toBe('Author A');
  });

  it('hides DayPlanBand when hideWhenEmpty=true and shows 3 public live AIS ships only while ownFleetCount === 0', () => {
    expect(shouldHideEmptyOperationalPanel(true, false)).toBe(true);
    expect(shouldHideEmptyOperationalPanel(true, true)).toBe(false);
    expect(shouldShowPublicLivePreview(0, 3)).toBe(true);
    expect(shouldShowPublicLivePreview(1, 3)).toBe(false);

    const { container: emptyDayPlan } = render(
      <DayPlanBand
        locale="en"
        voyages={[]}
        weather={null}
        portName={(c) => c}
        onOpen={() => {}}
        onAdvance={() => {}}
        hideWhenEmpty={true}
      />
    );
    expect(emptyDayPlan.innerHTML).toBe('');

    const { rerender } = render(
      <I18nProvider initialLocale="tr">
        <PublicLiveAisFleetStrip ownFleetCount={0} overrideShips={SAMPLE_LIVE_AIS_SHIPS} />
      </I18nProvider>
    );
    expect(screen.getAllByTestId('public-live-ship-card')).toHaveLength(3);
    expect(screen.getAllByTestId('public-live-ship-disclaimer')[0].textContent).toBe(
      'Herkese açık canlı gemi, senin filon değil'
    );

    // Adding the first own ship immediately removes the 3 public live AIS ships
    rerender(
      <I18nProvider initialLocale="tr">
        <PublicLiveAisFleetStrip ownFleetCount={1} overrideShips={SAMPLE_LIVE_AIS_SHIPS} />
      </I18nProvider>
    );
    expect(screen.queryAllByTestId('public-live-ship-card')).toHaveLength(0);
  });
});
