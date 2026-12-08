import { jsonResponse, type PagesContext } from './_shared';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  return jsonResponse({
    status: 'OK',
    runtime: 'cloudflare-pages-edge',
    version: '4.0.0',
    airgap_strict: true,
    pmtiles_ready: true,
    local_daemon_available: false,
    verified_records: 0,
    timestamp_utc: new Date().toISOString(),
  });
}
