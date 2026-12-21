import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { ClosureScenarioPanel, type ScenarioRouteComputer } from '../../src/components/routing/ClosureScenarioPanel';

afterEach(() => cleanup());

const realCompute: ScenarioRouteComputer = async (o, d, speed, options) => computeMaritimeSeaRoute(o, d, speed, options);

describe('ClosureScenarioPanel (Prompt 27 B.6 / 24.8)', () => {
  it('renders nothing without both ports', () => {
    const { container } = render(
      <I18nProvider initialLocale="en">
        <ClosureScenarioPanel origin={null} destination={null} speedKnots={14} />
      </I18nProvider>
    );
    expect(container.innerHTML).toBe('');
  });

  it('runs "Suez closed for 2 weeks" on the real router and prices only after the user enters the costs', async () => {
    const compute = vi.fn<ScenarioRouteComputer>(realCompute);
    render(
      <I18nProvider initialLocale="en">
        <ClosureScenarioPanel origin={getPortByUnlocode('NLRTM')!} destination={getPortByUnlocode('SGSIN')!} speedKnots={14} compute={compute} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('closure-scenario-preset-suez')).toBeInTheDocument(), { timeout: 20_000 });
    fireEvent.click(screen.getByTestId('closure-scenario-preset-suez'));
    expect((screen.getByTestId('closure-scenario-input-closureDays') as HTMLInputElement).value).toBe('14');
    expect((screen.getByTestId('closure-scenario-input-speedKnots') as HTMLInputElement).value).toBe('14');
    // Nothing else is filled in for the user.
    expect((screen.getByTestId('closure-scenario-input-dailyRunningCostUsd') as HTMLInputElement).value).toBe('');

    await waitFor(() => expect(screen.getByTestId('closure-scenario-option-reroute')).toBeInTheDocument(), { timeout: 20_000 });
    expect(compute).toHaveBeenCalledWith(expect.anything(), expect.anything(), 14, expect.objectContaining({ blockedPassages: ['suez'] }));
    expect(screen.getByTestId('closure-scenario-option-wait')).toBeInTheDocument();
    expect(screen.getByTestId('closure-scenario-total-wait').textContent).toBe('Total cost: —');
    expect(screen.getByTestId('closure-scenario-delay-wait').textContent).toContain('+14');
    // Days are known, so the faster option is named and the user is told what is missing.
    expect(screen.getByTestId('closure-scenario-better').textContent).toContain('Fill in the missing inputs');

    for (const [key, value] of [
      ['dailyRunningCostUsd', '20000'],
      ['fuelTonsPerSeaDay', '30'],
      ['fuelPriceUsdPerTon', '600'],
      ['passageTollUsd', '400000'],
    ] as const) {
      fireEvent.change(screen.getByTestId(`closure-scenario-input-${key}`), { target: { value } });
    }
    await waitFor(() => expect(screen.getByTestId('closure-scenario-total-reroute').textContent).toMatch(/Total cost: [\d,]+ USD/));
    expect(screen.getByTestId('closure-scenario-total-wait').textContent).toMatch(/Total cost: [\d,]+ USD/);
    expect(screen.getByTestId('closure-scenario-better').textContent).toMatch(/costs [\d,]+ USD less/);
  }, 60_000);

  it('says so when the route uses no passage that can be closed', async () => {
    render(
      <I18nProvider initialLocale="en">
        <ClosureScenarioPanel origin={getPortByUnlocode('GRPIR')!} destination={getPortByUnlocode('GRHER')!} speedKnots={14} compute={realCompute} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('closure-scenario-no-passage')).toBeInTheDocument(), { timeout: 20_000 });
  });
});
