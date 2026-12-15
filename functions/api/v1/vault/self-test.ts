import { runVaultSelfTest } from '../../../../src/domain/compliance/vaultSelfTest';
import { jsonResponse, type PagesContext } from '../../_shared';

/**
 * `GET|POST /api/v1/vault/self-test`: runs the vault cryptography self-test on the edge.
 * Each flag reports an operation that ran here; any failure makes `ok` false (fail closed).
 */
export async function onRequest(_context: PagesContext): Promise<Response> {
  const report = await runVaultSelfTest();
  return jsonResponse({ ...report, mode: 'cloudflare_edge' });
}
