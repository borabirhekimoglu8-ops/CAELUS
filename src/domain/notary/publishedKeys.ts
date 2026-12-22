import type { NotaryPublicKey } from './seal';

/**
 * Public keys of the CAELUS notary, newest first. The matching private key exists only as the Worker secret
 * CAELUS_NOTARY_SIGNING_KEY (.github/workflows/notary-key.yml creates it).
 *
 * Never remove an entry: seals made with it could no longer be checked. When a key is replaced, set its
 * valid_until_utc; if its private key may have leaked, set compromised. The server seals only with a key
 * that is listed here and still valid.
 */
export const NOTARY_PUBLISHED_KEYS: readonly NotaryPublicKey[] = [];
