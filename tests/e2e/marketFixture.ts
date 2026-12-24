/** Answers of the port-call market for a made-up company, used only by tests. */
const REQUEST = {
  id: 'rfq_1', owner_company_id: 'co_1', vessel_imo: '9074729', vessel_name: 'TEST VESSEL', ship_category: 'cargo', unlocode: 'NLRTM',
  eta_from_utc: '2027-01-04T06:00:00.000Z', eta_to_utc: '2027-01-05T06:00:00.000Z', days_alongside: 2, cargo_type: null, cargo_quantity: null, cargo_unit: null,
  services: ['husbandry'], status: 'open', offer_count: 1,
  flagged_missing_certificates: [{ id: 'c1', title_tr: 'Test belgesi', title_en: 'Test certificate', status: 'missing_required' }],
};
const BENCHMARK = { status: 'ready', label: '', unlocode: 'NLRTM', currency: 'EUR', sample_count: 6, min_samples_required: 5, median_total: 12000, p25_total: 10000, p75_total: 15000, line_medians: { pilotage: 3000 }, anonymised_consented_only: true };
const COMPANY = { id: 'co_1', legal_name: 'Test Shipping', role: 'admin' };

export interface MarketFixture {
  readonly signedIn?: boolean;
  readonly counted?: boolean;
}

/** The body the server would send for a GET, or null for an address the market does not use. */
export function marketAnswer(url: string, { signedIn = true, counted = true }: MarketFixture = {}): unknown {
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  if (path.startsWith('/api/v1/auth/me')) return { ok: true, companies: signedIn ? [COMPANY] : [] };
  if (path.startsWith('/api/v1/marketplace/requests/rfq_1')) {
    return {
      ok: true,
      offers: [{
        id: 'off_1', request_id: 'rfq_1', agent_company_id: 'co_2', agent_entity_id: 'ent_1', agent_entity_name: 'Test Agency', currency: 'EUR', total_amount: 11500,
        valid_until_utc: '2027-01-02T00:00:00.000Z', notes: null, status: 'submitted', lines: [{ line_code: 'pilotage', description: '', amount: 3100, currency: 'EUR' }],
      }],
      port_cost_benchmark: BENCHMARK,
    };
  }
  if (path.startsWith('/api/v1/marketplace/requests')) return { ok: true, requests: signedIn ? [REQUEST] : [] };
  if (path.startsWith('/api/v1/marketplace/port-calls')) return { ok: true, port_calls: [] };
  if (path.startsWith('/api/v1/marketplace/notifications')) return { ok: true, notifications: [] };
  if (path.startsWith('/api/v1/marketplace/benchmarks')) return { ok: true, db_bound: counted, benchmark: counted ? BENCHMARK : { ...BENCHMARK, status: 'insufficient_data', sample_count: 0, median_total: null } };
  if (path.startsWith('/api/v1/marketplace/port-coverage')) {
    const n = (value: number) => (counted ? value : null);
    return {
      ok: true, db_bound: counted, data_available: counted, unlocode: 'NLRTM', country_iso2: 'NL', agents_total: n(3), agents_verified: n(2), agents_claimed: n(1), agents_verified_share_pct: n(67),
      tugs_identified: n(2), pilots_identified: n(1), tugs_and_pilots_verified: n(1), authorities_listed: n(1), authorities_verified: n(1),
      lineup_coverage: counted ? { has_active_feed: false, approved_extractors: 0, pending_proposals: 0 } : null,
      active_owners: n(0), active_offering_agents: n(0), open_rfqs: n(1), awarded_port_calls: n(0), consented_da_samples: n(6), benchmark_min_samples: 5, benchmark_ready: counted || null, fetched_at_utc: '2026-12-24T18:00:00.000Z',
    };
  }
  if (path.startsWith('/api/v1/companies/co_1/ships')) return { ok: true, ships: [{ id: 'shp_1', imo: '9074729', name: 'TEST VESSEL', ship_type: null, gross_tonnage: null }] };
  if (path.startsWith('/api/v1/inbox/settings')) {
    return {
      ok: true,
      settings: {
        company_id: 'co_1', inbox_slug: 'test-shipping', inbox_address: 'test-shipping@in.caelusmaritime.dev', allowed_sender_domains: ['shipping.test'], retain_encrypted_raw: false, consent_anonymised_benchmarks: false,
        vault_key_id: 'k1', daily_neuron_budget: 500, neurons_used_today: 0,
        domain_proofs: [{ domain: 'shipping.test', verified: false, verified_utc: null, last_checked_utc: null, last_check_detail: null, txt_record_names: ['shipping.test', '_caelus-verify.shipping.test'], txt_record_value: 'caelus-verify=0123456789abcdef0123456789abcdef' }],
      },
    };
  }
  if (path.startsWith('/api/v1/inbox/extractions')) {
    return {
      ok: true,
      extractions: [{
        id: 'ext_1', doc_kind: 'NOR', subject: 'Notice of readiness', envelope_from: 'agent@shipping.test', source_snippet: 'NOR tendered 04.01 06:00', confidence: 0.9, status: 'pending', spf_result: 'pass', dkim_result: 'pass',
        raw_encrypted_retained: false, raw_purged_utc: null, applied_evidence_id: null,
        extracted: { vessel_imo: '9074729', vessel_name: 'TEST VESSEL', unlocode: 'NLRTM', port_name: 'Rotterdam', eta_utc: null, nor_tendered_utc: null, all_fast_utc: null, sailed_utc: null, agent_name: null, terminal_name: null, cargo_type: null, currency: null, total_amount: null },
      }],
    };
  }
  return null;
}
