import type { NotaryPublicKey } from './seal';

/**
 * Public keys of the CAELUS notary, newest first. The matching private key exists only as the Worker secret
 * CAELUS_NOTARY_SIGNING_KEY (scripts/notary-ensure-key.mjs creates it).
 *
 * Never remove an entry: seals made with it could no longer be checked. When a key is replaced, set its
 * valid_until_utc; if its private key may have leaked, set compromised. The server seals only with a key
 * that is listed here and still valid.
 */
export const NOTARY_PUBLISHED_KEYS: readonly NotaryPublicKey[] = [
  {
    key_id: 'cnk_60907295e2c2263ba3ba5f91',
    public_key_hex: 'b69691151b21284eb545a4daf9bdd0572df433988b1138b3a4fb4a31a56bd70f',
    // End of the production build that created it (main 864a4d1).
    valid_from_utc: '2026-12-22T20:26:29.000Z',
    valid_until_utc: null,
    compromised: false,
  },
];
