import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifiedImoVessel } from '../src/data/imoVesselsRegistry';
import { I18nProvider } from '../src/i18n';
import { fetchPorts } from '../src/world/data/ports';
import { VoyageStartPage } from '../src/screens/horizon/VoyageStartPage';
import { LOADING, type PortLive } from '../src/screens/port/usePortLive';
import { loadVoyages } from '../src/voyage/voyageStore';

let live: Partial<PortLive> = {};
vi.mock('../src/screens/port/usePortLive', async (original) => ({ ...(await original<object>()), usePortLive: () => ({ ...LOADING, ...live }) }));

vi.mock('../src/world/data/ports', async (original) => ({ ...(await original<object>()), fetchPorts: vi.fn(async () => []) }));

const vessel = (imo: string, name: string, known: boolean) => ({ imo, name, loaMeters: 121.1, draftMeters: 5.3, hasVerifiedParticulars: known }) as unknown as VerifiedImoVessel;
const FLEET = [vessel('9074729', 'TEST VESSEL', true), vessel('9000003', 'SECOND TEST', false)];

const show = (over: Partial<Parameters<typeof VoyageStartPage>[0]> = {}) => {
  const p = { place: null, fleet: FLEET, ship: null, from: '', to: '', onRoute: vi.fn(), onAddShip: vi.fn(), onMap: vi.fn(), onFollow: vi.fn(), onLog: vi.fn(), onPort: vi.fn(), onBreaks: vi.fn(), onBack: vi.fn(), ...over };
  render(<I18nProvider initialLocale="tr"><VoyageStartPage {...p} /></I18nProvider>);
  return p;
};
const title = () => screen.getByTestId('work-page-title');
const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const toPapers = () => {
  press('voyage-ship-9074729');
  write('voyage-from', 'NLRTM');
  write('voyage-to', 'SGSIN');
  press('voyage-route-next');
  press('voyage-cargo-container');
  write('voyage-amount', '1.200 ton');
  press('voyage-cargo-next');
};

