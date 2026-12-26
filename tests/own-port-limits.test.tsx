import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { proveMaritimeSafetyRules } from '../src/core/deterministicQuadEngine';
import { getPortByUnlocode, searchMaritimePortsDynamic, type MaritimePort } from '../src/data/portsRegistry';
import { keepPortLimits, takesOwnLimits, withOwnLimits } from '../src/domain/ports/ownPortLimits';
import { yourFigureMark } from '../src/domain/ports/portLimits';
import { setActiveLocale } from '../src/i18n/activeLocale';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { computeMaritimeSeaRouteAsync } from '../src/routing/seaRouteWorkerBridge';
import { PASSAGE_COPY } from '../src/screens/horizon/passageCopy';
import { PortLimitsForm } from '../src/screens/horizon/PortLimitsForm';
import { TEST_HSC_VESSEL } from './fixtures/vesselTestFixtures';

describe('the depth of a port written by the user', () => {
  const known = getPortByUnlocode('GRSMI')!;
  const ship = { ...TEST_HSC_VESSEL, loaMeters: 52, draftMeters: 2.1, serviceSpeedKnots: 28 };
  let volos: MaritimePort;
  const prove = (dest: MaritimePort) =>
    proveMaritimeSafetyRules({
      route: computeMaritimeSeaRoute(known, dest, 28), vessel: ship, waveHeightMeters: 0.2, windSpeedKnots: 5,
      fuelPriceEurPerTon: 800, avgTicketFareEur: 40, expectedLoadFactorPct: 60, shockScenario: 'nominal',
    });

  beforeAll(async () => {
    setActiveLocale('tr');
    volos = (await searchMaritimePortsDynamic('Volos')).find((p) => p.unlocode === 'GRVOL')!;
  });
  beforeEach(() => localStorage.clear());
  afterAll(() => setActiveLocale('en'));

  it('fills a port without a record, and is marked as theirs', () => {
    expect(withOwnLimits(volos)).toBe(volos);
    keepPortLimits('GRVOL', { depthMeters: 9.5, lengthMeters: 180 });
    const own = withOwnLimits(volos)!;
    expect(own).toMatchObject({ maxDepthMeters: 9.5, maxLoaMeters: 180, ownLimits: true, customs24h: null });
    expect(withOwnLimits(own)).toBe(own);
    expect(yourFigureMark(known, own)).toBe(' (sizin değeriniz)');
    expect(yourFigureMark(known, volos)).toBe('');
    keepPortLimits('GRVOL', null);
    expect(withOwnLimits(own)).toMatchObject({ maxDepthMeters: null, maxLoaMeters: null, ownLimits: false });
  });

  it('never replaces a recorded depth, and a slip of the keys is not kept', () => {
    keepPortLimits('GRSMI', { depthMeters: 40, lengthMeters: null });
    expect(takesOwnLimits(known)).toBe(false);
    expect(withOwnLimits(known)).toBe(known);
    keepPortLimits('GRVOL', { depthMeters: 950, lengthMeters: null });
    expect(withOwnLimits(volos)).toBe(volos);
  });

  it('opens the safety calculation, and only the missing figure is named when one is left', async () => {
    keepPortLimits('GRVOL', { depthMeters: 9.5, lengthMeters: null });
    const depthOnly = await prove(withOwnLimits(volos)!);
    expect(depthOnly.status).toBe('BLOCKED_MISSING_DATA');
    expect(depthOnly.executiveSummaryTr).toContain('Volos (boy sınırı)');
    keepPortLimits('GRVOL', { depthMeters: 9.5, lengthMeters: 180 });
    const whole = await prove(withOwnLimits(volos)!);
    expect(whole.status).toBe('OK');
    expect(whole.effectiveUkcMeters).toBeLessThan(9.5);
  });

  it('is not answered from a route kept before the depth was written', async () => {
    const before = await computeMaritimeSeaRouteAsync(known, volos, 20);
    expect(before.minChannelDepthMeters).toBeNull();
    keepPortLimits('GRVOL', { depthMeters: 9.5, lengthMeters: 180 });
    const after = await computeMaritimeSeaRouteAsync(known, withOwnLimits(volos)!, 20);
    expect(after.minChannelDepthMeters).toBe(9.5);
  });

  it('is written, shown as theirs and removed on the route page', () => {
    const copy = PASSAGE_COPY.tr.ownPort;
    const onSave = vi.fn();
    const form = (port: MaritimePort) => <PortLimitsForm port={port} copy={copy} metres={String} onSave={onSave} />;
    const { unmount } = render(form(volos));
    const save = () => screen.getByTestId('port-limits-save-GRVOL') as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByTestId('port-limits-depth-GRVOL'), { target: { value: '950' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByTestId('port-limits-depth-GRVOL'), { target: { value: '9.5' } });
    fireEvent.click(save());
    expect(onSave).toHaveBeenLastCalledWith({ depthMeters: 9.5, lengthMeters: null });
    unmount();
    render(form({ ...volos, maxDepthMeters: 9.5, ownLimits: true }));
    expect(screen.getByTestId('port-limits-own-GRVOL').textContent).toContain('sizin yazdığınız değer');
    fireEvent.click(screen.getByTestId('port-limits-forget-GRVOL'));
    expect(onSave).toHaveBeenLastCalledWith(null);
  });
});
