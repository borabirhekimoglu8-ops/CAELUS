import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { I18nProvider } from '../../src/i18n';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';
import { AgencySofHub } from '../../src/components/agency/AgencySofHub';
import * as carbonClient from '../../src/data/globalAgencySofClient';

vi.mock('../../src/data/globalAgencySofClient', async () => {
  const actual = await vi.importActual<typeof import('../../src/data/globalAgencySofClient')>(
    '../../src/data/globalAgencySofClient'
  );
  return {
    ...actual,
    queryGlobalAgencies: vi.fn(),
    fetchAgencyScorecard: vi.fn(),
    listBimcoSof: vi.fn(),
    createBimcoSof: vi.fn(),
    exportBimcoSof: vi.fn(),
  };
});

const SAMPLE_SHA = 'a'.repeat(64);
const SAMPLE_SEAL = 'b'.repeat(64);

const MOCK_AGENCY: carbonClient.GlobalAgencyRecord = {
  agency_id: '11111111-1111-4111-8111-111111111111',
  legal_name: 'Rotterdam Europort Maritime Agency B.V.',
  iso_country_code: 'NL',
  headquarters_unlocode: 'NLRTM',
  imo_company_number: null,
  website_url: 'https://europort-agency.example.nl',
  ops_email: 'ops@europort-agency.example.nl',
  ops_phone_24_7: null,
  accreditations: ['FONASBA_QUALITY_STANDARD', 'ISO_9001'],
  port_coverage: [
    {
      unlocode: 'NLRTM',
      services: ['PORT_AGENCY', 'HUSBANDRY', 'BUNKER_COORDINATION'],
      is_branch_office: true,
      local_ops_email: 'rtm@europort-agency.example.nl',
      local_ops_phone_24_7: null,
    },
  ],
  source_url: 'https://fonasba.com/directory/europort',
  verified_at_utc: '2026-05-01T10:00:00Z',
  sha256_provenance: SAMPLE_SHA,
};

const MOCK_SCORECARD: carbonClient.GlobalAgencyScorecard = {
  scorecard_id: '22222222-2222-4222-8222-222222222222',
  agency_id: MOCK_AGENCY.agency_id,
  unlocode: null,
  accreditation_score: 92.5,
  service_breadth_score: 80.0,
  port_network_score: 75.0,
  operational_reliability_score: null,
  composite_score: null,
  methodology_version: 'caelus-carbon-v1',
  calculated_at_utc: '2026-05-01T10:05:00Z',
  source_provenance: [SAMPLE_SHA],
};

const MOCK_SOF: carbonClient.BimcoSofRecord = {
  sof_id: '33333333-3333-4333-8333-333333333333',
  vessel_imo: '9008603',
  unlocode: 'NLRTM',
  agency_id: MOCK_AGENCY.agency_id,
  voyage_number: 'VOY-2026-88',
  berth_or_terminal: 'Berth 4',
  nor_tendered_utc: '2026-05-01T06:00:00Z',
  all_fast_utc: '2026-05-01T08:00:00Z',
  atd_utc: '2026-05-01T11:00:00Z',
  total_turnaround_minutes: 180,
  deductible_delay_minutes: 30,
  net_laytime_minutes: 150,
  created_at_utc: '2026-05-01T11:05:00Z',
  sha256_seal: SAMPLE_SEAL,
  events: [
    {
      event_id: '44444444-4444-4444-8444-444444444444',
      sof_id: '33333333-3333-4333-8333-333333333333',
      event_code: 'OPS_SUSPENDED_WEATHER',
      timestamp_utc: '2026-05-01T09:00:00Z',
      duration_minutes: 30,
      is_deductible: true,
      remarks_i18n_key: null,
      recorded_by: 'Master',
    },
  ],
};

