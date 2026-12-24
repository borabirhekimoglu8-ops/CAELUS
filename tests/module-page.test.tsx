import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type CaelusLocale } from '../src/i18n';
import { dayToIso, todayIstanbulDay } from '../src/engines/classFleet/certificates';
import { emptySpeedCostReport } from '../src/core/deterministicQuadEngine';
import { keepShipFigures, withOwnFigures } from '../src/domain/fleet/ownShipFigures';
import { localEntityRegistry } from '../src/data/localEntityRegistry';
import type { ModulePageId } from '../src/domain/navigation/workPage';
import { CaelusProvider } from '../src/platform/CaelusContext';
import type { BaseContext } from '../src/platform/types';
import { ChannelsScreen } from '../src/screens/horizon/ChannelsScreen';
import { INITIAL_KNOWLEDGE_SOURCES } from '../src/notebook/knowledgeNotebook';
import { NotebookScreen } from '../src/screens/horizon/NotebookScreen';
import { ReportScreen } from '../src/screens/horizon/ReportScreen';
import { RivalsScreen } from '../src/screens/horizon/RivalsScreen';
import { SafetyScreen } from '../src/screens/horizon/SafetyScreen';
import { ModulePage } from '../src/screens/horizon/ModulePage';
import { resetNavigationState } from '../src/screens/navigation';
import { buildTestContext, TEST_NOW } from './helpers/caelusTestContext';

/** The app before a route and a ship are chosen. */
const nothingChosen = (): BaseContext => ({ ...buildTestContext(), route: null, originPort: null, destinationPort: null, vessel: null, evalBundle: null });

const show = (value: BaseContext, locale: CaelusLocale = 'tr', id: ModulePageId = 'class_fleet') =>
  render(
    <I18nProvider initialLocale={locale}>
      <CaelusProvider value={value}>
        <ModulePage id={id} place={null} onChooseRoute={chooseRoute} onChooseShip={chooseShip} onShipFigures={shipFigures} renderMain={main} onBack={vi.fn()} />
      </CaelusProvider>
    </I18nProvider>,
  );
const chooseRoute = vi.fn();
const chooseShip = vi.fn();
const shipFigures = vi.fn();
const passengers = vi.fn();
const addSource = vi.fn();
const main = (id: string) =>
  id === 'commercial_class' ? <ChannelsScreen society="RINA" scenario="baseline" onSociety={vi.fn()} onScenario={vi.fn()} onPassengers={passengers} />
  : id === 'route_safety' ? <SafetyScreen shock="nominal" onShock={vi.fn()} />
  : id === 'agents_competitors' ? <RivalsScreen onAgents={vi.fn()} />
  : id === 'executive_report' ? <ReportScreen />
  : id === 'notebook' ? <NotebookScreen sources={INITIAL_KNOWLEDGE_SOURCES} onToggleSource={vi.fn()} onAddSource={addSource} />
  : null;
