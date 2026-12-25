import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';
import { I18nProvider } from '../src/i18n';
import { MODULE_REGISTRY } from '../src/modules/registry';
import type { VisionModulesContextData } from '../src/modules/types';
import { GAUGE_READERS, GAUGES_COPY } from '../src/screens/horizon/gaugesCopy';
import { GaugesPage } from '../src/screens/horizon/GaugesPage';

const tr = GAUGES_COPY.tr;
const ctx = (over: Partial<VisionModulesContextData> = {}) =>
  ({
    route: null, vessel: null, allVessels: [], evalBundle: null, commercial: null, maintenance: null,
    avgTicketFareEur: 38, expectedLoadFactorPct: 68, fuelPriceEurPerTon: 815, windSpeedKnots: null, waveHeightMeters: null, visibilityNm: null,
    planLocked: false, onTogglePlanLock: vi.fn(), scenarioName: 'Yaz', onChangeScenarioName: vi.fn(), decisionNotes: [], onAddDecisionNote: vi.fn(),
    activeRole: 'executive', onChangeRole: vi.fn(), onOpenVoiceLog: vi.fn(), onShowProvenance: vi.fn(), onNotifySuccess: vi.fn(), calmNotice: null,
    ...over,
  }) as VisionModulesContextData;
const show = (c = ctx(), onChoose = () => {}) =>
  render(<I18nProvider initialLocale="tr"><GaugesPage ctx={c} place={null} onChoose={onChoose} onBack={() => {}} /></I18nProvider>);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the gauges page', () => {
  it('has a question in four languages for each of the fifty modules, and shows each once', () => {
    for (const copy of Object.values(GAUGES_COPY)) for (const r of GAUGE_READERS) expect(new Set(copy.questions[r]).size).toBe(10);
    show();
    const seen = GAUGE_READERS.flatMap((r) => {
      fireEvent.click(screen.getByTestId(`gauges-${r}`));
      expect(screen.getByTestId('work-page-title')).toHaveTextContent(tr.titles[r]);
      return [...document.querySelectorAll('.hp-gauges > li')].map((li) => li.getAttribute('data-module-id'));
    });
    expect(seen).toEqual(MODULE_REGISTRY.map((m) => m.id).filter((id) => /^M\d\d$/.test(id)).sort());
  });

  it('starts at the reader of the role, says how many wait, and leads to the choice', () => {
    const onChoose = vi.fn();
    show(ctx({ activeRole: 'bridge' }), onChoose);
    expect(screen.getByTestId('gauges-captain')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('gauges-count')).toHaveTextContent(/10 sorunun \d+ tanesi veri bekliyor/);
    fireEvent.click(screen.getByTestId('gauges-choose'));
    expect(onChoose).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('gauges-team'));
    expect(screen.getByTestId('gauges-count')).toHaveTextContent(/1 tanesi|Hepsinin/);
  });

  it('keeps what a module can do: its reason, its action and its own field', () => {
    const c = ctx();
    show(c);
    fireEvent.click(screen.getByTestId('gauges-team'));
    const lock = screen.getByTestId('vision-module-M48');
    const row = within(lock).getByRole('button', { name: /Planı kilitle/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByTestId('module-action-M48'));
    expect(c.onTogglePlanLock).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('provenance-btn-M48'));
    expect(c.onShowProvenance).toHaveBeenCalledOnce();
    fireEvent.click(within(screen.getByTestId('vision-module-M41')).getByRole('button', { name: /Hangi senaryo/ }));
    fireEvent.change(screen.getByDisplayValue('Yaz'), { target: { value: 'Kış' } });
    expect(c.onChangeScenarioName).toHaveBeenCalledWith('Kış');
    fireEvent.click(within(screen.getByTestId('vision-module-M47')).getByRole('button', { name: /Hangi rolle/ }));
    expect(screen.getByTestId('gauges-role-executive')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('gauges-role-bridge'));
    expect(c.onChangeRole).toHaveBeenCalledWith('bridge');
  });

  it('preserves print redaction markers and singular/plural grammar across all four locales', () => {
    show();
    const m21 = screen.getByTestId('vision-module-M21');
    expect(m21).toHaveAttribute('data-module-code', 'EXEC-LOAN');
    expect(m21).toHaveAttribute('data-commercial-secret', 'true');
    expect(m21).toHaveClass('caelus-redacted-print');
    expect(GAUGES_COPY.en.waiting(1, 10)).toBe('1 of 10 questions waits for data.');
    expect(GAUGES_COPY.en.waiting(2, 10)).toBe('2 of 10 questions wait for data.');
    expect(GAUGES_COPY.el.waiting(1, 10)).toBe('1 από τις 10 ερωτήσεις περιμένει δεδομένα.');
    expect(GAUGES_COPY.fr.waiting(1, 10)).toBe('1 question sur 10 attend des données.');
    expect(GAUGES_COPY.fr.waiting(9, 10)).toBe('9 questions sur 10 attendent des données.');
  });

  it('opens in the app, and the reason of a gauge shows over it', async () => {
    window.history.replaceState({}, '', '/?flags=horizon_next,-ocean_intro#/work/gauges');
    render(<I18nProvider initialLocale="tr"><App /></I18nProvider>);
    fireEvent.click(await screen.findByTestId('gauges-team', undefined, { timeout: 8000 }));
    fireEvent.click(within(screen.getByTestId('vision-module-M48')).getAllByRole('button')[0]!);
    fireEvent.click(screen.getByTestId('provenance-btn-M48'));
    expect(await screen.findByRole('dialog', undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByTestId('gauges-page')).toBeInTheDocument();
  }, 20000);

  it('opens gauges and gazette directly by default without needing horizon_next', async () => {
    window.history.replaceState({}, '', '/?flags=-ocean_intro#/work/gauges');
    render(<I18nProvider initialLocale="tr"><App /></I18nProvider>);
    expect(await screen.findByTestId('gauges-page', undefined, { timeout: 8000 })).toBeInTheDocument();
    fireEvent.click(await screen.findByTestId('frame-menu-btn', undefined, { timeout: 8000 }));
    fireEvent.click(screen.getByTestId('primary-rail-market_watch'));
    expect(await screen.findByTestId('gazette-page', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByTestId('gauges-page')).toBeNull();
  }, 20000);
});
