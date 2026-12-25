/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import {
  BridgeNightModeView,
  type BridgeNightTelemetrySnapshot,
} from '../../src/components/bridge/BridgeNightModeView';
import {
  BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY,
  forwardNativeBridgeTelemetry,
  getNativeWindowState,
  isNativeWindowControlAvailable,
  openNativeBridgeWindow,
  readBridgeAlwaysOnTopPref,
  setNativeAlwaysOnTop,
  setNativeFullscreen,
  writeBridgeAlwaysOnTopPref,
} from '../../src/platform/nativeWindow';

const SAMPLE_TELEMETRY: BridgeNightTelemetrySnapshot = {
  vesselName: 'MV MARMARA STAR',
  vesselImo: '9357597',
  corridorLabel: 'TRIST → GRPIR',
  distanceLabel: '355.0 nm',
  speedLabel: '14.2 kn',
  courseDeg: 214,
  windLabel: '16.0 kn',
  waveLabel: '1.2 m',
  visibilityLabel: '10.0 nm',
  ukcMarginLabel: '4.5 m',
  nextPortLabel: 'Piraeus (GRPIR)',
  clockLabel: '23:10:00',
  clockZoneLabel: 'UTC',
  weatherObservedLabel: '2026-12-25 23:00 UTC',
  weatherSourceLabel: 'Open-Meteo Marine',
  activeAlertCount: 0,
  topAlertHeadline: null,
};

function clearTauriRuntime(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  delete g.__TAURI_INTERNALS__;
  delete g.isTauri;
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.isTauri;
}

