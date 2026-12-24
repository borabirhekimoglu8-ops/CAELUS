import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type CaelusLocale } from '../src/i18n';
import { dayToIso, todayIstanbulDay } from '../src/engines/classFleet/certificates';
import { localEntityRegistry } from '../src/data/localEntityRegistry';
import { CaelusProvider } from '../src/platform/CaelusContext';
import type { BaseContext } from '../src/platform/types';
import { ModulePage } from '../src/screens/horizon/ModulePage';
import { resetNavigationState } from '../src/screens/navigation';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';

/** The app before a route and a ship are chosen. */
const nothingChosen = (): BaseContext => ({ ...buildTestContext(), route: null, originPort: null, destinationPort: null, vessel: null, evalBundle: null });

const show = (value: BaseContext, locale: CaelusLocale = 'tr') =>
  render(
    <I18nProvider initialLocale={locale}>
      <CaelusProvider value={value}>
        <ModulePage id="class_fleet" place={null} onBack={vi.fn()} />
      </CaelusProvider>
    </I18nProvider>,
  );
const title = () => screen.getByTestId('work-page-title').textContent;
const open = async (tab: string) => fireEvent.click(await screen.findByTestId(`screen-tab-${tab}`));

beforeEach(() => {
  localStorage.clear();
  // The shared test setup fills the vault; here it is as on a new device.
  localEntityRegistry.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
});
afterEach(() => {
  cleanup();
  resetNavigationState();
  vi.unstubAllGlobals();
});

describe('a work module as a page', () => {
  it('opens every screen without a route, and asks for what is missing instead of showing zeros', async () => {
    show(nothingChosen());
    const asked: Record<string, string> = {
      certs: 'Belgeleriniz ne zaman bitiyor?',
      pi: 'Geminin teminatı tam mı?',
      drydock: 'Havuz ve bakım kaça mal olur?',
      fit: 'Geminiz hangi limana sığar?',
    };
    for (const [tab, question] of Object.entries(asked)) {
      await open(tab);
      await waitFor(() => expect(title()).toBe(question));
      expect(screen.getByTestId(`screen-${tab}`)).toBeInTheDocument();
    }
    await open('iacs');
    await waitFor(() => expect(title()).toContain('IACS üyesi'));
    expect(screen.getByTestId('iacs-detail').textContent).not.toMatch(/\b0 €/);
  });

  it('says the nearest expiry as soon as a date is written', async () => {
    show(nothingChosen());
    await open('certs');
    const today = todayIstanbulDay(TEST_NOW);
    fireEvent.change(await screen.findByTestId('cert-date-class'), { target: { value: dayToIso(today + 47) } });
    await waitFor(() => expect(title()).toBe('Sıradaki belge 47 gün sonra bitiyor'));
    fireEvent.change(screen.getByTestId('cert-date-class'), { target: { value: dayToIso(today - 2) } });
    await waitFor(() => expect(title()).toBe('1 belgenin süresi doldu'));
  });

  it.each(['en', 'el', 'fr'] as const)('works out the ship of the voyage in %s', async (locale) => {
    show(buildTestContext(), locale);
    await open('drydock');
    await waitFor(() => expect(title()).toMatch(/€/));
    await open('fit');
    await waitFor(() => expect(screen.getByTestId('module-lead').textContent).toMatch(/\d/));
  });
});