beforeEach(() => {
  live = {};
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('voyage start page', () => {
  it('keeps both ports when the port list arrives after they were typed', async () => {
    // Each field fetches the list for itself, and the first one asked can answer last.
    const arrive: ((ports: []) => void)[] = [];
    vi.mocked(fetchPorts).mockImplementation(() => new Promise((done) => { arrive.push(done); }));
    show();
    press('voyage-ship-9074729');
    fireEvent.focus(screen.getByTestId('voyage-from'));
    write('voyage-from', 'NLRTM');
    fireEvent.focus(screen.getByTestId('voyage-to'));
    write('voyage-to', 'SGSIN');
    await act(async () => arrive[1]!([]));
    await act(async () => arrive[0]!([]));
    vi.mocked(fetchPorts).mockResolvedValue([]);
    expect(screen.getByTestId('voyage-route-next')).toBeEnabled();
  });

  it('walks the five steps and keeps everything that was written with the voyage', async () => {
    live = {
      entry: { authority: { name: 'Test Authority', url: null }, psc: null, required: 1, conditional: 0, documents: [{ id: 'd1', title: { tr: 'Test belgesi', en: 'Test paper' }, basis: 'FAL 1', url: null, status: 'required' }], at: null },
      agents: { agents: [{ id: 'a1', name: 'Test Agency', url: null, verified: true }], authorities: [], verified: 1, at: null },
    };
    const p = show();
    expect(title()).toHaveTextContent('Hangi gemi gidiyor?');
    expect(screen.getByTestId('voyage-ship')).toHaveTextContent('121,1 m, su çekimi 5,3 m');
    expect(screen.getByTestId('voyage-ship')).toHaveTextContent('ölçüleri bilinmiyor');
    expect(screen.getByTestId('voyage-step-papers')).toBeDisabled();
    toPapers();
    expect(title()).toHaveTextContent('Liman 1 belge istiyor');
    expect(screen.getByTestId('voyage-papers')).toHaveTextContent('Test Authority');
    expect(screen.getByTestId('voyage-papers-list')).toHaveTextContent('Test belgesi');
    press('voyage-papers-next');
    press('voyage-agent-a1');
    expect(title()).toHaveTextContent('Sefer hazır');
    press('voyage-save');
    await waitFor(() => expect(title()).toHaveTextContent('Sefer kaydedildi'));
    const [voyage] = loadVoyages(localStorage);
    expect([voyage.originCode, voyage.destCode]).toEqual(['NLRTM', 'SGSIN']);
    expect(voyage.events.at(-1)!.text).toBe('Gemi: TEST VESSEL. Yük: Konteyner, 1.200 ton. Acente: Test Agency.');
    expect(p.onRoute).toHaveBeenCalledWith(expect.objectContaining({ unlocode: 'NLRTM' }), expect.objectContaining({ unlocode: 'SGSIN' }), '9074729');
    expect(localStorage.getItem('caelus:voyage-draft')).toBeNull();
    press('voyage-breaks');
    expect(p.onBreaks).toHaveBeenCalledWith('Planımı ne bozar?');
  });

  it('keeps the draft on the device, and lets a later choice in the app win over it', () => {
    show();
    press('voyage-ship-9000003');
    write('voyage-from', 'NLRTM');
    cleanup();
    show();
    expect(screen.getByTestId('voyage-so-far')).toHaveTextContent('SECOND TEST');
    cleanup();
    show({ ship: FLEET[0] });
    expect(screen.getByTestId('voyage-so-far')).toHaveTextContent('TEST VESSEL');
    press('voyage-step-route');
    expect(screen.getByTestId('voyage-from')).toHaveValue('Rotterdam (Europoort / Maasvlakte) (NLRTM)');
  });

  it('says a list was not read instead of calling it empty, and saves without ship, cargo or agent', async () => {
    live = { entry: null, agents: null };
    show();
    press('voyage-no-ship');
    write('voyage-from', 'NLRTM');
    write('voyage-to', 'NLRTM');
    expect(screen.getByRole('alert')).toHaveTextContent('aynı liman olamaz');
    expect(screen.getByTestId('voyage-route-next')).toBeDisabled();
    write('voyage-to', 'SGSIN');
    press('voyage-route-next');
    press('voyage-cargo-next');
    expect(title()).toHaveTextContent('Belge listesini okuyamadım');
    press('voyage-papers-next');
    expect(screen.getByTestId('voyage-agent')).toHaveTextContent('Acente listesini okuyamadım.');
    press('voyage-no-agent');
    press('voyage-save');
    await waitFor(() => expect(title()).toHaveTextContent('Sefer kaydedildi'));
    expect(loadVoyages(localStorage)[0].events).toHaveLength(1);
  });

  it('adds to the open voyage of the same route, and opens a kept one', async () => {
    const p = show({ from: 'NLRTM', to: 'SGSIN' });
    const save = () => {
      press('voyage-step-agent');
      press('voyage-no-agent');
      press('voyage-save');
    };
    save();
    await waitFor(() => expect(title()).toHaveTextContent('Sefer kaydedildi'));
    press('voyage-again');
    expect(title()).toHaveTextContent('Hangi gemi gidiyor?');
    cleanup();
    show({ ...p });
    save();
    await waitFor(() => expect(screen.getByTestId('voyage-so-far')).toHaveTextContent('açık bir seferi zaten vardı'));
    const all = loadVoyages(localStorage);
    expect(all).toHaveLength(1);
    press(`voyage-reopen-${all[0].id}`);
    await waitFor(() => expect(p.onFollow).toHaveBeenCalledOnce());
  });

  it('refuses a number that is no IMO number', () => {
    show({ fleet: [] });
    write('voyage-imo', '1234568');
    press('voyage-use-imo');
    expect(screen.getByRole('alert')).toHaveTextContent('geçerli bir IMO numarası değil');
    write('voyage-imo', '9074729');
    press('voyage-use-imo');
    expect(title()).toHaveTextContent('Nereden nereye?');
    expect(screen.getByTestId('voyage-so-far')).toHaveTextContent('IMO 9074729');
  });
});