function installTauriMock(
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
  label = 'main'
): void {
  const internals = {
    invoke,
    metadata: { currentWindow: { label } },
  };
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
  (globalThis as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = internals;
}

beforeEach(() => {
  window.localStorage.clear();
  clearTauriRuntime();
  window.history.replaceState({}, '', '/');
  document.documentElement.removeAttribute('data-bridge-night');
});

afterEach(() => {
  cleanup();
  clearTauriRuntime();
  window.history.replaceState({}, '', '/');
  document.documentElement.removeAttribute('data-bridge-night');
});

describe('Paket R (C2.1) — BridgeNightModeView native desktop controls', () => {
  it('renders ZERO native pin or native fullscreen controls in browser mode (isNativeDesktop={false})', () => {
    const onToggleAlwaysOnTop = vi.fn();
    const onToggleFullscreen = vi.fn();

    render(
      <I18nProvider initialLocale="en">
        <BridgeNightModeView
          open={true}
          onClose={vi.fn()}
          telemetry={SAMPLE_TELEMETRY}
          isNativeDesktop={false}
          alwaysOnTop={false}
          onToggleAlwaysOnTop={onToggleAlwaysOnTop}
          isFullscreen={false}
          onToggleFullscreen={onToggleFullscreen}
        />
      </I18nProvider>
    );

    const overlay = screen.getByTestId('bridge-night-mode-overlay');
    expect(overlay.getAttribute('data-native-desktop')).toBe('false');
    expect(screen.queryByTestId('bridge-night-always-on-top-btn')).toBeNull();
    expect(document.querySelectorAll('[data-native-control]').length).toBe(0);

    // Web fullscreen button stays in browser mode and never triggers native IPC callback
    const fsBtn = screen.getByTestId('bridge-night-fullscreen-btn');
    expect(fsBtn.getAttribute('data-fullscreen-mode')).toBe('web');
    fireEvent.click(fsBtn);
    expect(onToggleFullscreen).not.toHaveBeenCalled();
    expect(onToggleAlwaysOnTop).not.toHaveBeenCalled();
  });

  it('renders localized Always on top (Üstte tut) and Fullscreen (Tam ekran) controls with 0px radius, >=14px font, >=44px target, and aria-pressed in native desktop mode', () => {
    const onToggleAlwaysOnTop = vi.fn();
    const onToggleFullscreen = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLocale="tr">
        <BridgeNightModeView
          open={true}
          onClose={vi.fn()}
          telemetry={SAMPLE_TELEMETRY}
          isNativeDesktop={true}
          alwaysOnTop={false}
          onToggleAlwaysOnTop={onToggleAlwaysOnTop}
          isFullscreen={false}
          onToggleFullscreen={onToggleFullscreen}
        />
      </I18nProvider>
    );

    const overlay = screen.getByTestId('bridge-night-mode-overlay');
    expect(overlay.getAttribute('data-native-desktop')).toBe('true');

    const pinBtn = screen.getByTestId('bridge-night-always-on-top-btn');
    const fsBtn = screen.getByTestId('bridge-night-fullscreen-btn');

    expect(pinBtn.textContent).toContain('Üstte tut');
    expect(fsBtn.textContent).toContain('Tam ekran');
    expect(pinBtn.getAttribute('aria-pressed')).toBe('false');
    expect(fsBtn.getAttribute('aria-pressed')).toBe('false');
    expect(pinBtn.getAttribute('data-native-control')).toBe('always-on-top');
    expect(fsBtn.getAttribute('data-native-control')).toBe('fullscreen');
    expect(fsBtn.getAttribute('data-fullscreen-mode')).toBe('native');

    for (const btn of [pinBtn, fsBtn]) {
      expect(btn.style.borderRadius).toBe('0px');
      expect(Number.parseFloat(btn.style.fontSize)).toBeGreaterThanOrEqual(14);
      expect(Number.parseFloat(btn.style.minHeight)).toBeGreaterThanOrEqual(44);
      expect(btn.style.color).toBe('rgb(255, 106, 77)');
      expect(btn.style.background).toBe('rgb(6, 0, 0)');
    }

    fireEvent.click(pinBtn);
    expect(onToggleAlwaysOnTop).toHaveBeenCalledWith(true);

    fireEvent.click(fsBtn);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    // Pressed state updates aria-pressed cleanly
    rerender(
      <I18nProvider initialLocale="tr">
        <BridgeNightModeView
          open={true}
          onClose={vi.fn()}
          telemetry={SAMPLE_TELEMETRY}
          isNativeDesktop={true}
          alwaysOnTop={true}
          onToggleAlwaysOnTop={onToggleAlwaysOnTop}
          isFullscreen={true}
          onToggleFullscreen={onToggleFullscreen}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('bridge-night-always-on-top-btn').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('bridge-night-always-on-top-btn').textContent).toContain('Üstte tut: Açık');
    expect(screen.getByTestId('bridge-night-fullscreen-btn').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('bridge-night-fullscreen-btn').textContent).toContain('Tam ekrandan çık');
    expect(screen.getByTestId('bridge-night-mode-overlay').getAttribute('data-fullscreen')).toBe('true');

    // Verify EN / EL / FR localized labels with zero English-only hardcoding
    const expectedByLocale: ReadonlyArray<readonly ['en' | 'el' | 'fr', string, string]> = [
      ['en', 'Always on top', 'Fullscreen'],
      ['el', 'Πάντα στην κορυφή', 'Πλήρης οθόνη'],
      ['fr', 'Toujours au premier plan', 'Plein écran'],
    ];
    for (const [loc, expectedPin, expectedFs] of expectedByLocale) {
      cleanup();
      render(
        <I18nProvider initialLocale={loc}>
          <BridgeNightModeView
            open={true}
            onClose={vi.fn()}
            telemetry={SAMPLE_TELEMETRY}
            isNativeDesktop={true}
            alwaysOnTop={false}
            onToggleAlwaysOnTop={onToggleAlwaysOnTop}
            isFullscreen={false}
            onToggleFullscreen={onToggleFullscreen}
          />
        </I18nProvider>
      );
      expect(screen.getByTestId('bridge-night-always-on-top-btn').textContent).toContain(expectedPin);
      expect(screen.getByTestId('bridge-night-fullscreen-btn').textContent).toContain(expectedFs);
    }
  });

  it('disables native controls cleanly when ?flags=-native_bridge kill-switch is set', () => {
    window.history.replaceState({}, '', '/?flags=-native_bridge');
    const onToggleAlwaysOnTop = vi.fn();
    const onToggleFullscreen = vi.fn();

    render(
      <I18nProvider initialLocale="tr">
        <BridgeNightModeView
          open={true}
          onClose={vi.fn()}
          telemetry={SAMPLE_TELEMETRY}
          isNativeDesktop={true}
          alwaysOnTop={false}
          onToggleAlwaysOnTop={onToggleAlwaysOnTop}
          isFullscreen={false}
          onToggleFullscreen={onToggleFullscreen}
        />
      </I18nProvider>
    );

    expect(screen.getByTestId('bridge-night-mode-overlay').getAttribute('data-native-desktop')).toBe('false');
    expect(screen.queryByTestId('bridge-night-always-on-top-btn')).toBeNull();
    expect(document.querySelectorAll('[data-native-control]').length).toBe(0);

    fireEvent.click(screen.getByTestId('bridge-night-fullscreen-btn'));
    expect(onToggleFullscreen).not.toHaveBeenCalled();
  });
});

