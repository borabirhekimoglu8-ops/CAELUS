import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAgencyPrefill } from '../src/domain/marketplace/agencyRequestPrefill';
import { I18nProvider } from '../src/i18n';
import { MarketPage } from '../src/screens/horizon/MarketPage';
import { portCode } from '../src/screens/horizon/PortField';
import { marketAnswer, type MarketFixture } from './e2e/marketFixture';

const PORTS = [
  { unlocode: 'NLRTM', name: 'Rotterdam', country: 'NL', lat: 51.9, lon: 4.5 },
  { unlocode: 'TRIZM', name: 'İzmir', country: 'TR', lat: 38.4, lon: 27.1 },
  { unlocode: 'USABC', name: 'Newport', country: 'US', lat: 41, lon: -71 },
  { unlocode: 'GBNPT', name: 'Newport', country: 'GB', lat: 51.6, lon: -3 },
];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let sent: { method: string; url: string; body: Record<string, unknown> }[];

const show = (fixture: MarketFixture & { down?: boolean; refuses?: string } = {}, unlocode = '') => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (fixture.down) return json({ ok: false }, 503);
    if (init?.method) {
      sent.push({ method: init.method, url, body: JSON.parse(String(init.body)) });
      return fixture.refuses ? json({ ok: false, error: fixture.refuses }, 422) : json({ ok: true });
    }
    if (url === '/data/ports_index.json') return json({ ports: PORTS });
    const answer = marketAnswer(url, fixture);
    return answer ? json(answer) : json({ ok: false }, 404);
  }));
  const onOpenCompany = vi.fn();
  render(<I18nProvider initialLocale="tr"><MarketPage unlocode={unlocode} place={null} onOpenCompany={onOpenCompany} onBack={vi.fn()} /></I18nProvider>);
  return onOpenCompany;
};
const title = () => screen.getByTestId('work-page-title');
const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

beforeEach(() => {
  sent = [];
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a port by name or code', () => {
  it('takes a code, a chosen line or the one port of that name, and nothing else', () => {
    expect(portCode('nlrtm', PORTS)).toBe('NLRTM');
    expect(portCode('Rotterdam (NLRTM)', PORTS)).toBe('NLRTM');
    // A five-letter name reads like a code and is not one.
    expect(portCode('izmir', PORTS)).toBe('TRIZM');
    expect(portCode('Newport', PORTS)).toBeNull();
    expect(portCode('Nowhere', PORTS)).toBeNull();
    expect(portCode('TRMER', [])).toBe('TRMER');
  });
});

