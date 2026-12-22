import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet, resolveImoOnboardingBundle } from '../../functions/api/v1/fleet/imo/[imo]/onboard';
import type { queryWikidataImo } from '../../functions/api/v1/fleet/imo/[imo]/harvest-and-forge';
import { FirstRunImoOnboardingCard } from '../../src/components/onboarding/FirstRunImoOnboardingCard';
import { ImoOnboardReplySchema } from '../../src/contracts/fleet';
import { I18nProvider } from '../../src/i18n';

const SHIP = {
  entityUrl: 'https://www.wikidata.org/entity/Q1',
  vesselName: 'SLOW SHIP',
  flagIso2: 'DK',
  grossTonnage: 214286,
} as Awaited<ReturnType<typeof queryWikidataImo>>;

const quiet = {
  lookupLocalIndex: async () => null,
  assetExists: async () => false,
  queryPsix: async () => null,
  queryDigitrafficImo: async () => null,
  queryDigitrafficMmsi: async () => null,
  findPosition: async () => ({
    position: null,
    voyage: { mmsi: null, name: null, destination: null, reportedEtaUtc: null, draughtM: null },
  }),
  runPhotoAgent: async () => {
    throw new Error('no photo');
  },
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('IMO onboarding with a slow registry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('waits for a Wikidata answer that takes 5 seconds', async () => {
    const pending = resolveImoOnboardingBundle('9778791', null, {
      ...quiet,
      queryWikidata: () => new Promise((resolve) => setTimeout(() => resolve(SHIP), 5000)),
    });
    await vi.advanceTimersByTimeAsync(20_000);
    const { body } = await pending;
    expect(body.ok && body.fields.name).toBe('SLOW SHIP');
    expect(body.ok && body.unavailableSources).toEqual([]);
  });

  it('names the registry that never answered', async () => {
    const pending = resolveImoOnboardingBundle('9778791', null, {
      ...quiet,
      queryWikidata: () => new Promise(() => undefined),
    });
    await vi.advanceTimersByTimeAsync(20_000);
    const { body } = await pending;
    expect(body.ok && body.fields.name).toBeNull();
    expect(body.ok && body.unavailableSources).toEqual(['wikidata']);
    expect(ImoOnboardReplySchema.safeParse(body).success).toBe(true);
  });

  it('does not call an unknown ship an unavailable registry', async () => {
    const pending = resolveImoOnboardingBundle('9778791', null, { ...quiet, queryWikidata: async () => null });
    await vi.advanceTimersByTimeAsync(20_000);
    const { body } = await pending;
    expect(body.ok && body.unavailableSources).toEqual([]);
  });

  it('does not let an incomplete answer be cached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 429 })));
    const pending = onRequestGet({
      request: new Request('https://example.test/api/v1/fleet/imo/9778791/onboard'),
      env: {},
      params: { imo: '9778791' },
    } as unknown as Parameters<typeof onRequestGet>[0]);
    await vi.advanceTimersByTimeAsync(30_000);
    const res = await pending;
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect((await res.json()).unavailableSources).toEqual(['wikidata']);
  });
});

describe('first ship card with a slow registry', () => {
  it('says so, and a retry fills the gaps without losing hand-typed values', async () => {
    const reply = (name: string | null, unavailableSources: string[]) => ({
      ok: true,
      imo: '9778791',
      found: true,
      fields: {
        name,
        flagIso2: name ? 'DK' : null,
        grossTonnage: null,
        buildYear: null,
        loaMeters: null,
        beamMeters: null,
        draftMeters: null,
        mmsi: null,
        shipType: null,
      },
      fieldSources: name ? { name: 'wikidata', flagIso2: 'wikidata' } : {},
      photo: null,
      lastPosition: null,
      sources: [],
      unavailableSources,
      elapsedMs: 1,
      fetchedAtUtc: '2026-12-22T03:00:00.000Z',
    });
    const answers = [reply(null, ['wikidata']), reply('MADRID MAERSK', [])];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answers.shift()), { status: 200 })));

    render(
      <I18nProvider>
        <FirstRunImoOnboardingCard prefillImo="9778791" onShipOnboarded={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('first-run-fetch-btn'));
    const retry = await screen.findByTestId('first-run-retry-btn');

    fireEvent.change(screen.getByTestId('first-run-input-loaMeters'), { target: { value: '399' } });
    fireEvent.click(retry);

    await waitFor(() => expect(screen.getByTestId('first-run-review-panel').textContent).toContain('MADRID MAERSK'));
    expect(screen.queryByTestId('first-run-retry-btn')).toBeNull();
    expect((screen.getByTestId('first-run-input-loaMeters') as HTMLInputElement).value).toBe('399');
  });
});
