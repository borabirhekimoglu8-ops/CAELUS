import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { getPortByUnlocode } from '../../src/data/portsRegistry';
import { computeMaritimeSeaRoute } from '../../src/routing/maritimeSeaRouter';
import { RouteAlternativesPanel, type RouteChecker, type RouteComputer } from '../../src/components/routing/RouteAlternativesDrawer';
import type { SafetyProofReport } from '../../src/core/deterministicQuadEngine';
import { TEST_HSC_VESSEL } from '../fixtures/vesselTestFixtures';

afterEach(() => cleanup());

const realCompute: RouteComputer = async (o, d, speed, options) => computeMaritimeSeaRoute(o, d, speed, options);

function report(verdict: 'SAT' | 'UNSAT' | 'UNKNOWN_REJECTED'): SafetyProofReport {
  return {
    status: verdict === 'UNKNOWN_REJECTED' ? 'Z3_SOLVER_FAILED' : 'OK',
    overallSafe: verdict === 'SAT',
    verdictBadgeTr: 'Fully Safe',
    squatMeters: 0,
    effectiveUkcMeters: 0,
    requiredMinUkcMeters: 0,
    maxWaveLimitMeters: 0,
    clauses: verdict === 'UNSAT' ? [{ id: 'ukc', titleTr: 'UKC clause', passed: false, measuredTextTr: '', thresholdTextTr: '' }] : [],
    executiveSummaryTr: verdict === 'UNKNOWN_REJECTED' ? 'solver did not answer' : '',
    z3Verdict: verdict,
  };
}

describe('RouteAlternativesPanel (Prompt 27 A.7)', () => {
  it('asks for ports first', () => {
    render(
      <I18nProvider initialLocale="en">
        <RouteAlternativesPanel origin={null} destination={null} speedKnots={14} vessel={null} />
      </I18nProvider>
    );
    expect(screen.getByTestId('route-alternatives-need-ports')).toBeInTheDocument();
  });

  it('shows the routes but runs no rule check until a wave height is entered', async () => {
    const check = vi.fn<RouteChecker>(async () => report('SAT'));
    render(
      <I18nProvider initialLocale="en">
        <RouteAlternativesPanel
          origin={getPortByUnlocode('NLRTM')!}
          destination={getPortByUnlocode('SGSIN')!}
          speedKnots={15}
          vessel={TEST_HSC_VESSEL}
          compute={realCompute}
          check={check}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('route-alternative-primary')).toBeInTheDocument(), { timeout: 20_000 });
    expect(screen.getByTestId('route-alternative-avoid-suez')).toBeInTheDocument();
    expect(screen.getByTestId('route-alternative-check-primary').textContent).toContain('Not checked');
    expect(check).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('route-alternatives-wave'), { target: { value: '2' } });
    await waitFor(() => expect(screen.getByTestId('route-alternative-check-primary').textContent).toContain('Rules met'));
    expect(check).toHaveBeenCalledWith(expect.anything(), TEST_HSC_VESSEL, 2, 15);
  }, 30_000);

  it('never shows a route as safe without a SAT verdict', async () => {
    const verdicts: Array<'UNSAT' | 'UNKNOWN_REJECTED'> = ['UNSAT', 'UNKNOWN_REJECTED', 'UNKNOWN_REJECTED'];
    let i = 0;
    const check: RouteChecker = async () => report(verdicts[i++] ?? 'UNKNOWN_REJECTED');
    render(
      <I18nProvider initialLocale="en">
        <RouteAlternativesPanel
          origin={getPortByUnlocode('NLRTM')!}
          destination={getPortByUnlocode('SGSIN')!}
          speedKnots={15}
          vessel={TEST_HSC_VESSEL}
          initialWaveHeight="1.5"
          compute={realCompute}
          check={check}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('route-alternative-check-primary').textContent).toContain('Rule broken'), { timeout: 20_000 });
    await waitFor(() => expect(screen.getByTestId('route-alternative-check-avoid-suez').textContent).toContain('Could not be verified'));
    expect(screen.queryByText(/Rules met/)).toBeNull();
  }, 30_000);

  it('runs no rule check and shows no time without the user speed', async () => {
    const check = vi.fn<RouteChecker>(async () => report('SAT'));
    render(
      <I18nProvider initialLocale="en">
        <RouteAlternativesPanel
          origin={getPortByUnlocode('NLRTM')!}
          destination={getPortByUnlocode('SGSIN')!}
          speedKnots={null}
          vessel={TEST_HSC_VESSEL}
          initialWaveHeight="1.5"
          compute={realCompute}
          check={check}
        />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('route-alternative-primary')).toBeInTheDocument(), { timeout: 20_000 });
    expect(screen.getByTestId('route-alternative-primary').textContent).toContain('No speed set');
    expect(check).not.toHaveBeenCalled();
  }, 30_000);

  it('takes the speed in the drawer and then runs the rule check with it', async () => {
    const check = vi.fn<RouteChecker>(async () => report('SAT'));
    render(
      <I18nProvider initialLocale="en">
        <RouteAlternativesPanel
          origin={getPortByUnlocode('NLRTM')!}
          destination={getPortByUnlocode('SGSIN')!}
          speedKnots={null}
          vessel={TEST_HSC_VESSEL}
          initialWaveHeight="1.5"
          compute={realCompute}
          check={check}
        />
      </I18nProvider>
    );
    fireEvent.change(screen.getByTestId('route-alternatives-speed'), { target: { value: '14' } });
    await waitFor(() => expect(check).toHaveBeenCalledWith(expect.anything(), TEST_HSC_VESSEL, 1.5, 14), { timeout: 20_000 });
    expect(screen.getByTestId('route-alternative-primary').textContent).not.toContain('No speed set');
  }, 30_000);
});
