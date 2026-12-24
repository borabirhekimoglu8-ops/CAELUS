import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { DEFAULT_CAELUS_FLAGS } from '../src/domain/flags/featureFlags';
import { I18nProvider } from '../src/i18n';
import { SettingsPage } from '../src/screens/horizon/SettingsPage';
import { getLatestVramTelemetry, publishVramTelemetry } from '../src/webgl/vramTelemetryBus';

const start = getLatestVramTelemetry();
const off = () => ({ on: false, toggle: vi.fn() });
const setup = (over: Partial<Parameters<typeof SettingsPage>[0]> = {}) => {
  const p = {
    place: null, light: 'auto' as const, onLight: vi.fn(), theme: 'color' as const, onTheme: vi.fn(),
    access: { colorBlindSafe: false, largeText: false }, onAccess: vi.fn(), persona: 'captain' as const, onPersona: vi.fn(),
    bridgeNight: off(), offline: off(), redaction: off(), board: off(), meter: off(), flags: DEFAULT_CAELUS_FLAGS, onOpen: vi.fn(), onBack: vi.fn(), ...over,
  };
  render(<I18nProvider initialLocale="tr"><SettingsPage {...p} /></I18nProvider>);
  return p;
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  publishVramTelemetry(start);
  window.history.replaceState({}, '', '/');
});

describe('settings page', () => {
  it('does everything the old settings strip did', () => {
    const p = setup();
    const press = (id: string) => fireEvent.click(screen.getByTestId(id));
    press('lighting-mode-night');
    expect(p.onLight).toHaveBeenCalledWith('night');
    press('theme-mode-mono-dark');
    expect(p.onTheme).toHaveBeenCalledWith('mono-dark');
    press('settings-persona-agent');
    expect(p.onPersona).toHaveBeenCalledWith('agent');
    press('settings-large-text-toggle');
    expect(p.onAccess).toHaveBeenLastCalledWith({ colorBlindSafe: false, largeText: true });
    press('settings-colorblind-toggle');
    expect(p.onAccess).toHaveBeenLastCalledWith({ colorBlindSafe: true, largeText: false });
    press('settings-ship-bell-toggle');
    expect(p.onAccess).toHaveBeenLastCalledWith({ colorBlindSafe: false, largeText: false, shipBellSound: true });
    for (const [id, s] of [['settings-bridge-night-btn', p.bridgeNight], ['offline-mode-toggle', p.offline], ['topbar-redaction-btn', p.redaction], ['topbar-board-mode-btn', p.board], ['topbar-forensic-hud-btn', p.meter]] as const) {
      press(id);
      expect(s.toggle, id).toHaveBeenCalledOnce();
    }
    for (const [id, to] of [['settings-field-mode', 'field_mode'], ['settings-gauges', 'gauges'], ['settings-verification', 'verification']] as const) {
      press(id);
      expect(p.onOpen).toHaveBeenLastCalledWith(to);
    }
    press('topbar-daemon-status-btn');
    expect(screen.getByTestId('provenance-popover')).toBeInTheDocument();
  });

  it('keeps the units, the clock and the currency, and changes the language at once', async () => {
    setup();
    const pick = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
    pick('settings-units-select', 'metric');
    pick('settings-timezone-select', 'local');
    pick('settings-currency-select', 'USD');
    expect(screen.getByTestId('settings-units-select')).toHaveValue('metric');
    expect(screen.getByTestId('settings-timezone-select')).toHaveValue('local');
    expect(screen.getByTestId('settings-currency-select')).toHaveValue('USD');
    pick('settings-language-select', 'fr');
    await waitFor(() => expect(screen.getByTestId('work-page-title')).toHaveTextContent('La lumière suit le soleil'));
  });

  it('says a figure nobody measured is unknown', () => {
    setup();
    const facts = screen.getByTestId('settings-diagnostics-section');
    expect(facts).toHaveTextContent('bağlı değil');
    expect(facts).not.toHaveTextContent('MiB');
    expect(facts).not.toHaveTextContent('60');
    expect(screen.queryByText(/Z3/)).toBeNull();
  });

  it('opens from the menu for whoever previews it, and as the old sheet for everyone else', async () => {
    const open = async (address: string) => {
      window.history.replaceState({}, '', address);
      render(<App />);
      fireEvent.click(await screen.findByTestId('frame-menu-btn', undefined, { timeout: 8000 }));
      fireEvent.click(screen.getByTestId('topbar-tools-drawer-btn'));
    };
    await open('/?flags=horizon_next,-ocean_intro');
    fireEvent.click(await screen.findByTestId('lighting-mode-day', undefined, { timeout: 4000 }));
    expect(screen.getByTestId('work-page-title')).toHaveTextContent('Daylight');
    cleanup();
    await open('/?flags=-ocean_intro');
    expect(screen.getByTestId('frame-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('settings-page')).toBeNull();
  }, 20_000);
});
