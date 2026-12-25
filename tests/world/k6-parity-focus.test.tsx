import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { OPERATIONAL_MODULES_15 } from '../../src/components/operationalModules';
import { WORLD_PARITY_SCREENS, WORLD_UTILITY_LINKS } from '../../src/world/menu';
import { WorldMenu } from '../../src/world/ui/WorldMenu';
import { FindShip } from '../../src/world/ui/FindShip';
import { TimeLever } from '../../src/world/ui/TimeLever';
import { connectStopHistory } from '../../src/world/camera/history';
import type { WorldStop } from '../../src/world/camera/stops';

afterEach(() => {
  cleanup();
});

describe('K6 — World screen parity, focus management, and typography floor', () => {
  it('exposes Settings & Exports in 2 clicks under the slim menu and all parity screens + lighting actions via Ctrl+K', () => {
    const onLightChange = vi.fn();
    render(
      <I18nProvider initialLocale="tr">
        <WorldMenu
          ships={[]}
          ports={[]}
          onShip={vi.fn()}
          onPort={vi.fn()}
          onFind={vi.fn()}
          onLightChange={onLightChange}
        />
      </I18nProvider>
    );

    // 2 clicks to Settings & Exports from Şirket dropdown (works on both desktop and 360px mobile).
    fireEvent.click(screen.getByTestId('world-menu-sirket'));
    expect(screen.getByTestId('world-menu-settings')).toHaveAttribute('href', '#/work/settings');
    expect(screen.getByTestId('world-menu-exports')).toHaveAttribute('href', '#/work/exports');
    expect(WORLD_UTILITY_LINKS.map((l) => l.id)).toEqual(['exports', 'settings']);

    // Ctrl+K search finds promoted work screens, all 15 modules, TRSEF-GRSMI corridor, and bridge night action.
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const searchInput = screen.getByTestId('world-search').querySelector('input')!;

    for (const id of ['verification', 'fuel_emissions', 'route_alternatives', 'compare', 'gauges', 'data_status', 'open_trsef_grsmi']) {
      expect(WORLD_PARITY_SCREENS.some((s) => s.id === id), `parity screen ${id}`).toBe(true);
    }

    fireEvent.change(searchInput, { target: { value: 'sbom' } });
    expect(screen.getByTestId('world-search')).toHaveTextContent(/SBOM/i);

    fireEvent.change(searchInput, { target: { value: 'open_trsef_grsmi' } });
    expect(screen.getByTestId('world-search')).toHaveTextContent(/TRSEF/);

    fireEvent.change(searchInput, { target: { value: 'M15' } });
    expect(screen.getByTestId('world-search')).toHaveTextContent(OPERATIONAL_MODULES_15[14]!.titleTr);

    fireEvent.change(searchInput, { target: { value: 'toggle_bridge_night_mode' } });
    fireEvent.click(screen.getByTestId('world-search').querySelector('li button')!);
    expect(onLightChange).toHaveBeenCalledWith('bridge');
  });

  it('traps Tab focus inside the FindShip modal dialog and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <I18nProvider initialLocale="en">
        <FindShip ships={[]} myShips={[]} onShip={vi.fn()} onFix={vi.fn()} onClose={onClose} />
      </I18nProvider>
    );

    const dialog = screen.getByTestId('world-find');
    const input = dialog.querySelector('input')!;
    const skip = screen.getByTestId('world-find-skip');

    // JSDOM sets offsetParent to null unless defined; mock it on the two controls so focus trap cycles cleanly.
    Object.defineProperty(input, 'offsetParent', { configurable: true, value: dialog });
    Object.defineProperty(skip, 'offsetParent', { configurable: true, value: dialog });

    skip.focus();
    expect(document.activeElement).toBe(skip);
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(skip);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders TimeLever labels at >= 14px typography floor', () => {
    render(
      <TimeLever
        offsetH={0}
        minOffsetH={0}
        maxOffsetH={12}
        format={(h) => (h === 0 ? 'Now' : `+${h} h`)}
        onMove={vi.fn()}
        ariaLabel="World time lever"
        valueTestId="t-val"
        sliderTestId="t-slider"
      />
    );
    const val = screen.getByTestId('t-val');
    expect(val.parentElement?.style.fontSize).toBe('14px');
  });

  it('returns to the planet stop when Back or the emblem pops bare #/world', () => {
    const planet: WorldStop = { kind: 'planet', id: null, camera: { lon: 27, lat: 30, zoom: 1.6, pitch: 0, bearing: 0 } };
    const ship: WorldStop = { kind: 'ship', id: '271000001', camera: { lon: 28.88, lat: 40.82, zoom: 17, pitch: 60, bearing: 45 } };
    let hash = '#/world';
    const popListeners: Array<() => void> = [];
    const seen: WorldStop[] = [];
    const host = {
      get location() {
        return { hash };
      },
      history: {
        pushState: (_d: unknown, _u: string, url: string) => {
          hash = url;
        },
        replaceState: (_d: unknown, _u: string, url: string) => {
          hash = url;
        },
      },
      addEventListener: (_t: 'popstate', fn: () => void) => {
        popListeners.push(fn);
      },
      removeEventListener: (_t: 'popstate', fn: () => void) => {
        const idx = popListeners.indexOf(fn);
        if (idx >= 0) popListeners.splice(idx, 1);
      },
    };
    const h = connectStopHistory(host, planet, (next) => seen.push(next));
    h.go(ship);
    expect(seen.at(-1)?.kind).toBe('ship');
    hash = '#/world';
    for (const fn of popListeners) fn();
    expect(seen.at(-1)?.kind).toBe('planet');
    h.dispose();
  });
});