describe('Paket R (C2.1) — nativeWindow.ts Tauri IPC wrapper', () => {
  it('returns safe defaults in browser mode without throwing', async () => {
    expect(isNativeWindowControlAvailable()).toBe(false);
    expect(await setNativeAlwaysOnTop(true)).toBe(false);
    expect(await setNativeFullscreen(true)).toBe(false);
    expect(await getNativeWindowState()).toEqual({ alwaysOnTop: false, fullscreen: false });
    expect(await openNativeBridgeWindow(SAMPLE_TELEMETRY)).toBe(false);
    expect(await forwardNativeBridgeTelemetry(SAMPLE_TELEMETRY)).toBe(false);
    expect(window.localStorage.getItem(BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY)).toBeNull();
  });

  it('invokes mocked __TAURI_INTERNALS__.invoke cleanly and persists alwaysOnTop preference', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'plugin:window|is_always_on_top') return true;
      if (cmd === 'plugin:window|is_fullscreen') return false;
      return undefined;
    });
    installTauriMock(invoke, 'main');

    expect(isNativeWindowControlAvailable()).toBe(true);
    expect(await setNativeAlwaysOnTop(true)).toBe(true);
    expect(invoke).toHaveBeenCalledWith('plugin:window|set_always_on_top', {
      label: 'main',
      value: true,
    });
    expect(readBridgeAlwaysOnTopPref()).toBe(true);
    expect(window.localStorage.getItem(BRIDGE_ALWAYS_ON_TOP_STORAGE_KEY)).toBe('true');

    expect(await setNativeFullscreen(true)).toBe(true);
    expect(invoke).toHaveBeenCalledWith('plugin:window|set_fullscreen', {
      label: 'main',
      value: true,
    });

    expect(await getNativeWindowState()).toEqual({ alwaysOnTop: true, fullscreen: false });
    expect(await openNativeBridgeWindow({ vessel: 'MV MARMARA STAR' })).toBe(true);
    expect(invoke).toHaveBeenCalledWith('desktop_open_bridge_window', {
      telemetry: { vessel: 'MV MARMARA STAR' },
    });

    expect(await forwardNativeBridgeTelemetry({ speed: '14.2 kn' })).toBe(true);
    expect(invoke).toHaveBeenCalledWith('desktop_bridge_telemetry', {
      telemetry: { speed: '14.2 kn' },
    });

    writeBridgeAlwaysOnTopPref(false);
    expect(readBridgeAlwaysOnTopPref()).toBe(false);
  });

  it('falls back to desktop_* commands when plugin:window rejects, and never throws on total IPC failure', async () => {
    const fallbackInvoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd.startsWith('plugin:window|')) throw new Error('permission denied');
      if (cmd === 'desktop_set_always_on_top') return Boolean(args?.enabled);
      if (cmd === 'desktop_set_fullscreen') return Boolean(args?.enabled);
      if (cmd === 'desktop_get_always_on_top') return true;
      if (cmd === 'desktop_get_fullscreen') return true;
      throw new Error('command not found');
    });
    installTauriMock(fallbackInvoke);

    expect(await setNativeAlwaysOnTop(true)).toBe(true);
    expect(fallbackInvoke).toHaveBeenCalledWith('desktop_set_always_on_top', { enabled: true });

    expect(await setNativeFullscreen(true)).toBe(true);
    expect(fallbackInvoke).toHaveBeenCalledWith('desktop_set_fullscreen', { enabled: true });

    expect(await getNativeWindowState()).toEqual({ alwaysOnTop: true, fullscreen: true });

    // Total failure across primary and fallback never throws
    installTauriMock(vi.fn(async () => {
      throw new Error('ipc offline');
    }));
    expect(await setNativeAlwaysOnTop(true)).toBe(false);
    expect(await setNativeFullscreen(true)).toBe(false);
    expect(await getNativeWindowState()).toEqual({ alwaysOnTop: false, fullscreen: false });
    expect(await openNativeBridgeWindow()).toBe(false);
    expect(await forwardNativeBridgeTelemetry({})).toBe(false);
  });
});
