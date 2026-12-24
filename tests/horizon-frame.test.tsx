import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import { FRAME_COPY } from '../src/components/frame/frameCopy';
import { DEFAULT_CAELUS_FLAGS, readBrowserFeatureFlags } from '../src/domain/flags/featureFlags';
import {
  MAX_PINS,
  WORK_SCREENS,
  isWorkScreenId,
  placeForDomain,
  readPins,
  recordVisited,
  togglePin,
  type WorkScreenId,
} from '../src/domain/navigation/workScreens';
import { I18nProvider } from '../src/i18n';

/** Every screen, drawer and dialog the old rail, top bar, tab bar and home screen could open. */
const OLD_WAYS: readonly WorkScreenId[] = [
  'globe', 'fleet', 'ports_authorities', 'manifests_commercial', 'executive_finance', 'worldmonitor', 'market_watch',
  'local_vault', 'assistant',
  'operations_ports', 'port_dossier', 'class_fleet', 'suppliers_legal', 'finance_cash', 'crew_stcw', 'season_calendar',
  'fleet_investment', 'network_strategy', 'emergency_cards', 'route_safety', 'notebook', 'agents_competitors',
  'commercial_class', 'executive_report', 'deck_logbook', 'correspondence', 'autonomous_wave2',
  'route_alternatives', 'fuel_emissions', 'compare', 'gauges', 'guided_demo', 'how_it_works', 'data_status', 'field_mode',
  'design_system',
];

const mode = () => ({ on: false, toggle: vi.fn() });

function setup(over: Partial<Parameters<typeof HorizonFrame>[0]> = {}) {
  const props = {
    activeDomain: 'fleet' as const,
    inPassage: false,
    page: null,
    badgeCounts: { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
    companyBrand: null,
    settings: <p>settings strip</p>,
    current: 'fleet' as const,
    persona: 'fleet_manager' as const,
    ship: { imo: '9074729', name: 'Test ship' },
    voyage: 'TRSEF → GRSMI',
    recents: [],
    hidden: new Set<WorkScreenId>(),
    redaction: mode(),
    board: mode(),
    bridgeNight: mode(),
    exportHandlers: { onPrintA4: vi.fn(), onPrintAuthority: vi.fn(), onCopySummary: vi.fn(), onOpenStudio3d: vi.fn() },
    onOpen: vi.fn(),
    settingsOpen: false,
    onCloseSettings: vi.fn(),
    onRecent: vi.fn(),
    onShipPapers: vi.fn(),
    onShipRoute: vi.fn(),
    onSearch: vi.fn(),
    onAsk: vi.fn(),
    onHome: vi.fn(),
    onPlace: vi.fn(),
    onEmergency: vi.fn(),
    ...over,
  } satisfies Parameters<typeof HorizonFrame>[0];
  render(
    <I18nProvider initialLocale="tr">
      <HorizonFrame {...props} />
    </I18nProvider>,
  );
  return props;
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the list of work screens', () => {
  it('keeps every way the old frame had, once each', () => {
    const ids = WORK_SCREENS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of OLD_WAYS) expect(ids).toContain(id);
  });

  it('names every screen in four languages, without a module code', () => {
    for (const copy of Object.values(FRAME_COPY)) {
      for (const { id } of WORK_SCREENS) {
        const [title, summary] = copy.screens[id];
        expect(title.length).toBeGreaterThan(1);
        expect(summary.length).toBeGreaterThan(1);
        expect(`${title} ${summary}`).not.toMatch(/\bM\d\d\b|asistan/i);
      }
    }
  });

  it('never promises an emergency card that does not exist', () => {
    const emergency = Object.values(FRAME_COPY).map((c) => c.screens.emergency_cards.join(' ')).join(' ');
    expect(emergency).not.toMatch(/karaya|dümen|ground|steering|échou|barre|προσάρ|πηδάλ/i);
  });

  it('keeps old favourites, at most four, and forgets unknown ones', () => {
    localStorage.setItem('caelus_nav_favourites_v1', JSON.stringify(['fleet', 'gone', 'market_watch']));
    expect(readPins()).toEqual(['fleet', 'market_watch']);
    let pins = readPins();
    for (const id of ['assistant', 'compare', 'notebook'] as const) pins = togglePin(pins, id);
    expect(pins).toHaveLength(MAX_PINS);
    expect(pins).not.toContain('fleet');
    expect(recordVisited(['fleet', 'compare'], 'compare')).toEqual(['compare', 'fleet']);
    expect(isWorkScreenId('gone')).toBe(false);
  });

  it('lights the right place', () => {
    expect(placeForDomain('globe', false)).toBeNull();
    expect(placeForDomain('globe', true)).toBe('sefer');
    expect(placeForDomain('assistant', false)).toBe('cekirdek');
    expect(placeForDomain('market_watch', false)).toBe('sirket');
  });
});

