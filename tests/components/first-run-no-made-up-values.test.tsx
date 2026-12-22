import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FirstRunImoOnboardingCard } from '../../src/components/onboarding/FirstRunImoOnboardingCard';
import * as studioIpc from '../../src/contracts/fleetStudioIpc';
import { fleetVaultStore } from '../../src/data/fleetVaultStore';
import { I18nProvider } from '../../src/i18n';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const reply = {
  ok: true,
  imo: '9074729',
  found: true,
  fields: {
    name: 'Diamond A',
    flagIso2: null,
    grossTonnage: 15899,
    buildYear: null,
    loaMeters: 159.9,
    beamMeters: null,
    draftMeters: null,
    mmsi: null,
    shipType: null,
  },
  fieldSources: { name: 'wikidata', grossTonnage: 'wikidata', loaMeters: 'wikidata' },
  photo: null,
  lastPosition: null,
  sources: [],
  elapsedMs: 1,
  fetchedAtUtc: '2026-12-22T03:00:00.000Z',
};

async function openReview(onShipOnboarded = vi.fn(), shipType: string | null = null) {
  const body = { ...reply, fields: { ...reply.fields, shipType } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })));
  render(
    <I18nProvider>
      <FirstRunImoOnboardingCard prefillImo="9074729" onShipOnboarded={onShipOnboarded} />
    </I18nProvider>,
  );
  fireEvent.click(screen.getByTestId('first-run-fetch-btn'));
  await screen.findByTestId('first-run-review-panel');
  return onShipOnboarded;
}

const type = (key: string, value: string) =>
  fireEvent.change(screen.getByTestId(`first-run-input-${key}`), { target: { value } });

describe('adding the first ship never makes values up', () => {
  it('asks for the empty fields instead of saving a flag and size of its own', async () => {
    const forge = vi.spyOn(studioIpc, 'forgeVesselAdaptive');
    const seal = vi.spyOn(fleetVaultStore, 'sealVesselToVault');
    const onShipOnboarded = await openReview();

    fireEvent.click(screen.getByTestId('first-run-confirm-btn'));

    const error = screen.getByTestId('first-run-error').textContent ?? '';
    const label = (key: string) => screen.getByTestId(`first-run-field-${key}`).textContent ?? '';
    expect(error).toMatch(/flag|bayrak/i);
    expect(error.split(':')[1].split(',')).toHaveLength(3);
    expect(label('loaMeters')).toContain('159.9');
    expect(forge).not.toHaveBeenCalled();
    expect(seal).not.toHaveBeenCalled();
    expect(onShipOnboarded).not.toHaveBeenCalled();
  });

  it('does not accept a zero size', async () => {
    const seal = vi.spyOn(fleetVaultStore, 'sealVesselToVault');
    await openReview();
    type('flagIso2', 'pw');
    type('beamMeters', '0');
    type('draftMeters', '9');
    fireEvent.click(screen.getByTestId('first-run-confirm-btn'));
    expect(screen.getByTestId('first-run-error')).toBeTruthy();
    expect(seal).not.toHaveBeenCalled();
  });

  it('saves exactly what the registry gave and the user typed', async () => {
    vi.spyOn(studioIpc, 'forgeVesselAdaptive').mockResolvedValue(
      {} as Awaited<ReturnType<typeof studioIpc.forgeVesselAdaptive>>,
    );
    const seal = vi
      .spyOn(fleetVaultStore, 'sealVesselToVault')
      .mockResolvedValue({ verifiedVessel: {} } as Awaited<ReturnType<typeof fleetVaultStore.sealVesselToVault>>);
    const onShipOnboarded = await openReview();
    type('flagIso2', 'pw');
    type('beamMeters', '24.6');
    type('draftMeters', '9,1');
    fireEvent.click(screen.getByTestId('first-run-confirm-btn'));

    await waitFor(() => expect(onShipOnboarded).toHaveBeenCalledTimes(1));
    expect(seal.mock.calls[0][0]).toMatchObject({
      flag: 'PW',
      loaMeters: 159.9,
      beamMeters: 24.6,
      draftMeters: 9.1,
      grossTonnage: 15899,
      yearBuilt: null,
      classificationSociety: null,
      serviceSpeedKnots: 0,
      shipTypeText: null,
    });
    // No company name or home port is invented from the ship's name.
    expect(seal.mock.calls[0][0].company).toMatchObject({ legalName: '', homePortUnLocode: '' });
  });

  it('keeps the ship type the registry gave', async () => {
    vi.spyOn(studioIpc, 'forgeVesselAdaptive').mockResolvedValue(
      {} as Awaited<ReturnType<typeof studioIpc.forgeVesselAdaptive>>,
    );
    const seal = vi
      .spyOn(fleetVaultStore, 'sealVesselToVault')
      .mockResolvedValue({ verifiedVessel: {} } as Awaited<ReturnType<typeof fleetVaultStore.sealVesselToVault>>);
    const onShipOnboarded = await openReview(vi.fn(), 'ferry ship');
    type('flagIso2', 'pw');
    type('beamMeters', '24.6');
    type('draftMeters', '9.1');
    fireEvent.click(screen.getByTestId('first-run-confirm-btn'));
    await waitFor(() => expect(onShipOnboarded).toHaveBeenCalledTimes(1));
    expect(seal.mock.calls[0][0]).toMatchObject({ hullArchetype: 'ROPAX_FERRY', shipTypeText: 'ferry ship' });
  });
});
