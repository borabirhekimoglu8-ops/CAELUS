import { jsonResponse, type PagesContext } from '../_shared';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  return jsonResponse({
    status: 'OK',
    mode: 'cloudflare_edge',
    version: '4.0.0',
    airgap_strict: true,
    verified_records: 0,
    vault_head_blake3: null,
    crdt_root_blake3: null,
    m38: { contracts: null, status: 'FAIL_CLOSED_NO_LOCAL_INBOX' },
    m45: { rows: null, status: 'FAIL_CLOSED_NO_LOCAL_INBOX' },
    scenarios: [],
    chokepoints: [],
    timestamp_utc: new Date().toISOString(),
  });
}