const title = () => screen.getByTestId('work-page-title').textContent;
const open = async (tab: string) => fireEvent.click(await screen.findByTestId(`screen-tab-${tab}`, undefined, { timeout: 5000 }));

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

  it('asks for the ports where a voyage is worked out, instead of taking the first two of the list', async () => {
    show(nothingChosen(), 'tr', 'operations_ports');
    await open('diversion');
    await waitFor(() => expect(title()).toBe('Önce rotanızı seçin'));
    expect(screen.queryByTestId('screen-diversion')).toBeNull();
    fireEvent.click(screen.getByTestId('module-choose-route'));
    expect(chooseRoute).toHaveBeenCalledOnce();
  });

  it.each([
    ['operations_ports', { turnaround: /dakikada yeniden denizde/, schedule: /3 gemi/, pda_fda: /Liman gideri yaklaşık/, diversion: /En uygun liman|Menzilde uygun/, laytime: /USD|yetti/, nmea_bridge: /tutarlı mı/ }],
    ['port_dossier', { dossier: /boş alan|hazır/ }],
    ['suppliers_legal', { quotes: /teklif/i, authorities: /resmî kurum/, desk: /./ }],
    ['emergency_cards', { cards: /./ }],
    ['season_calendar', { heatmap: /ek sefer/i }],
    ['finance_cash', { cashflow: /^Kasanız/, hedge: /^Kur sarsıntısı/, autopsy: /kaç para bıraktı/ }],
    ['fleet_investment', { studio: /en iyisi|kendini ödemiyor/, valuation: /eder$/, shock: /zararla/ }],
    ['commercial_class', { channels: /^Yılda .* net bilet geliri$/, pricing: /kademe|Tek fiyat/, campaign: /^Kampanya/, allotment: /^Koltuk başına en çok|^Kontenjan/, segments: /yolcu/, onboard: /yan gelir$/ }],
    ['route_safety', { safety: /Omurganın altında|emniyet sınırı/, whatif: /^Hat günde|sefer yok/, split: /^Daha iyisi|aynı sonucu/ }],
    ['agents_competitors', { agents: /rakip/, goldenslot: /^En iyi kalkış/ }],
    ['executive_report', { report: /^Hat yılda/, board_pack: /^Kurul paketi/, nato_dataroom: /TRL \d/ }],
    ['notebook', { notebook: /^Ne öğrenmek/ }],
    ['network_strategy', { hub: /aktarmalı|Doğrudan hatlar/, nash: /^Rakip indirirse/ }],
  ] as const)('every screen of %s says its answer', async (id, screens) => {
    show(buildTestContext(), 'tr', id);
    for (const [tab, answer] of Object.entries(screens)) {
      if (Object.keys(screens).length > 1) await open(tab);
      await waitFor(() => expect(screen.getByTestId('module-body')).toHaveAttribute('data-screen', tab));
      await waitFor(() => expect(screen.getByTestId('module-lead').textContent).not.toBe(''));
      expect(title()).toMatch(answer);
    }
  });

  it('gives no verdict on a ship while no sanctions list is loaded', async () => {
    show(buildTestContext(), 'tr', 'suppliers_legal');
    await open('desk');
    expect(await screen.findByText('Taranmadı, liste yüklenmedi')).toBeInTheDocument();
    expect(screen.queryByText('Temiz (CLEAR)')).toBeNull();
  });

  it('asks for the ship before it works out money, and works nothing out while the voyage is being calculated', async () => {
    const ctx = buildTestContext();
    show({ ...ctx, vessel: null }, 'tr', 'fleet_investment');
    await waitFor(() => expect(title()).toBe('Önce geminizi seçin'));
    fireEvent.click(screen.getByTestId('module-choose-ship'));
    expect(chooseShip).toHaveBeenCalledOnce();
    cleanup();
    resetNavigationState();
    const bundle = ctx.evalBundle!;
    show({ ...ctx, evalBundle: { ...bundle, optimization: { ...bundle.optimization, solverStatus: 'PENDING' } } }, 'tr', 'finance_cash');
    await screen.findByTestId('screen-tab-cashflow');
    expect(title()).toBe('Açılıyor');
    expect(screen.queryByTestId('screen-cashflow')).toBeNull();
  });

  it('asks for speed, seats and fuel when no register has them, instead of counting them as zero', async () => {
    const ctx = buildTestContext();
    const bundle = ctx.evalBundle!;
    const ship = { ...ctx.vessel!, fuelBurnKgPerHourAtService: 0 };
    show({ ...ctx, vessel: ship, evalBundle: { ...bundle, optimization: emptySpeedCostReport('UNCONFIGURED_NO_SPEED') } }, 'tr', 'finance_cash');
    await waitFor(() => expect(title()).toBe('Geminizin üç rakamı eksik'));
    expect(screen.queryByTestId('screen-cashflow')).toBeNull();
    expect(screen.getByTestId('ship-figures-save')).toBeDisabled();
    fireEvent.change(screen.getByTestId('ship-figures-fuel'), { target: { value: '900' } });
    fireEvent.click(screen.getByTestId('ship-figures-save'));
    expect(shipFigures).toHaveBeenCalledWith(ship.imo, { speedKnots: ship.serviceSpeedKnots, seats: ship.paxCapacity, fuelKgPerHour: 900 });
    keepShipFigures(ship.imo, { speedKnots: 21, seats: 300, fuelKgPerHour: 900 });
    const own = withOwnFigures(ship);
    expect(own).toMatchObject({ serviceSpeedKnots: 21, paxCapacity: 300, fuelBurnKgPerHourAtService: 900 });
    expect(withOwnFigures(own)).toBe(own);
  });

  it('writes nothing down as having happened on a trip until someone says so', async () => {
    show(buildTestContext(), 'tr', 'finance_cash');
    await open('autopsy');
    await waitFor(() => expect(title()).toBe('Sefer kaç para bıraktı?'));
    const delay = await screen.findByLabelText('Gecikme / bekleme (€)');
    expect(delay).toHaveValue(0);
    fireEvent.change(delay, { target: { value: '500' } });
    await waitFor(() => expect(title()).toBe('Plandan 500 € eksik'));
    expect(screen.getByTestId('module-lead').textContent).toMatch(/−500/);
  });

  it('finds a word in the notebook, says a ready note is not a source, and leaves out what needs a voyage', async () => {
    show(nothingChosen(), 'tr', 'notebook');
    expect(await screen.findByText(/önce rota seçin/)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('notebook-search'), { target: { value: 'katamaran' } });
    await waitFor(() => expect(title()).toMatch(/belgede geçiyor$/));
    expect(screen.getByTestId('notebook-hits').textContent).toContain('kaynağı doğrulanmadı');
    fireEvent.click(screen.getByTestId('notebook-clip'));
    fireEvent.change(screen.getByTestId('notebook-clip-title'), { target: { value: 'Duyuru' } });
    fireEvent.change(screen.getByTestId('notebook-clip-body'), { target: { value: 'Rıhtım kapalı' } });
    fireEvent.click(screen.getByTestId('notebook-clip-save'));
    expect(addSource).toHaveBeenCalledOnce();
  });

  it('works the report out with the price someone wrote', async () => {
    show(buildTestContext(), 'tr', 'executive_report');
    await open('report');
    const price = await screen.findByLabelText('Geminin fiyatı (€)');
    fireEvent.change(price, { target: { value: '5000000' } });
    await waitFor(() => expect(screen.getByTestId('module-lead').textContent).toContain('5.000.000 €'));
    fireEvent.click(screen.getByTestId('report-print'));
    const sheet = document.querySelector('iframe')!;
    expect(sheet.getAttribute('sandbox')).not.toContain('scripts');
    expect(sheet.srcdoc).toContain('<!');
    sheet.remove();
  });

  it('follows the finger along the year and the cash', async () => {
    show(buildTestContext(), 'tr', 'season_calendar');
    const year = await screen.findByTestId('season-picture');
    const before = screen.getByTestId('heat-day').textContent;
    fireEvent.keyDown(year, { key: 'ArrowRight' });
    expect(screen.getByTestId('heat-day').textContent).not.toBe(before);
  });
});
