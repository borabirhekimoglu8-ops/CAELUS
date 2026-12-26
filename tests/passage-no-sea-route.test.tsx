import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { I18nProvider } from '../src/i18n';
import type { ComputedSeaRoute } from '../src/routing/maritimeSeaRouter';
import type { RouteState } from '../src/routing/noSeaRoute';
import { PassagePage } from '../src/screens/horizon/PassagePage';
import { resolveRouteWeatherReading } from '../src/world/route/routeWeather';

const show = (routeState: RouteState, route: ComputedSeaRoute | null = null) =>
  render(
    <I18nProvider initialLocale="tr">
      <PassagePage
        place={null}
        origin={getPortByUnlocode('GRSMI')!}
        destination={getPortByUnlocode('GRPIR')!}
        route={route}
        routeState={routeState}
        vessel={null}
        fleet={[]}
        speedKnots={20}
        windOverrideKnots={null}
        weather={resolveRouteWeatherReading({ live: null, windOverrideKnots: null, shockScenario: 'nominal', locale: 'tr' })}
        offlineMode
        onSelectOrigin={vi.fn()}
        onSelectDestination={vi.fn()}
        onPortLimits={vi.fn()}
        onSelectVessel={vi.fn()}
        onChangeSpeed={vi.fn()}
        onChangeWindOverride={vi.fn()}
        onOpenLiveMap={vi.fn()}
        onOpenKahin={vi.fn()}
        onOpenAlternatives={vi.fn()}
        onOpenSafety={vi.fn()}
        onOpenFuel={vi.fn()}
        onOpenLog={vi.fn()}
        onBack={vi.fn()}
      />
    </I18nProvider>
  );

/** A distance or a time anywhere on the page: "219 mil", "219 NM", "11 saat". */
const FIGURE = /\d[\d.,]*\s*(mil|NM|saat)\b/;

describe('the route page without a route over water', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['no-sea-route', 'Bu iki liman arasında deniz yolu bulunamadı'],
    ['failed', 'Rota hesaplanamadı'],
  ] as const)('warns and shows no distance or time: %s', (state, title) => {
    show(state);
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByTestId('passage-lead')).toHaveAttribute('role', 'alert');
    expect(screen.getByTestId('passage-open-live-map')).toBeDisabled();
    expect(screen.queryByTestId('passage-summary-section')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(FIGURE);
  });

  it('says it is still looking, without a figure', () => {
    show('calculating');
    expect(screen.getByText('Deniz yolu hesaplanıyor')).toBeInTheDocument();
    expect(screen.getByTestId('passage-lead')).not.toHaveAttribute('role');
    expect(document.body.textContent ?? '').not.toMatch(FIGURE);
  });
});
