/**
 * CAELUS OS — RFC 8785 (JSON Canonicalization Scheme — JCS), RFC 9562 UUIDv7,
 * and `schemas/jcs-provenance.schema.json` Cryptographic Envelope Sealer.
 *
 * Guarantees bit-for-bit identical JCS UTF-8 canonical output and 64-char lowercase
 * hexadecimal SHA-256 digests between TypeScript and Rust (`crates/caelus_daemon/src/jcs.rs`).
 */

import { z } from 'zod';
import { sha256HexSync } from './provenance';

export const JcsProvenanceEnvelopeSchema = z
  .object({
    source_url: z
      .string()
      .min(1)
      .refine(
        (u) =>
          u.startsWith('https://') ||
          u.startsWith('http://') ||
          u.startsWith('caelus://') ||
          u.startsWith('urn:'),
        { message: 'source_url must be a valid URI' }
      ),
    verified_at_utc: z
      .string()
      .min(20)
      .refine((s) => Number.isFinite(Date.parse(s)), {
        message: 'verified_at_utc must be valid RFC 3339 date-time',
      }),
    sha256_provenance: z.string().regex(/^[a-f0-9]{64}$/),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export type JcsProvenanceEnvelope = z.infer<typeof JcsProvenanceEnvelopeSchema>;

function compareUtf16CodeUnits(a: string, b: string): number {
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i++) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca !== cb) return ca - cb;
  }
  return a.length - b.length;
}

function escapeJcsString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 0x22) out += '\\"';
    else if (code === 0x5c) out += '\\\\';
    else if (code === 0x08) out += '\\b';
    else if (code === 0x09) out += '\\t';
    else if (code === 0x0a) out += '\\n';
    else if (code === 0x0c) out += '\\f';
    else if (code === 0x0d) out += '\\r';
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += s[i];
  }
  out += '"';
  return out;
}

/**
 * Serializes any JSON-compatible value strictly according to RFC 8785 (JCS).
 * Throws if `NaN`, `Infinity`, or unsupported non-JSON types are encountered.
 */
export function canonicalizeRfc8785Jcs(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    const num = value as number;
    if (!Number.isFinite(num)) {
      throw new RangeError('RFC 8785 violation: NaN and Infinity are not permitted in JCS.');
    }
    // In ECMAScript, Object.is(num, -0) -> (0).toString() === "0"
    return Object.is(num, -0) ? '0' : num.toString();
  }
  if (t === 'string') {
    return escapeJcsString(value as string);
  }
  if (Array.isArray(value)) {
    const items = value.map((el) => canonicalizeRfc8785Jcs(el === undefined ? null : el));
    return `[${items.join(',')}]`;
  }
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort(compareUtf16CodeUnits);
    const props = keys.map((k) => `${escapeJcsString(k)}:${canonicalizeRfc8785Jcs(obj[k])}`);
    return `{${props.join(',')}}`;
  }
  throw new TypeError(`RFC 8785 violation: Unsupported value type '${t}'.`);
}

/**
 * Computes `{ jcs, sha256Hex }` using RFC 8785 JCS and FIPS 180-4 SHA-256.
 */
export function computeJcsSha256(value: unknown): { jcs: string; sha256Hex: string } {
  const jcs = canonicalizeRfc8785Jcs(value);
  const sha256Hex = sha256HexSync(jcs);
  return { jcs, sha256Hex };
}

/**
 * Seals a payload into a validated `schemas/jcs-provenance.schema.json` envelope.
 */
export function sealJcsProvenanceEnvelope(params: {
  source_url: string;
  verified_at_utc: string;
  payload: Record<string, unknown>;
}): JcsProvenanceEnvelope {
  const { sha256Hex } = computeJcsSha256(params.payload);
  return JcsProvenanceEnvelopeSchema.parse({
    source_url: params.source_url,
    verified_at_utc: params.verified_at_utc,
    sha256_provenance: sha256Hex,
    payload: params.payload,
  });
}

/**
 * Deterministic RFC 9562 UUIDv7 generator matching `crates/caelus_daemon/src/jcs.rs::uuid_v7_deterministic`.
 */
export function generateDeterministicUuidV7(timestampMs: number, seedKey: string): string {
  const hashHex = sha256HexSync(seedKey);
  const hashBytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    hashBytes[i] = parseInt(hashHex.slice(i * 2, i * 2 + 2), 16);
  }

  const ts = BigInt(Math.max(0, Math.trunc(timestampMs))) & 0x0000ffffffffffffn;
  const out = new Uint8Array(16);
  out[0] = Number((ts >> 40n) & 0xffn);
  out[1] = Number((ts >> 32n) & 0xffn);
  out[2] = Number((ts >> 24n) & 0xffn);
  out[3] = Number((ts >> 16n) & 0xffn);
  out[4] = Number((ts >> 8n) & 0xffn);
  out[5] = Number(ts & 0xffn);

  out[6] = 0x70 | (hashBytes[0] & 0x0f);
  out[7] = hashBytes[1];
  out[8] = 0x80 | (hashBytes[2] & 0x3f);
  out.set(hashBytes.subarray(3, 10), 9);

  const hex = Array.from(out)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function isValidUuidString(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
