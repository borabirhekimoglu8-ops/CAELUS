/**
 * The seal (prompt 31, 6.4 and 6.5): RFC 8785 canonical JSON, SHA-256, Ed25519.
 *
 * A sealed file is exactly the canonical text of itself, so checking also compares the bytes: a changed
 * space breaks the seal as surely as a changed amount. Checking needs only the file and the published keys;
 * it runs in the browser and sends the file nowhere.
 *
 * The seal proves that the record has not changed since it was sealed. It does not prove a source was right.
 */
import { canonicalizeRfc8785Jcs, computeJcsSha256 } from '../../core/rfc8785Jcs';
import { sha256HexSync } from '../../core/provenance';
import { recheckCalculation } from './record';
import { NOTARY_SEAL_SCHEMA_ID, SealedNotaryFileSchema, type NotaryRecord, type SealedNotaryFile } from './schema';

export interface NotaryPublicKey {
  key_id: string;
  public_key_hex: string;
  valid_from_utc: string;
  /** Set when the key is replaced. Older seals keep verifying. */
  valid_until_utc: string | null;
  /** True when the private key may have leaked: its holder could backdate, so none of its seals is trusted. */
  compromised: boolean;
}

/** A key's id comes from the key itself, so a list cannot pair an id with another key. */
export function notaryKeyId(publicKeyHex: string): string {
  return `cnk_${sha256HexSync(`CAELUS-NOTARY-KEY-V1\n${publicKeyHex}`).slice(0, 24)}`;
}

/** The text that is signed. The time and the key are in it, so neither can be swapped afterwards. */
export function sealMessage(recordSha256: string, sealedAtUtc: string, keyId: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new TextEncoder().encode(`CAELUS-NOTARY-SEAL-V1\n${keyId}\n${sealedAtUtc}\n${recordSha256}`));
}

/** Puts a seal on a record and returns the text of the sealed file. `sign` holds the private key; this does not. */
export async function sealRecord(
  record: NotaryRecord,
  opts: { sealedAtUtc: string; keyId: string; sign: (message: Uint8Array<ArrayBuffer>) => Promise<Uint8Array> }
): Promise<{ text: string; file: SealedNotaryFile }> {
  const record_sha256 = computeJcsSha256(record).sha256Hex;
  const signature = await opts.sign(sealMessage(record_sha256, opts.sealedAtUtc, opts.keyId));
  const file = SealedNotaryFileSchema.parse({
    schema: NOTARY_SEAL_SCHEMA_ID,
    record,
    seal: {
      algorithm: 'Ed25519',
      canonicalization: 'RFC8785',
      record_sha256,
      sealed_at_utc: opts.sealedAtUtc,
      key_id: opts.keyId,
      signature_hex: Array.from(signature, (b) => b.toString(16).padStart(2, '0')).join(''),
    },
  });
  return { text: canonicalizeRfc8785Jcs(file), file };
}

export type SealCheck =
  | { status: 'valid'; file: SealedNotaryFile; key: NotaryPublicKey; calculation: ReturnType<typeof recheckCalculation> }
  | {
      status: 'broken';
      reason:
        | 'NOT_A_SEALED_FILE'
        | 'BYTES_CHANGED'
        | 'RECORD_CHANGED'
        | 'SIGNATURE_WRONG'
        | 'KEY_NOT_PUBLISHED'
        | 'KEY_COMPROMISED'
        | 'KEY_NOT_VALID_THEN';
    }
  /** The browser has no Ed25519. This says nothing about the file. */
  | { status: 'cannot_check'; reason: 'ED25519_NOT_SUPPORTED' };

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => Number.parseInt(h, 16));

/** Checks the bytes of a sealed file against the published keys. */
export async function checkSealedFile(bytes: Uint8Array, keys: readonly NotaryPublicKey[]): Promise<SealCheck> {
  const broken = (reason: Extract<SealCheck, { status: 'broken' }>['reason']): SealCheck => ({ status: 'broken', reason });
  let text: string;
  let raw: unknown;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    raw = JSON.parse(text);
  } catch {
    return broken('NOT_A_SEALED_FILE');
  }
  const parsed = SealedNotaryFileSchema.safeParse(raw);
  if (!parsed.success) return broken('NOT_A_SEALED_FILE');
  const file = parsed.data;
  if (canonicalizeRfc8785Jcs(file) !== text) return broken('BYTES_CHANGED');
  const { seal } = file;
  if (computeJcsSha256(file.record).sha256Hex !== seal.record_sha256) return broken('RECORD_CHANGED');

  const key = keys.find((k) => k.key_id === seal.key_id && notaryKeyId(k.public_key_hex) === k.key_id);
  if (!key) return broken('KEY_NOT_PUBLISHED');
  if (key.compromised) return broken('KEY_COMPROMISED');
  let cryptoKey: CryptoKey;
  try {
    cryptoKey = await crypto.subtle.importKey('raw', hexBytes(key.public_key_hex), { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return { status: 'cannot_check', reason: 'ED25519_NOT_SUPPORTED' };
  }
  const message = sealMessage(seal.record_sha256, seal.sealed_at_utc, seal.key_id);
  if (!(await crypto.subtle.verify('Ed25519', cryptoKey, hexBytes(seal.signature_hex), message))) return broken('SIGNATURE_WRONG');
  const sealedAt = Date.parse(seal.sealed_at_utc);
  if (sealedAt < Date.parse(key.valid_from_utc) || (key.valid_until_utc !== null && sealedAt > Date.parse(key.valid_until_utc))) {
    return broken('KEY_NOT_VALID_THEN');
  }
  return { status: 'valid', file, key, calculation: recheckCalculation(file.record) };
}
