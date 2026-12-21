import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { PortCallMarketplaceHub } from '../../src/components/marketplace/PortCallMarketplaceHub';
import { matchShipByImo, requestAgencyPrefill } from '../../src/domain/marketplace/agencyRequestPrefill';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Prompt 27 A.10: one-click agency request', () => {
  it('accepts only a UN/LOCODE and drops a ship that is not an IMO number', () => {
    expect(requestAgencyPrefill({ unlocode: 'izm' })).toBe(false);
    expect(requestAgencyPrefill({ unlocode: 'TR-IZM' })).toBe(false);
    expect(matchShipByImo([{ id: 'shp_1', imo: '9074729' }], '9074729')?.id).toBe('shp_1');
    expect(matchShipByImo([{ id: 'shp_1', imo: '9074729' }], null)).toBeNull();
  });

  it('fills the marketplace form with the port and ship, clears the example dates and sends nothing', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') posts.push(url);
      if (url === '/api/v1/auth/me') return json({ ok: true, user: { id: 'usr_1' }, companies: [{ id: 'cmp_1', legal_name: 'Ege', role: 'owner' }] });
      if (url.startsWith('/api/v1/companies/cmp_1/ships')) {
        return json({ ok: true, ships: [{ id: 'shp_a', imo: '9000001', name: 'ALPHA' }, { id: 'shp_b', imo: '9074729', name: 'EGE KARA' }] });
      }
      if (url.startsWith('/api/v1/marketplace/requests')) return json({ ok: true, requests: [] });
      return json({ ok: false }, 404);
    });
    render(
      <I18nProvider initialLocale="en">
        <PortCallMarketplaceHub initialUnlocode="TRMER" />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('marketplace-company-select')).toBeInTheDocument());
    act(() => {
      expect(requestAgencyPrefill({ unlocode: 'tradb', shipImo: '9074729' })).toBe(true);
    });
    await waitFor(() => expect(screen.getByTestId('marketplace-prefill-banner')).toBeInTheDocument());
    const form = await screen.findByTestId('marketplace-rfq-form');
    const inputs = form.querySelectorAll('input[type="text"]');
    expect((inputs[0] as HTMLInputElement).value).toBe('TRADB');
    expect((inputs[1] as HTMLInputElement).value).toBe('');
    expect((inputs[2] as HTMLInputElement).value).toBe('');
    await waitFor(() => expect((form.querySelector('select') as HTMLSelectElement).value).toBe('shp_b'));
    expect(posts).toEqual([]);
  });
});
