import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifiedImoVessel } from '../src/data/imoVesselsRegistry';
import { getPortByUnlocode } from '../src/data/portsRegistry';
import { I18nProvider } from '../src/i18n';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import type { RouteComputer } from '../src/components/routing/useRouteAlternatives';
import { ComparePage } from '../src/screens/horizon/ComparePage';
import { FuelPage } from '../src/screens/horizon/FuelPage';
import { RouteOptionsPage } from '../src/screens/horizon/RouteOptionsPage';

const page = (node: ReactNode) => render(<I18nProvider initialLocale="tr">{node}</I18nProvider>);
const title = () => screen.getByTestId('work-page-title').textContent;
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const compute: RouteComputer = async (o, d, speed, options) => computeMaritimeSeaRoute(o, d, speed, options);
const vessel = (imo: string, name: string, loaMeters: number) => ({ imo, name, loaMeters, beamMeters: 20, draftMeters: 5 }) as unknown as VerifiedImoVessel;

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('fuel page', () => {
  it('says nothing before an amount is written, then its carbon, then its grade', () => {
    page(<FuelPage place={null} onBack={vi.fn()} />);
    expect(title()).toBe('Ne kadar yakıt yaktınız?');
    expect(screen.queryByTestId('fuel-result')).toBeNull();
    write('fuel-emissions-tonnes-0', '100');
    expect(title()).toBe('311,4 ton karbon');
    expect(screen.getByTestId('fuel-lead').textContent).toMatch(/eksik: .+, .+/);
    write('fuel-emissions-year', '2026');
    write('fuel-emissions-distance', '3295');
    write('fuel-emissions-ship-type', 'container');
    write('fuel-emissions-capacity', '50000');
    expect(title()).toMatch(/^311,4 ton karbon, not [A-E]$/);
    expect(screen.getByTestId('fuel-grades').querySelectorAll('[aria-current]')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('fuel-emissions-add'));
    write('fuel-emissions-tonnes-1', '10');
    expect(title()).toMatch(/^343,5 ton/);
  });
});

describe('route options page', () => {
  const show = (from: string | null, to: string | null) =>
    page(
      <RouteOptionsPage place={null} origin={from ? getPortByUnlocode(from)! : null} destination={to ? getPortByUnlocode(to)! : null} speedKnots={15} vessel={null} compute={compute} showAlternatives showScenario onChooseRoute={vi.fn()} onBack={vi.fn()} />
    );

  it('asks for the ports first', () => {
    show(null, null);
    expect(screen.getByTestId('route-options-choose')).toBeEnabled();
    expect(screen.queryByTestId('closure-scenario')).toBeNull();
  });

  it('says how much longer the way round is, checks no rule unasked, and weighs waiting against sailing round', async () => {
    show('NLRTM', 'SGSIN');
    await waitFor(() => expect(title()).toMatch(/^En kısa yol [\d.]+ deniz mili$/), { timeout: 20_000 });
    expect(screen.getByTestId('route-options-lead').textContent).toMatch(/kullanılmazsa yol [\d.]+ mil uzar/);
    expect(screen.getByTestId('route-alternative-check-primary').textContent).toBe('Kontrol edilmedi');
    fireEvent.click(await screen.findByTestId('closure-scenario-preset-suez'));
    expect((await screen.findByTestId('closure-scenario-better', undefined, { timeout: 20_000 })).textContent).toMatch(/gün daha kısa/);
    expect(screen.getByTestId('closure-scenario-option-reroute').textContent).toContain('Eksik girdi');
  }, 45_000);
});

describe('compare page', () => {
  it('says which ship is longer, and swaps and clears the sides', () => {
    page(<ComparePage place={null} fleetVessels={[vessel('9000001', 'BİRİNCİ', 120), vessel('9000003', 'İKİNCİ', 145.5)]} activeShipImo={null} onBack={vi.fn()} />);
    expect(screen.getByTestId('compare-empty-state')).toBeInTheDocument();
    write('compare-fleet-select-left', '9000001');
    write('compare-fleet-select-right', '9000003');
    expect(title()).toBe('İKİNCİ 25,5 metre daha uzun');
    expect(screen.getByTestId('compare-cell-flag-left')).toHaveAttribute('data-unknown', 'true');
    fireEvent.click(screen.getByTestId('compare-swap-btn'));
    expect(screen.getByTestId('compare-cell-loa-left').textContent).toContain('145');
    fireEvent.click(screen.getByTestId('compare-clear-ship-left'));
    expect(title()).toBe('Hangi ikisini karşılaştıralım?');
  });

  it('reads two ports by name or code and says when the records could not be read', async () => {
    page(<ComparePage place={null} fleetVessels={[]} activeShipImo={null} onBack={vi.fn()} />);
    fireEvent.click(screen.getByTestId('compare-tab-ports'));
    write('compare-port-input-left', 'NLRTM');
    fireEvent.click(screen.getByTestId('compare-port-load-left'));
    await waitFor(() => expect(screen.getByTestId('compare-table').textContent).toContain('Rotterdam'));
    write('compare-port-input-right', 'x');
    fireEvent.click(screen.getByTestId('compare-port-load-right'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Geçerli 5 karakterli');
  });
});
