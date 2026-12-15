import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../src/i18n';
import { PortCallMarketplaceHub } from '../src/components/marketplace/PortCallMarketplaceHub';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Port-call hub: honest "no data" and DNS domain proof', () => {
  it('shows NO DATA, never 0, when the coverage endpoint has nothing counted', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/v1/marketplace/port-coverage')) {
        return json({
          ok: true,
          db_bound: false,
          data_available: false,
          unlocode: 'TRMER',
          country_iso2: 'TR',
          agents_total: null,
          agents_verified: null,
          agents_claimed: null,
          agents_verified_share_pct: null,
          tugs_identified: null,
          pilots_identified: null,
          tugs_and_pilots_verified: null,
          authorities_listed: null,
          authorities_verified: null,
          lineup_coverage: null,
          active_owners: null,
          active_offering_agents: null,
          open_rfqs: null,
          awarded_port_calls: null,
          consented_da_samples: null,
          benchmark_min_samples: 5,
          benchmark_ready: null,
          fetched_at_utc: '2026-12-15T19:00:00.000Z',
        });
      }
      return json({ ok: false }, 401);
    });
    render(
      <I18nProvider initialLocale="en">
        <PortCallMarketplaceHub initialUnlocode="TRMER" />
      </I18nProvider>
    );
    for (const id of ['agents-verified', 'tugs-pilots', 'authorities', 'lineup', 'active-owners', 'open-rfqs', 'benchmark-samples']) {
      const card = await screen.findByTestId(`coverage-kpi-${id}`);
      await waitFor(() => expect(card).toHaveTextContent('NO DATA'));
      expect(card.textContent).not.toMatch(/\b0\b/);
    }
  });

  it('lists each sender domain with its TXT record and checks it over DNS', async () => {
    let verified = false;
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === '/api/v1/auth/me') {
        return json({ ok: true, companies: [{ id: 'co_1', legal_name: 'Anatolia Ops', role: 'admin' }] });
      }
      if (url.startsWith('/api/v1/inbox/settings')) {
        return json({
          ok: true,
          settings: {
            company_id: 'co_1',
            inbox_slug: 'anatolia',
            inbox_address: 'anatolia@in.caelusmaritime.dev',
            allowed_sender_domains: ['anatolia-ops.test'],
            retain_encrypted_raw: false,
            consent_anonymised_benchmarks: false,
            vault_key_id: 'k1',
            daily_neuron_budget: 500,
            neurons_used_today: 0,
            domain_proofs: [
              {
                domain: 'anatolia-ops.test',
                verified,
                verified_utc: verified ? '2026-12-15T19:01:00.000Z' : null,
                last_checked_utc: verified ? '2026-12-15T19:01:00.000Z' : null,
                last_check_detail: verified ? 'DNS_TXT_VERIFIED:anatolia-ops.test' : null,
                txt_record_names: ['anatolia-ops.test', '_caelus-verify.anatolia-ops.test'],
                txt_record_value: 'caelus-verify=0123456789abcdef0123456789abcdef',
              },
            ],
          },
        });
      }
      if (url === '/api/v1/inbox/domains/verify') {
        verified = true;
        return json({ ok: true, check: { verified: true, detail: 'DNS_TXT_VERIFIED:anatolia-ops.test' } });
      }
      return json({ ok: true, ships: [], extractions: [], requests: [], port_calls: [], notifications: [] });
    });

    render(
      <I18nProvider initialLocale="en">
        <PortCallMarketplaceHub />
      </I18nProvider>
    );
    fireEvent.click(screen.getByTestId('marketplace-tab-inbox'));
    const row = await screen.findByTestId('inbox-domain-proof-anatolia-ops.test');
    expect(row).toHaveAttribute('data-verified', 'false');
    expect(row).toHaveTextContent('caelus-verify=0123456789abcdef0123456789abcdef');
    expect(row).toHaveTextContent('AWAITING RECORD');

    fireEvent.click(screen.getByTestId('inbox-domain-proof-check-anatolia-ops.test'));
    await waitFor(() =>
      expect(screen.getByTestId('inbox-domain-proof-anatolia-ops.test')).toHaveAttribute('data-verified', 'true')
    );
    expect(screen.getByTestId('inbox-domain-proof-anatolia-ops.test')).toHaveTextContent('VERIFIED');
    expect(calls).toContain('POST /api/v1/inbox/domains/verify');
  });
});
