import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../src/data/globalAgencySofClient';
import { I18nProvider } from '../src/i18n';
import { AgentsPage } from '../src/screens/horizon/AgentsPage';

vi.mock('../src/data/globalAgencySofClient', async (original) => ({
  ...(await original<typeof client>()),
  queryGlobalAgencies: vi.fn(),
  fetchAgencyScorecard: vi.fn(),
  listBimcoSof: vi.fn(),
  createBimcoSof: vi.fn(),
}));

const AGENCY = {
  agency_id: 'a1', legal_name: 'Test Agency', iso_country_code: 'NL', headquarters_unlocode: 'NLRTM', imo_company_number: null, website_url: null,
  ops_email: 'ops@example.test', ops_phone_24_7: null, accreditations: ['ISO_9001'], port_coverage: [], source_url: 'https://example.test/a1',
  verified_at_utc: '2026-05-01T10:00:00Z', sha256_provenance: 'a'.repeat(64),
} as unknown as client.GlobalAgencyRecord;

const show = (port: { unlocode: string; name: string } | null = { unlocode: 'NLRTM', name: 'Rotterdam' }) =>
  render(<I18nProvider initialLocale="tr"><AgentsPage place={null} port={port} imo="9074729" onPort={vi.fn()} onBack={vi.fn()} /></I18nProvider>);
const title = () => screen.getByTestId('work-page-title').textContent;
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const press = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  vi.mocked(client.queryGlobalAgencies).mockResolvedValue({ status: 200, etag: null, data: { items: [AGENCY], count: 1, next_cursor: null } } as unknown as Awaited<ReturnType<typeof client.queryGlobalAgencies>>);
  vi.mocked(client.fetchAgencyScorecard).mockResolvedValue({
    scorecard_id: 's1', agency_id: 'a1', unlocode: null, accreditation_score: 92.5, service_breadth_score: 80, port_network_score: null, operational_reliability_score: null,
    composite_score: 82.1, methodology_version: 'v1', calculated_at_utc: '2026-05-01T10:05:00Z', source_provenance: ['b'.repeat(64)],
  } as unknown as client.GlobalAgencyScorecard);
  vi.mocked(client.listBimcoSof).mockResolvedValue({ items: [], count: 0 });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('agents page', () => {
  it('counts the records of the port, leaves out what a register does not hold, and scores the chosen one', async () => {
    show();
    await waitFor(() => expect(title()).toBe('Rotterdam için 1 kayıt'));
    const row = within(screen.getByTestId('agents-list'));
    expect(row.getByText('ops@example.test')).toBeInTheDocument();
    expect(row.queryByText('LEI')).toBeNull();
    press('agents-score');
    await waitFor(() => expect(title()).toBe('Test Agency: 82,1 puan'));
    expect(screen.getByTestId('scorecard-axis-port_network').textContent).toContain('—');
  });

  it('says that the records could not be reached instead of that there are none', async () => {
    vi.mocked(client.queryGlobalAgencies).mockRejectedValue(new TypeError('Failed to fetch'));
    show();
    await waitFor(() => expect(title()).toBe('Kayıtlara ulaşılamadı'));
  });

  it('keeps the times of a statement of facts as they were written, in UTC', async () => {
    vi.mocked(client.createBimcoSof).mockImplementation(async (p) => ({
      ...p, sof_id: 'f1', total_turnaround_minutes: null, deductible_delay_minutes: 0, net_laytime_minutes: null, created_at_utc: '2026-05-01T12:00:00Z', sha256_seal: 'c'.repeat(64),
      events: p.events!.map((e, i) => ({ ...e, event_id: `e${i}` })),
    }) as unknown as client.BimcoSofRecord);
    show();
    press('agents-tab-facts');
    expect(title()).toBe('Limanda ne kadar kaldınız?');
    write('sof-create-allfast', '2026-05-01T08:00');
    write('sof-create-atd', '2026-05-01T11:00');
    press('sof-add-event-btn');
    write('sof-event-0', 'OPS_SUSPENDED_WEATHER');
    write('sof-event-time-0', '2026-05-01T09:00');
    write('sof-event-minutes-0', '30');
    press('sof-event-off-0');
    press('sof-submit-create-btn');
    await waitFor(() => expect(client.createBimcoSof).toHaveBeenCalled());
    expect(vi.mocked(client.createBimcoSof).mock.calls[0]![0]).toMatchObject({ all_fast_utc: '2026-05-01T08:00:00.000Z', atd_utc: '2026-05-01T11:00:00.000Z', events: [{ timestamp_utc: '2026-05-01T09:00:00.000Z', is_deductible: true }] });
    await waitFor(() => expect(title()).toMatch(/^Net starya 2/));
    press('sof-print');
    expect(document.querySelector('iframe')!.srcdoc).toContain('9074729');
    document.querySelector('iframe')!.remove();
  });
});
