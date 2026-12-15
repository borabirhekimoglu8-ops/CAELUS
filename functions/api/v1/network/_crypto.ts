/**
 * CAELUS Ağı — Passwordless Ed25519 Station Cryptography & Privacy Helpers.
 *
 * Cross-language parity with `crates/caelus_vault` (`libcrux_ed25519`, RFC 8032):
 *  - Station identity is solely an Ed25519 public key (no passwords, no email, private key never leaves host).
 *  - Rejects known 8-torsion / small-order Edwards25519 public keys before WebCrypto verify.
 *  - Rounds public map coordinates to 0.1° unless operator explicitly opted in.
 */

const LOW_ORDER_PUBKEYS_HEX = new Set([
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0100000000000000000000000000000000000000000000000000000000000000',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  '0000000000000000000000000000000000000000000000000000000000000080',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05',
  '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a',
  'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa',
]);

export function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256HexUtf8(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function isValidEd25519PubkeyHex(pubkeyHex: string): boolean {
  const norm = pubkeyHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(norm)) return false;
  return !LOW_ORDER_PUBKEYS_HEX.has(norm);
}

export async function deriveStationId(pubkeyHex: string): Promise<string> {
  const digest = await sha256HexUtf8(pubkeyHex.trim().toLowerCase());
  return `stn_${digest.slice(0, 24)}`;
}

export function buildRegisterSignMessage(pubkeyHex: string, timestampUtc: string): string {
  return `CAELUS-AIS-REGISTER-V1\n${pubkeyHex.trim().toLowerCase()}\n${timestampUtc.trim()}`;
}

export function buildIngestSignMessage(
  stationId: string,
  stationClockUtc: string,
  seq: number,
  sentencesSha256Hex: string
): string {
  return `CAELUS-AIS-INGEST-V1\n${stationId.trim()}\n${stationClockUtc.trim()}\n${seq}\n${sentencesSha256Hex.trim().toLowerCase()}`;
}

export async function verifyEd25519SignatureHex(
  pubkeyHex: string,
  messageUtf8: string,
  signatureHex: string
): Promise<boolean> {
  if (!isValidEd25519PubkeyHex(pubkeyHex)) return false;
  const sigClean = signatureHex.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(sigClean)) return false;
  const pubBytes = hexToBytes(pubkeyHex);
  const sigBytes = hexToBytes(sigClean);
  if (!pubBytes || !sigBytes || pubBytes.length !== 32 || sigBytes.length !== 64) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      pubBytes as unknown as BufferSource,
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const msgBytes = new TextEncoder().encode(messageUtf8);
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      sigBytes as unknown as BufferSource,
      msgBytes as unknown as BufferSource
    );
  } catch {
    return false;
  }
}

export function roundPublicCoord(deg: number): number {
  return Math.round(deg * 10) / 10;
}

export function isTimestampWithinSkew(timestampUtc: string, nowMs: number, maxSkewMs = 300_000): boolean {
  const parsed = Date.parse(timestampUtc);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(nowMs - parsed) <= maxSkewMs;
}
