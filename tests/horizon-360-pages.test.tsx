import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptySpeedCostReport } from '../src/core/deterministicQuadEngine';
import { localEntityRegistry } from '../src/data/localEntityRegistry';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';
import type { ModulePageId } from '../src/domain/navigation/workPage';
import { I18nProvider, SUPPORTED_LOCALES, type CaelusLocale } from '../src/i18n';
import { CaelusProvider } from '../src/platform/CaelusContext';
import type { BaseContext } from '../src/platform/types';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { ModulePage } from '../src/screens/horizon/ModulePage';
import { loadModuleDef } from '../src/screens/loadModuleDef';
import { resetNavigationState } from '../src/screens/navigation';
import { OPERATION_FINDINGS } from '../src/screens/operations/findings';
import { SUPPLIER_FINDINGS } from '../src/screens/suppliersLegal/findings';
import { buildTestContext } from './helpers/caelusTestContext';

const SAMPLE_OPENSANCTIONS_CSV =
  'type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases\n' +
  '"VESSEL","Sanctioned maritime entity (IMO9187629)","IMO9187629","sanction","","","","ofac-9187629","https://www.opensanctions.org/datasets/us_ofac_sdn/","us_ofac_sdn",""\n';

const nothingChosen = (): BaseContext => ({
  ...buildTestContext(),
  route: null,
  originPort: null,
  destinationPort: null,
  vessel: null,
  evalBundle: null,
});

const longRouteWithoutShip = (): BaseContext => {
  const base = buildTestContext();
  const origin = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRPIR')!;
  const destination = VERIFIED_MARITIME_PORTS.find((p) => p.unlocode === 'GRSMI')!;
  const route = computeMaritimeSeaRoute(origin, destination, 24);
  return {
    ...base,
    originPort: origin,
    destinationPort: destination,
    route,
    vessel: null,
    evalBundle: {
      ...base.evalBundle!,
      optimization: emptySpeedCostReport('UNCONFIGURED_NO_VESSEL'),
    },
  };
};

const show = (value: BaseContext, locale: CaelusLocale, id: ModulePageId) =>
  render(
    <I18nProvider initialLocale={locale}>
      <CaelusProvider value={value}>
        <ModulePage
          id={id}
          place={null}
          onChooseRoute={vi.fn()}
          onChooseShip={vi.fn()}
          onShipFigures={vi.fn()}
          onBack={vi.fn()}
        />
      </CaelusProvider>
    </I18nProvider>
  );

const open = async (tab: string) =>
  fireEvent.click(await screen.findByTestId(`screen-tab-${tab}`, {}, { timeout: 8000 }));

beforeAll(async () => {
  await Promise.all([
    loadModuleDef('emergency_cards'),
    loadModuleDef('operations_ports'),
    loadModuleDef('port_dossier'),
    loadModuleDef('suppliers_legal'),
  ]);
}, 30_000);

beforeEach(() => {
  localStorage.clear();
  localEntityRegistry.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
});

afterEach(() => {
  cleanup();
  resetNavigationState();
  vi.unstubAllGlobals();
});

describe('PR #360 Horizon module pages & sanctions screening', () => {
  it.each(SUPPORTED_LOCALES)(
    'never reports Clear or 0 matches when no sanctions list is loaded (%s)',
    async (locale) => {
      show(buildTestContext(), locale, 'suppliers_legal');
      await open('desk');
      const expectedNotScreened = SUPPLIER_FINDINGS[locale].notScreened;
      const matches = await screen.findAllByText(expectedNotScreened, {}, { timeout: 5000 });
      expect(matches.length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByText('Temiz (CLEAR)')).toBeNull();
      expect(screen.queryByText('Clear (CLEAR)')).toBeNull();
      expect(screen.queryByText('No sanctions match found in the loaded offline dataset.')).toBeNull();
      expect(screen.queryByText('0 list match(es)')).toBeNull();
      expect(screen.queryByText('0 liste eşleşmesi')).toBeNull();

      // Malformed / unreadable CSV must report unreadable, never Clear
      const csvBox = screen.getByTestId('legal-sanctions-csv');
      fireEvent.change(csvBox, { target: { value: 'broken,csv,without,headers' } });
      const expectedUnreadable = SUPPLIER_FINDINGS[locale].unreadable;
      expect((await screen.findAllByText(expectedUnreadable)).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText('Temiz (CLEAR)')).toBeNull();
      expect(screen.queryByText('Clear (CLEAR)')).toBeNull();

      // Real loaded list: unlisted IMO -> Clear; listed IMO 9187629 -> Compliance Lock
      fireEvent.change(csvBox, { target: { value: SAMPLE_OPENSANCTIONS_CSV } });
      await waitFor(() => {
        expect(
          screen.queryByText(locale === 'tr' ? 'Temiz (CLEAR)' : 'Clear (CLEAR)')
        ).toBeInTheDocument();
      });

      const imoInput = document.getElementById('ld-imo') as HTMLInputElement;
      fireEvent.change(imoInput, { target: { value: '9187629' } });
      await waitFor(() => {
        expect(
          screen.queryByText(
            locale === 'tr' ? 'Uyum Kilidi (LOCKED)' : 'Compliance Lock (LOCKED)'
          )
        ).toBeInTheDocument();
      });
    }
  );

  it.each(SUPPORTED_LOCALES)(
    'describes a closer diversion port without negative miles or negative minutes (%s)',
    async (locale) => {
      show(longRouteWithoutShip(), locale, 'operations_ports');
      await open('diversion');
      await screen.findByTestId('screen-diversion', {}, { timeout: 5000 });
      const lead = (await screen.findByTestId('module-lead')).textContent ?? '';
      expect(lead).not.toMatch(/-\d/);
      expect(lead.length).toBeGreaterThan(10);
    }
  );

  it.each(SUPPORTED_LOCALES)(
    'keeps valid transit & slot durations on a route without a ship, and never says negative gap (%s)',
    async (locale) => {
      show(longRouteWithoutShip(), locale, 'operations_ports');
      await open('turnaround');
      await screen.findByTestId('screen-turnaround', {}, { timeout: 5000 });
      expect(document.body.textContent ?? '').not.toMatch(/IDO EGE|İDO EGE/);

      await open('schedule');
      await screen.findByTestId('screen-schedule', {}, { timeout: 5000 });
      const lead = (await screen.findByTestId('module-lead')).textContent ?? '';
      expect(lead).not.toMatch(/-\d/);

      // Direct unit check on negative minGap formatting (berth overlap)
      const overlapText = OPERATION_FINDINGS[locale].schedule.gap(20, -10);
      expect(overlapText).not.toMatch(/-\d/);
      expect(overlapText).toContain('10');
    }
  );

  it.each(SUPPORTED_LOCALES)(
    'shows no fake IDO EGE fallback vessel text on port_dossier without a ship (%s)',
    async (locale) => {
      show(nothingChosen(), locale, 'port_dossier');
      await screen.findByTestId('screen-dossier', {}, { timeout: 5000 });
      expect(document.body.textContent ?? '').not.toMatch(/IDO EGE|İDO EGE/);
    }
  );
});