describe('port-call market page', () => {
  it('sends the request as written, the times as UTC, and says it is published', async () => {
    show();
    await screen.findByTestId('market-ship');
    fireEvent.focus(screen.getByTestId('market-port'));
    write('market-port', 'Rotterdam');
    write('market-from', '2027-01-04T06:00');
    write('market-to', '2027-01-05T06:00');
    write('market-days', '1.5');
    press('market-service-fresh_water');
    await waitFor(() => expect(document.querySelector('datalist option')).toHaveValue('Rotterdam (NLRTM)'));
    press('marketplace-publish-rfq-btn');
    await waitFor(() => expect(screen.getByTestId('market-outcome')).toHaveTextContent('Talebiniz yayınlandı.'));
    expect(sent).toEqual([{
      method: 'POST', url: '/api/v1/marketplace/requests',
      body: { company_id: 'co_1', ship_id: 'shp_1', unlocode: 'NLRTM', eta_from_utc: '2027-01-04T06:00:00Z', eta_to_utc: '2027-01-05T06:00:00Z', days_alongside: 1.5, cargo_type: null, services: ['husbandry', 'fresh_water'] },
    }]);
  });

  it('sends nothing without a port, and puts a refusal in words', async () => {
    show({ refuses: 'ETA_WINDOW_INVALID' });
    const form = await screen.findByTestId('marketplace-rfq-form');
    await screen.findByTestId('market-ship');
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent('Bu adla bir liman bulamadım');
    expect(sent).toEqual([]);
    write('market-port', 'NLRTM');
    fireEvent.submit(form);
    await waitFor(() => expect(screen.getByTestId('market-outcome')).toHaveTextContent('En geç varış, en erken varıştan önce olamaz.'));
  });

  it('takes over the port and the ship a port page hands to it, and sends nothing by itself', async () => {
    show();
    await screen.findByTestId('market-ship');
    press('market-tab-coverage');
    act(() => void requestAgencyPrefill({ unlocode: 'TRIZM', shipImo: '9074729' }));
    expect(await screen.findByTestId('marketplace-prefill-banner')).toBeInTheDocument();
    expect(screen.getByTestId('market-port')).toHaveValue('TRIZM');
    expect(screen.getByTestId('market-ship')).toHaveValue('shp_1');
    expect(sent).toEqual([]);
  });

  it('shows the offers on a request and accepts one only after it was chosen', async () => {
    show();
    press('market-tab-requests');
    await waitFor(() => expect(title()).toHaveTextContent('Bir açık talebiniz var'));
    expect(screen.getByTestId('marketplace-rfq-rfq_1')).toHaveTextContent('Eksik ya da bilinmeyen belge: Test belgesi');
    press('market-offers-rfq_1');
    const offer = await screen.findByTestId('market-offer-off_1');
    expect(offer).toHaveTextContent('Test Agency');
    expect(offer).toHaveTextContent('11.500,00 EUR');
    expect(within(offer).queryByTestId('market-accept-off_1')).toBeNull();
    press('market-choose-off_1');
    press('market-accept-off_1');
    await waitFor(() => expect(sent).toEqual([{ method: 'POST', url: '/api/v1/marketplace/requests/rfq_1/accept', body: { offer_id: 'off_1' } }]));
  });

  it('gives a median and a count only where something was counted', async () => {
    show({}, 'NLRTM');
    press('market-tab-costs');
    await waitFor(() => expect(title()).toHaveTextContent('NLRTM ortancası 12.000,00 EUR'));
    press('market-tab-coverage');
    await waitFor(() => expect(title()).toHaveTextContent('NLRTM limanında 3 acente'));
    cleanup();
    show({ counted: false }, 'NLRTM');
    press('market-tab-coverage');
    await waitFor(() => expect(title()).toHaveTextContent('NLRTM için sayım yok'));
    expect(screen.getByTestId('market-coverage').querySelector('dl')!.textContent).not.toMatch(/\d/);
    press('market-tab-costs');
    await waitFor(() => expect(title()).toHaveTextContent('Emsal için yeterli veri yok'));
    expect(screen.getByTestId('market-costs').querySelector('dl')!.textContent).not.toMatch(/\d/);
  });

  it('approves a forwarded letter, saves the forwarding and checks the domain', async () => {
    show();
    press('market-tab-mail');
    await waitFor(() => expect(title()).toHaveTextContent('Bir mektup onayınızı bekliyor'));
    press('market-approve-ext_1');
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ url: '/api/v1/inbox/extractions/ext_1/review', body: { decision: 'accept' } }));
    write('market-domains', 'shipping.test, ops.shipping.test');
    fireEvent.click(screen.getByTestId('market-consent'));
    fireEvent.submit(screen.getByTestId('inbox-settings-form'));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({
      method: 'PUT', url: '/api/v1/inbox/settings',
      body: { inbox_slug: 'test-shipping', allowed_sender_domains: ['shipping.test', 'ops.shipping.test'], retain_encrypted_raw: false, consent_anonymised_benchmarks: true },
    }));
    press('inbox-domain-proof-check-shipping.test');
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ url: '/api/v1/inbox/domains/verify', body: { domain: 'shipping.test' } }));
  });

  it('leads to the company account when there is none, and never calls an unread list empty', async () => {
    const onOpenCompany = show({ signedIn: false });
    press('market-tab-requests');
    await waitFor(() => expect(title()).toHaveTextContent('Şirket hesabı gerekiyor'));
    press('market-open-company');
    expect(onOpenCompany).toHaveBeenCalledOnce();
    cleanup();
    show({ down: true });
    press('market-tab-requests');
    await waitFor(() => expect(title()).toHaveTextContent('Kayıtları okuyamadım'));
  });
});
