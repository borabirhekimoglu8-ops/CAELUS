/** A made-up company and its team, used only by tests. */
const DETAIL = {
  id: 'cmp_1', legal_name: 'Test Shipping', short_code: null, country_iso2: 'TR', city: null, address: null, home_port_unlocode: 'TRIST', imo_company_number: null, tax_number: null,
  website: null, email: null, phone: null, brand_color: null, accent_color: null, has_logo: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
};
const MINE = { id: 'cmp_1', legal_name: 'Test Shipping', short_code: null, brand_color: null, home_port_unlocode: 'TRIST', role: 'owner', ship_count: 2 };
export const MEMBERS = [
  { user_id: 'usr_1', email: 'owner@shipping.test', display_name: 'Test Owner', role: 'owner', created_at: '2026-01-01T00:00:00Z', ships: [] },
  { user_id: 'usr_2', email: 'fleet@shipping.test', display_name: 'Test Colleague', role: 'fleet_manager', created_at: '2026-01-02T00:00:00Z', ships: [{ id: 'shp_1', name: 'TEST VESSEL', imo: '9074729' }] },
];

/** The body the server would send for a GET, or null for an address the company page does not use. */
export function companyAnswer(path: string, { signedIn = true, member = true, role = 'owner' } = {}): unknown {
  if (path === '/api/v1/auth/me') {
    return signedIn ? { user: { id: 'usr_1', email: 'owner@shipping.test', display_name: 'Test Owner' }, companies: member ? [{ ...MINE, role }] : [] } : { user: null, companies: [] };
  }
  if (path === '/api/v1/companies/cmp_1') return { company: DETAIL, role };
  if (path.endsWith('/members')) return { members: MEMBERS };
  if (path.endsWith('/ships')) {
    return { ships: [{ id: 'shp_1', company_id: 'cmp_1', field_sources: {}, imo: '9074729', name: 'TEST VESSEL', deadweight_t: 5000, flag_iso2: 'TR', status: 'active' }, { id: 'shp_2', company_id: 'cmp_1', field_sources: {}, imo: '9000003', name: 'SECOND TEST', deadweight_t: null, flag_iso2: 'TR', status: 'active' }] };
  }
  if (path.endsWith('/invites')) return { invites: [{ id: 'inv_1', role: 'viewer', note: 'Test guest', expires_at: '2027-01-05T00:00:00Z' }] };
  return null;
}
