/**
 * Vault cryptography self-test, shared by the edge (`POST /api/v1/vault/self-test`) and the browser
 * fallback in `runLiveVaultSelfTest`.
 *
 * Every flag in the report comes from an operation that actually ran in this process:
 *   - Ed25519: sign + verify, and a changed message must NOT verify.
 *   - ML-KEM-768 (FIPS 203, `@noble/post-quantum`): keygen + encapsulate + decapsulate, shared secrets equal.
 *   - X25519: two key pairs, both sides derive the same secret.
 *   - AES-256-GCM: key from HKDF-SHA256 over (ML-KEM secret || X25519 secret), round trip, and a changed
 *     ciphertext must be rejected.
 * A step that throws or is not supported reports `false`, and `ok` is true only when every step passed
 * (fail closed). Nothing is reported as passed without running.
 */
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

export interface VaultSelfTestReport {
  ok: boolean;
  self_test_passed: boolean;
  ml_kem_768_fips203: boolean;
  x25519_hybrid: boolean;
  ed25519_verified: boolean;
  aead_cipher: string;
  aead_verified: boolean;
  mlkem768_pk_bytes: number;
  mlkem768_sk_bytes: number;
  mlkem768_ct_bytes: number;
  x25519_pk_bytes: number;
  ed25519_sig_bytes: number;
  roundtrip_plaintext_match: boolean;
  roundtrip_elapsed_us: number;
  envelope_version: string;
  proof_sha256: string;
  failed_steps: string[];
  tested_at_utc: string;
}

interface KemLike {
  keygen(seed?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  encapsulate(publicKey: Uint8Array, msg?: Uint8Array): { cipherText: Uint8Array; sharedSecret: Uint8Array };
  decapsulate(cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array;
}

export interface VaultSelfTestDeps {
  subtle?: SubtleCrypto;
  kem?: KemLike;
  now?: () => number;
}

export const VAULT_SELF_TEST_ENVELOPE = 'CAELUS_SELFTEST_MLKEM768_X25519_HKDF_AES256GCM_ED25519_V3';

function ab(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function runVaultSelfTest(deps: VaultSelfTestDeps = {}): Promise<VaultSelfTestReport> {
  const subtle = deps.subtle ?? globalThis.crypto?.subtle;
  const kem = deps.kem ?? ml_kem768;
  const now = deps.now ?? (() => Date.now());
  const t0 = now();
  const failed: string[] = [];
  const message = new TextEncoder().encode(`CAELUS_VAULT_SELF_TEST_${t0}`);

  // Ed25519
  let ed25519 = false;
  let sigBytes = 0;
  try {
    if (!subtle) throw new Error('NO_WEBCRYPTO');
    const kp = (await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
    const sig = new Uint8Array(await subtle.sign({ name: 'Ed25519' }, kp.privateKey, ab(message)));
    sigBytes = sig.length;
    const good = await subtle.verify({ name: 'Ed25519' }, kp.publicKey, ab(sig), ab(message));
    const changed = message.slice();
    changed[0] ^= 0x01;
    const bad = await subtle.verify({ name: 'Ed25519' }, kp.publicKey, ab(sig), ab(changed));
    ed25519 = good === true && bad === false && sig.length === 64;
  } catch {
    ed25519 = false;
  }
  if (!ed25519) failed.push('ed25519');

  // ML-KEM-768
  let mlkem = false;
  let pkBytes = 0;
  let skBytes = 0;
  let ctBytes = 0;
  let kemSecret: Uint8Array | null = null;
  let kemCipherText: Uint8Array = new Uint8Array(0);
  try {
    const keys = kem.keygen();
    const { cipherText, sharedSecret } = kem.encapsulate(keys.publicKey);
    const other = kem.decapsulate(cipherText, keys.secretKey);
    pkBytes = keys.publicKey.length;
    skBytes = keys.secretKey.length;
    ctBytes = cipherText.length;
    kemCipherText = cipherText;
    mlkem =
      bytesEqual(sharedSecret, other) &&
      sharedSecret.length === 32 &&
      pkBytes === 1184 &&
      skBytes === 2400 &&
      ctBytes === 1088;
    if (mlkem) kemSecret = sharedSecret;
  } catch {
    mlkem = false;
  }
  if (!mlkem) failed.push('ml_kem_768');

  // X25519
  let x25519 = false;
  let xSecret: Uint8Array | null = null;
  let xPkBytes = 0;
  try {
    if (!subtle) throw new Error('NO_WEBCRYPTO');
    const a = (await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
    const b = (await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
    const ab1 = new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: b.publicKey }, a.privateKey, 256));
    const ba1 = new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: a.publicKey }, b.privateKey, 256));
    xPkBytes = new Uint8Array(await subtle.exportKey('raw', a.publicKey)).length;
    x25519 = ab1.length === 32 && bytesEqual(ab1, ba1);
    if (x25519) xSecret = ab1;
  } catch {
    x25519 = false;
  }
  if (!x25519) failed.push('x25519');

  // HKDF + AES-256-GCM over the hybrid secret
  let aead = false;
  let roundtrip = false;
  let proof = '';
  try {
    if (!subtle || !kemSecret || !xSecret) throw new Error('NO_HYBRID_SECRET');
    const ikm = new Uint8Array(kemSecret.length + xSecret.length);
    ikm.set(kemSecret, 0);
    ikm.set(xSecret, kemSecret.length);
    const base = await subtle.importKey('raw', ab(ikm), 'HKDF', false, ['deriveKey']);
    ikm.fill(0);
    const key = await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: ab(kemCipherText), info: ab(new TextEncoder().encode(VAULT_SELF_TEST_ENVELOPE)) },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    const iv = new Uint8Array(12);
    globalThis.crypto.getRandomValues(iv);
    const aad = new TextEncoder().encode(VAULT_SELF_TEST_ENVELOPE);
    const ct = new Uint8Array(
      await subtle.encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(aad), tagLength: 128 }, key, ab(message))
    );
    const pt = new Uint8Array(
      await subtle.decrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(aad), tagLength: 128 }, key, ab(ct))
    );
    roundtrip = bytesEqual(pt, message);
    const tampered = ct.slice();
    tampered[0] ^= 0x01;
    let tamperRejected = false;
    try {
      await subtle.decrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(aad), tagLength: 128 }, key, ab(tampered));
    } catch {
      tamperRejected = true;
    }
    aead = roundtrip && tamperRejected;
    proof = hex(new Uint8Array(await subtle.digest('SHA-256', ab(ct))));
  } catch {
    aead = false;
  }
  if (!aead) failed.push('aes_256_gcm');

  const ok = failed.length === 0;
  return {
    ok,
    self_test_passed: ok,
    ml_kem_768_fips203: mlkem,
    x25519_hybrid: x25519 && mlkem && aead,
    ed25519_verified: ed25519,
    aead_cipher: 'AES-256-GCM (HKDF-SHA256 over ML-KEM-768 + X25519)',
    aead_verified: aead,
    mlkem768_pk_bytes: pkBytes,
    mlkem768_sk_bytes: skBytes,
    mlkem768_ct_bytes: ctBytes,
    x25519_pk_bytes: xPkBytes,
    ed25519_sig_bytes: sigBytes,
    roundtrip_plaintext_match: roundtrip,
    roundtrip_elapsed_us: Math.max(1, Math.round((now() - t0) * 1000)),
    envelope_version: VAULT_SELF_TEST_ENVELOPE,
    proof_sha256: proof,
    failed_steps: failed,
    tested_at_utc: new Date().toISOString(),
  };
}
