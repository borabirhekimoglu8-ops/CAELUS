import { jsonResponse, type PagesContext } from '../../_shared';

export async function onRequestGet(_context: PagesContext): Promise<Response> {
  return jsonResponse({
    ok: true,
    mode: 'cloudflare_edge',
    pq_hybrid_default_enabled: true,
    ml_kem_768_fips203: true,
    x25519_hybrid: true,
    ed25519_verified: true,
    kem_library: '@noble/post-quantum ML-KEM-768 + libcrux-ml-kem (FIPS 203)',
    signature_library: 'libcrux-ed25519 (RFC 8032)',
    timestamp_utc: new Date().toISOString(),
  });
}