describe('NEON Handover #1 — Global Agency Directory, Scorecard & BIMCO SOF wired to CARBON typed client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
  });

  it('contains zero raw fetch() calls in src/components/agency/** and src/lib/agencySofClient.ts', () => {
    const repoRoot = process.cwd();
    const files = [
      'src/lib/agencySofClient.ts',
      'src/components/agency/AgencySofHub.tsx',
      'src/components/agency/GlobalAgencyDirectoryView.tsx',
      'src/components/agency/AgencyScorecardView.tsx',
      'src/components/agency/BimcoSofTallyView.tsx',
    ];
    for (const rel of files) {
      const content = fs
        .readFileSync(path.join(repoRoot, rel), 'utf-8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(content, `${rel} must not contain raw fetch()`).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it('renders clean empty state with zero fabricated agencies when CARBON vault is empty', async () => {
    vi.mocked(carbonClient.queryGlobalAgencies).mockResolvedValue({
      status: 200,
      etag: '"empty-v1"',
      data: { items: [], next_cursor: null, count: 0 },
    });

    const { container } = render(
      <I18nProvider initialLocale="tr">
        <AgencySofHub />
      </I18nProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('agency-directory-empty')).toBeInTheDocument();
    });
    expect(carbonClient.queryGlobalAgencies).toHaveBeenCalledTimes(1);
    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });

  it('wires directory -> scorecard (strict null -> —) -> BIMCO SOF create & export through globalAgencySofClient', async () => {
    vi.mocked(carbonClient.queryGlobalAgencies).mockResolvedValue({
      status: 200,
      etag: '"ag-v1"',
      data: { items: [MOCK_AGENCY], next_cursor: null, count: 1 },
    });
    vi.mocked(carbonClient.fetchAgencyScorecard).mockResolvedValue(MOCK_SCORECARD);
    vi.mocked(carbonClient.listBimcoSof).mockResolvedValue({ items: [], count: 0 });
    vi.mocked(carbonClient.createBimcoSof).mockResolvedValue(MOCK_SOF);
    vi.mocked(carbonClient.exportBimcoSof).mockResolvedValue({
      contentType: 'text/csv;charset=utf-8',
      body: 'sof_id,vessel_imo\r\n3333,9008603\r\n',
    });

    const { container } = render(
      <I18nProvider initialLocale="en">
        <AgencySofHub initialUnlocode="NLRTM" initialVesselImo="9008603" />
      </I18nProvider>
    );

    // 1. Directory renders verified record & '—' for null fields
    await waitFor(() => {
      expect(screen.getByText('Rotterdam Europort Maritime Agency B.V.')).toBeInTheDocument();
    });
    expect(screen.getAllByText('FONASBA Quality Standard').length).toBeGreaterThanOrEqual(2);

    // 2. Inspect Scorecard -> calls CARBON fetchAgencyScorecard and renders '—' on null axes
    fireEvent.click(screen.getByText('Inspect Scorecard'));
    await waitFor(() => {
      expect(screen.getByTestId('agency-scorecard-view')).toBeInTheDocument();
    });
    expect(carbonClient.fetchAgencyScorecard).toHaveBeenCalledWith(MOCK_AGENCY.agency_id, undefined);
    expect(screen.getByTestId('scorecard-axis-accreditation')).toHaveTextContent('92.5');
    expect(screen.getByTestId('scorecard-axis-reliability')).toHaveTextContent('—');
    expect(screen.getByTestId('scorecard-axis-composite')).toHaveTextContent('—');

    // Switch scope to port NLRTM
    fireEvent.change(screen.getByTestId('scorecard-scope-select'), { target: { value: 'NLRTM' } });
    await waitFor(() => {
      expect(carbonClient.fetchAgencyScorecard).toHaveBeenCalledWith(MOCK_AGENCY.agency_id, 'NLRTM');
    });

    // 3. Switch to BIMCO SOF -> starts empty -> create & seal via createBimcoSof -> export via exportBimcoSof
    fireEvent.click(screen.getByTestId('agency-hub-tab-sof'));
    await waitFor(() => {
      expect(screen.getByTestId('bimco-sof-empty')).toBeInTheDocument();
    });
    expect(carbonClient.listBimcoSof).toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('sof-toggle-create-btn'));
    fireEvent.change(screen.getByTestId('sof-create-voyage'), { target: { value: 'VOY-2026-88' } });
    fireEvent.change(screen.getByTestId('sof-create-berth'), { target: { value: 'Berth 4' } });
    fireEvent.click(screen.getByTestId('sof-submit-create-btn'));

    await waitFor(() => {
      expect(carbonClient.createBimcoSof).toHaveBeenCalledWith(
        expect.objectContaining({
          vessel_imo: '9008603',
          unlocode: 'NLRTM',
          agency_id: MOCK_AGENCY.agency_id,
          voyage_number: 'VOY-2026-88',
          berth_or_terminal: 'Berth 4',
        })
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('sof-sealed-notice')).toBeInTheDocument();
    });

    // Export CSV & JSON via CARBON's exportBimcoSof
    fireEvent.click(screen.getByTestId('sof-export-csv-btn'));
    await waitFor(() => {
      expect(carbonClient.exportBimcoSof).toHaveBeenCalledWith(MOCK_SOF.sof_id, 'csv');
    });

    fireEvent.click(screen.getByTestId('sof-export-json-btn'));
    await waitFor(() => {
      expect(carbonClient.exportBimcoSof).toHaveBeenCalledWith(MOCK_SOF.sof_id, 'json');
    });

    expect(findForbiddenJargon(container.textContent || '')).toEqual([]);
  });
});
