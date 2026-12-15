/**
 * CAELUS Task 10 (Part B.4) — Per-Company PQC Vault Encryption for Raw Inbound Emails.
 *
 * Uses the exact CAELUS PQC vault primitives (`ML-KEM-768` FIPS 203 + `HKDF-SHA256` +
 * `AES-256-GCM` + `ML-DSA-65` FIPS 204 from `src/domain/compliance/crypto-pqc-vault.ts`).
 *
 * Raw emails are sealed under the company's dedicated ML-KEM-768 public key; by default
 * (`retain_encrypted_raw = 0`) they are purged immediately after extraction.
 */
import {
  fromBase64,
  generateVaultIdentity,
  openRecord,
  publicPart,
  randomBytes,
  sealRecord,
  toBase64,
  type SealedRecord,
  type VaultIdentity,
} from '../../../../src/domain/compliance/crypto-pqc-vault';

const enc = new TextEncoder();
const dec = new TextDecoder();

export interface CompanyVaultKeyMaterial {
  vault_key_id: string;
  vault_kem_pubkey_b64: string;
  vault_dsa_pubkey_b64: string;
  vault_wrapped_secret_json: string;
}

interface WrappedCompanySecretBlob {
  v: 1;
  alg: 'HKDF-SHA256+AES-256-GCM';
  salt_b64: string;
  iv_b64: string;
  ciphertext_b64: string;
}

async function deriveCompanyWrapKey(companyId: string, salt: Uint8Array): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey(
    'raw',
    enc.encode(`CAELUS-COMPANY-INBOX-VAULT-V1:${companyId}`),
    'HKDF',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
      info: enc.encode(`caelus:inbox:company:${companyId}`),
    },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function provisionCompanyVaultKey(companyId: string): Promise<CompanyVaultKeyMaterial> {
  const identity = await generateVaultIdentity();
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const wrapKey = await deriveCompanyWrapKey(companyId, salt);
  const secretPayload = enc.encode(
    JSON.stringify({
      kemSecretKey: toBase64(identity.kemSecretKey),
      dsaSecretKey: toBase64(identity.dsaSecretKey),
    })
  );
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer },
      wrapKey,
      secretPayload
    )
  );
  const wrapped: WrappedCompanySecretBlob = {
    v: 1,
    alg: 'HKDF-SHA256+AES-256-GCM',
    salt_b64: toBase64(salt),
    iv_b64: toBase64(iv),
    ciphertext_b64: toBase64(ct),
  };
  return {
    vault_key_id: identity.keyId,
    vault_kem_pubkey_b64: toBase64(identity.kemPublicKey),
    vault_dsa_pubkey_b64: toBase64(identity.dsaPublicKey),
    vault_wrapped_secret_json: JSON.stringify(wrapped),
  };
}

export async function unwrapCompanyVaultIdentity(
  companyId: string,
  material: CompanyVaultKeyMaterial
): Promise<VaultIdentity> {
  const wrapped = JSON.parse(material.vault_wrapped_secret_json) as WrappedCompanySecretBlob;
  const salt = fromBase64(wrapped.salt_b64);
  const iv = fromBase64(wrapped.iv_b64);
  const ct = fromBase64(wrapped.ciphertext_b64);
  const wrapKey = await deriveCompanyWrapKey(companyId, salt);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer },
    wrapKey,
    ct.buffer.slice(ct.byteOffset, ct.byteOffset + ct.byteLength) as ArrayBuffer
  );
  const parsed = JSON.parse(dec.decode(plain)) as { kemSecretKey: string; dsaSecretKey: string };
  return {
    keyId: material.vault_key_id,
    kemPublicKey: fromBase64(material.vault_kem_pubkey_b64),
    kemSecretKey: fromBase64(parsed.kemSecretKey),
    dsaPublicKey: fromBase64(material.vault_dsa_pubkey_b64),
    dsaSecretKey: fromBase64(parsed.dsaSecretKey),
  };
}

export async function sealCompanyRawEmail(params: {
  companyId: string;
  messageId: string;
  createdAtUtc: string;
  rawMimeBytes: Uint8Array;
  material: CompanyVaultKeyMaterial;
}): Promise<SealedRecord> {
  const identity = await unwrapCompanyVaultIdentity(params.companyId, params.material);
  return sealRecord(
    {
      company_id: params.companyId,
      message_id: params.messageId,
      raw_mime_b64: toBase64(params.rawMimeBytes),
    },
    publicPart(identity),
    identity,
    {
      recordId: params.messageId,
      createdAt: params.createdAtUtc,
    }
  );
}

export async function openCompanyRawEmail(params: {
  companyId: string;
  sealed: SealedRecord;
  material: CompanyVaultKeyMaterial;
}): Promise<{ company_id: string; message_id: string; raw_mime_b64: string }> {
  const identity = await unwrapCompanyVaultIdentity(params.companyId, params.material);
  return openRecord<{ company_id: string; message_id: string; raw_mime_b64: string }>(
    params.sealed,
    identity,
    identity.dsaPublicKey
  );
}