describe('the horizon frame', () => {
  it('is what everyone sees, and one flag brings the old frame back', () => {
    expect(DEFAULT_CAELUS_FLAGS.horizon_frame).toBe(true);
    expect(readBrowserFeatureFlags('?flags=-horizon_frame', null).horizon_frame).toBe(false);
  });

  it('has the emblem, the three acts and the four places on every screen', () => {
    const p = setup();
    fireEvent.click(screen.getByTestId('header-caelus-logo'));
    fireEvent.click(screen.getByTestId('topbar-crisis-btn'));
    fireEvent.click(screen.getByTestId('topbar-cmd-os-btn'));
    fireEvent.click(screen.getByTestId('nav-heading-sefer'));
    expect(p.onHome).toHaveBeenCalledOnce();
    expect(p.onEmergency).toHaveBeenCalledOnce();
    expect(p.onSearch).toHaveBeenCalledWith('');
    expect(p.onPlace).toHaveBeenCalledWith('sefer');
    expect(screen.getByTestId('nav-heading-filo')).toHaveAttribute('aria-current', 'page');
  });

  it('opens every screen from the menu in one press', () => {
    const p = setup();
    for (const { id } of WORK_SCREENS) {
      fireEvent.click(screen.getByTestId('frame-menu-btn'));
      fireEvent.click(screen.getByTestId(id === 'settings' ? 'topbar-tools-drawer-btn' : `primary-rail-${id}`));
      expect(p.onOpen).toHaveBeenLastCalledWith(id);
      expect(screen.queryByTestId('frame-menu')).toBeNull();
    }
  });

  it('leaves out a screen whose feature is off', () => {
    setup({ hidden: new Set<WorkScreenId>(['compare']) });
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    expect(screen.queryByTestId('primary-rail-compare')).toBeNull();
  });

  it('finds a screen by its Turkish words or its old code, and offers to ask CAELUS', () => {
    const p = setup();
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    const box = screen.getByTestId('frame-menu-search');
    fireEvent.change(box, { target: { value: 'M13' } });
    expect(within(screen.getByTestId('frame-menu-hits')).getByTestId('frame-hit-emergency_cards')).toBeInTheDocument();
    fireEvent.change(box, { target: { value: 'ACİL' } });
    fireEvent.submit(box);
    expect(p.onOpen).toHaveBeenCalledWith('emergency_cards');
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.change(screen.getByTestId('frame-menu-search'), { target: { value: 'zzqq' } });
    fireEvent.click(screen.getByTestId('frame-menu-ask'));
    expect(p.onAsk).toHaveBeenCalledWith('zzqq');
  });

  it('keeps exports, modes, ship shortcuts and settings within two presses', () => {
    const p = setup();
    const press = (id: string) => {
      fireEvent.click(screen.getByTestId('frame-menu-btn'));
      fireEvent.click(screen.getByTestId(id));
    };
    press('export-action-a4');
    press('export-action-authority');
    press('export-action-summary');
    press('export-action-studio3d');
    press('topbar-redaction-btn');
    press('topbar-board-mode-btn');
    press('settings-bridge-night-btn');
    press('rail-ship-shortcut-certs');
    press('rail-ship-shortcut-route');
    for (const fn of Object.values(p.exportHandlers)) expect(fn).toHaveBeenCalledOnce();
    expect(p.redaction.toggle).toHaveBeenCalledOnce();
    expect(p.board.toggle).toHaveBeenCalledOnce();
    expect(p.bridgeNight.toggle).toHaveBeenCalledOnce();
    expect(p.onShipPapers).toHaveBeenCalledOnce();
    expect(p.onShipRoute).toHaveBeenCalledOnce();
    press('topbar-tools-drawer-btn');
    expect(p.onOpen).toHaveBeenLastCalledWith('settings');
    cleanup();
    const open = setup({ settingsOpen: true });
    expect(within(screen.getByTestId('frame-settings')).getByText('settings strip')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('frame-settings-close'));
    expect(open.onCloseSettings).toHaveBeenCalledOnce();
  });

  it('opens the search with / except while typing', () => {
    const p = setup();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(p.onSearch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.keyDown(screen.getByTestId('frame-menu-search'), { key: '/' });
    expect(p.onSearch).toHaveBeenCalledOnce();
  });

  it('says which modes are on and turns them off', () => {
    const p = setup({ redaction: { on: true, toggle: vi.fn() } });
    fireEvent.click(screen.getByTestId('frame-modes-off'));
    expect(p.redaction.toggle).toHaveBeenCalledOnce();
  });
});

describe('the app with the horizon frame on', () => {
  beforeEach(() => window.history.replaceState({}, '', '/?flags=horizon_frame,-ocean_intro'));
  afterEach(() => window.history.replaceState({}, '', '/'));

  it('replaces the old bar, rail and tab bar, and opens a screen, a home dialog and a drawer', async () => {
    render(
      <I18nProvider initialLocale="tr">
        <App />
      </I18nProvider>,
    );
    await screen.findByTestId('horizon-frame', undefined, { timeout: 8000 });
    expect(screen.queryByTestId('neon-top-telemetry-bar')).toBeNull();
    expect(screen.queryByTestId('primary-navigation-rail')).toBeNull();
    expect(screen.queryByTestId('mobile-bottom-tab-bar')).toBeNull();
    const go = (id: WorkScreenId) => {
      fireEvent.click(screen.getByTestId('frame-menu-btn'));
      fireEvent.click(screen.getByTestId(`primary-rail-${id}`));
    };

    go('voyage_start');
    expect(screen.getByTestId('nav-heading-sefer')).toHaveAttribute('aria-current', 'page');
    go('data_status');
    expect(await screen.findByTestId('data-status-dialog', undefined, { timeout: 8000 })).toBeInTheDocument();
    go('compare');
    expect(await screen.findByTestId('compare-drawer', undefined, { timeout: 8000 })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    fireEvent.click(screen.getByTestId('topbar-tools-drawer-btn'));
    expect(within(screen.getByTestId('frame-settings')).getByTestId('topbar-daemon-status-btn')).toBeInTheDocument();
  }, 30_000);
});
