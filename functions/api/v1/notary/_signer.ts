/** The notary's signing key: PKCS#8 (base64) in the Worker secret CAELUS_NOTARY_SIGNING_KEY. */
import { notaryKeyId, type NotaryPublicKey } from '../../../../src/domain/notary/seal';
import { bytesToHex } from '../network/_crypto';

export interface NotarySigner {
  key: NotaryPublicKey;
  sign: (message: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;
}

/**
 * null when there is no secret, it is unreadable, or its public half is not published and valid at `nowMs`:
 * a seal nobody can check must not be made.
 */
export async function loadNotarySigner(
  secret: string | undefined,
  published: readonly NotaryPublicKey[],
  nowMs: number
): Promise<NotarySigner | null> {
  if (!secret) return null;
  let privateKey: CryptoKey;
  let publicHex: string;
  try {
    const der = Uint8Array.from(atob(secret.trim()), (c) => c.charCodeAt(0));
    privateKey = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, true, ['sign']);
    const jwk = (await crypto.subtle.exportKey('jwk', privateKey)) as JsonWebKey;
    const x = (jwk.x ?? '').replace(/-/g, '+').replace(/_/g, '/');
    publicHex = bytesToHex(Uint8Array.from(atob(x), (c) => c.charCodeAt(0)));
  } catch {
    // The reason is left out on purpose: an error text could carry part of the secret.
    return null;
  }
  const key = published.find((k) => k.public_key_hex === publicHex && k.key_id === notaryKeyId(publicHex));
  if (!key || key.compromised || nowMs < Date.parse(key.valid_from_utc)) return null;
  if (key.valid_until_utc !== null && nowMs > Date.parse(key.valid_until_utc)) return null;
  return { key, sign: async (m) => new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, m)) };
}
