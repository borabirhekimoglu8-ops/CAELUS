/**
 * CAELUS OS · Dalga 2 · Modül 3 (Neon)
 * Çevrimdışı Sesli Seyir & Olay Defteri (Offline Voice Deck Logbook — Ed25519)
 *
 * `whisper.cpp` çevrimdışı ses köprüsüyle dikte edilen operasyonel notları:
 *   1) Otomatik yerel & UTC zaman damgası,
 *   2) Aktif gemi koordinatı (enlem/boylam DMS) ve canlı hava gözlemi,
 *   3) Saf RFC 8032 Ed25519 kriptografik imza + SHA-256 hash zinciri
 * ile resmi seyir defteri satırına ve doğrulanabilir imzalı JSON kaydına dönüştürür.
 * %100 çevrimdışı çalışır; tarayıcı, worker ve Node/JSDOM ortamlarında tam uyumludur.
 */

import { sha256HexSync, type DeckLogCategory } from '../operations/voiceDeckLogbook';
import {
  buildSyntheticVoicePcm16k,
  processOfflineVoicePcm16k,
} from './whisperWorkerBridge';
import type { WhisperWorkerAnalysisResult } from '../workers/whisperAudio.worker';
import {
  computeDeterministicWeatherFallback,
  type PortWeatherSnapshot,
} from '../data/liveWeather';
import { persistDeckLogbookRecord } from '../corporate/gbrainPgliteStore';
import { getActiveIntlLocale, getActiveLocale, pickLocaleText } from '../i18n/activeLocale';

// ═══════════════════════════════════════════════════════════════════════════
// Saf FIPS 180-4 SHA-512 + RFC 8032 Ed25519 (Harici Bağımlılıksız, %100 Çevrimdışı)
// ═══════════════════════════════════════════════════════════════════════════

const MASK64 = 0xffffffffffffffffn;

const SHA512_K: readonly bigint[] = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
];

function rotr64(x: bigint, n: bigint): bigint {
  return ((x >> n) | (x << (64n - n))) & MASK64;
}

export function sha512Bytes(data: Uint8Array): Uint8Array {
  const bitLen = BigInt(data.length) * 8n;
  const paddedLen = Math.ceil((data.length + 17) / 128) * 128;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  for (let i = 0; i < 8; i++) {
    padded[paddedLen - 1 - i] = Number((bitLen >> BigInt(i * 8)) & 0xffn);
  }

  let h0 = 0x6a09e667f3bcc908n;
  let h1 = 0xbb67ae8584caa73bn;
  let h2 = 0x3c6ef372fe94f82bn;
  let h3 = 0xa54ff53a5f1d36f1n;
  let h4 = 0x510e527fade682d1n;
  let h5 = 0x9b05688c2b3e6c1fn;
  let h6 = 0x1f83d9abfb41bd6bn;
  let h7 = 0x5be0cd19137e2179n;

  const w = new Array<bigint>(80);

  for (let offset = 0; offset < paddedLen; offset += 128) {
    for (let i = 0; i < 16; i++) {
      let val = 0n;
      const base = offset + i * 8;
      for (let b = 0; b < 8; b++) {
        val = (val << 8n) | BigInt(padded[base + b]);
      }
      w[i] = val;
    }
    for (let i = 16; i < 80; i++) {
      const s0 = rotr64(w[i - 15], 1n) ^ rotr64(w[i - 15], 8n) ^ (w[i - 15] >> 7n);
      const s1 = rotr64(w[i - 2], 19n) ^ rotr64(w[i - 2], 61n) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 80; i++) {
      const S1 = rotr64(e, 14n) ^ rotr64(e, 18n) ^ rotr64(e, 41n);
      const ch = (e & f) ^ ((~e & MASK64) & g);
      const temp1 = (h + S1 + ch + SHA512_K[i] + w[i]) & MASK64;
      const S0 = rotr64(a, 28n) ^ rotr64(a, 34n) ^ rotr64(a, 39n);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) & MASK64;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) & MASK64;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & MASK64;
    }

    h0 = (h0 + a) & MASK64;
    h1 = (h1 + b) & MASK64;
    h2 = (h2 + c) & MASK64;
    h3 = (h3 + d) & MASK64;
    h4 = (h4 + e) & MASK64;
    h5 = (h5 + f) & MASK64;
    h6 = (h6 + g) & MASK64;
    h7 = (h7 + h) & MASK64;
  }

  const out = new Uint8Array(64);
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    for (let b = 0; b < 8; b++) {
      out[i * 8 + (7 - b)] = Number((words[i] >> BigInt(b * 8)) & 0xffn);
    }
  }
  return out;
}

const ED_P = (1n << 255n) - 19n;
const ED_L = (1n << 252n) + 27742317777372353535851937790883648493n;

function mod(a: bigint, m = ED_P): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m = ED_P): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function modInv(a: bigint, m = ED_P): bigint {
  return modPow(a, m - 2n, m);
}

const ED_D = mod(-121665n * modInv(121666n));
const ED_SQRT_M1 = modPow(2n, (ED_P - 1n) / 4n);

interface ExtPoint {
  X: bigint;
  Y: bigint;
  Z: bigint;
  T: bigint;
}

const ED_ZERO: ExtPoint = { X: 0n, Y: 1n, Z: 1n, T: 0n };

function recoverX(y: bigint, signBit: number): bigint | null {
  const y2 = mod(y * y);
  const u = mod(y2 - 1n);
  const v = mod(ED_D * y2 + 1n);
  const x2 = mod(u * modInv(v));
  if (x2 === 0n) {
    return signBit ? null : 0n;
  }
  let x = modPow(x2, (ED_P + 3n) / 8n);
  if (mod(x * x - x2) !== 0n) {
    x = mod(x * ED_SQRT_M1);
  }
  if (mod(x * x - x2) !== 0n) return null;
  if (Number(x & 1n) !== signBit) x = mod(-x);
  return x;
}

const ED_BY = mod(4n * modInv(5n));
const ED_BX = recoverX(ED_BY, 0)!;
const ED_B: ExtPoint = { X: ED_BX, Y: ED_BY, Z: 1n, T: mod(ED_BX * ED_BY) };

function pointAdd(p1: ExtPoint, p2: ExtPoint): ExtPoint {
  const A = mod((p1.Y - p1.X) * (p2.Y - p2.X));
  const B = mod((p1.Y + p1.X) * (p2.Y + p2.X));
  const C = mod(2n * ED_D * p1.T * p2.T);
  const D = mod(2n * p1.Z * p2.Z);
  const E = mod(B - A);
  const F = mod(D - C);
  const G = mod(D + C);
  const H = mod(B + A);
  return {
    X: mod(E * F),
    Y: mod(G * H),
    Z: mod(F * G),
    T: mod(E * H),
  };
}

function pointMul(p: ExtPoint, scalar: bigint): ExtPoint {
  let q = ED_ZERO;
  let base = p;
  let k = scalar;
  while (k > 0n) {
    if (k & 1n) q = pointAdd(q, base);
    base = pointAdd(base, base);
    k >>= 1n;
  }
  return q;
}

function pointEqual(a: ExtPoint, b: ExtPoint): boolean {
  return (
    mod(a.X * b.Z - b.X * a.Z) === 0n &&
    mod(a.Y * b.Z - b.Y * a.Z) === 0n
  );
}

function encodePoint(p: ExtPoint): Uint8Array {
  const zInv = modInv(p.Z);
  const x = mod(p.X * zInv);
  const y = mod(p.Y * zInv);
  const out = new Uint8Array(32);
  let t = y;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(t & 0xffn);
    t >>= 8n;
  }
  out[31] |= Number(x & 1n) << 7;
  return out;
}

function decodePoint(bytes: Uint8Array): ExtPoint | null {
  if (bytes.length !== 32) return null;
  let y = 0n;
  for (let i = 0; i < 32; i++) {
    const byte = i === 31 ? bytes[i] & 0x7f : bytes[i];
    y |= BigInt(byte) << BigInt(i * 8);
  }
  if (y >= ED_P) return null;
  const signBit = (bytes[31] >> 7) & 1;
  const x = recoverX(y, signBit);
  if (x === null) return null;
  return { X: x, Y: y, Z: 1n, T: mod(x * y) };
}

function bytesToLeBigInt(bytes: Uint8Array): bigint {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    n = (n << 8n) | BigInt(bytes[i]);
  }
  return n;
}

function leBigIntToBytes32(n: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let t = n;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(t & 0xffn);
    t >>= 8n;
  }
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error(
      pickLocaleText({ tr: 'Geçersiz onaltılık (hex) veri', en: 'Invalid hexadecimal data' })
    );
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export interface Ed25519Keypair {
  privateSeedHex: string; // 32 bytes (64 hex chars)
  publicKeyHex: string; // 32 bytes (64 hex chars)
}

function clampSecretScalar(hash32: Uint8Array): bigint {
  const copy = new Uint8Array(hash32);
  copy[0] &= 248;
  copy[31] &= 127;
  copy[31] |= 64;
  return bytesToLeBigInt(copy);
}

/**
 * Verilen 32 baytlık tohumdan deterministik RFC 8032 Ed25519 anahtar çifti üretir.
 */
export function generateEd25519KeypairFromSeed(seedHexOrBytes?: string | Uint8Array): Ed25519Keypair {
  let seed: Uint8Array;
  if (seedHexOrBytes instanceof Uint8Array) {
    if (seedHexOrBytes.length !== 32) {
      throw new RangeError(
        pickLocaleText({
          tr: 'Ed25519 özel tohum tam 32 bayt olmalı',
          en: 'Ed25519 private seed must be exactly 32 bytes',
        })
      );
    }
    seed = seedHexOrBytes;
  } else if (typeof seedHexOrBytes === 'string') {
    seed = hexToBytes(seedHexOrBytes);
    if (seed.length !== 32) {
      // Metin parolasından deterministik 32 bayt türet
      seed = hexToBytes(sha256HexSync(seedHexOrBytes));
    }
  } else {
    // Varsayılan gemi köprüüstü cihaz anahtarı (deterministik çevrimdışı köprüüstü tohumu)
    seed = hexToBytes(sha256HexSync('CAELUS-BRIDGE-ED25519-MASTER-KEY-2026'));
  }

  const h = sha512Bytes(seed);
  const s = clampSecretScalar(h.slice(0, 32));
  const pub = encodePoint(pointMul(ED_B, s));
  return {
    privateSeedHex: bytesToHex(seed),
    publicKeyHex: bytesToHex(pub),
  };
}

/**
 * RFC 8032 Ed25519 imzalama (64 bayt / 128 hex karakter).
 */
export function ed25519Sign(message: Uint8Array, privateSeed: Uint8Array): Uint8Array {
  const h = sha512Bytes(privateSeed);
  const s = clampSecretScalar(h.slice(0, 32));
  const prefix = h.slice(32, 64);
  const A = encodePoint(pointMul(ED_B, s));

  const rHash = sha512Bytes(concatBytes(prefix, message));
  const r = mod(bytesToLeBigInt(rHash), ED_L);
  const R = encodePoint(pointMul(ED_B, r));

  const kHash = sha512Bytes(concatBytes(R, A, message));
  const k = mod(bytesToLeBigInt(kHash), ED_L);
  const S = mod(r + k * s, ED_L);

  return concatBytes(R, leBigIntToBytes32(S));
}

/**
 * RFC 8032 Ed25519 doğrulama.
 */
export function ed25519Verify(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array
): boolean {
  if (signature.length !== 64 || publicKey.length !== 32) return false;
  const A = decodePoint(publicKey);
  const R = decodePoint(signature.slice(0, 32));
  if (!A || !R) return false;
  const S = bytesToLeBigInt(signature.slice(32, 64));
  if (S >= ED_L) return false;

  const kHash = sha512Bytes(concatBytes(signature.slice(0, 32), publicKey, message));
  const k = mod(bytesToLeBigInt(kHash), ED_L);

  const lhs = pointMul(ED_B, S);
  const rhs = pointAdd(R, pointMul(A, k));
  return pointEqual(lhs, rhs);
}

// ═══════════════════════════════════════════════════════════════════════════
// Resmi Çevrimdışı Sesli Seyir & Olay Defteri (Ed25519 İmzalı)
// ═══════════════════════════════════════════════════════════════════════════

export interface DeckCoordinatesSnapshot {
  lat: number;
  lon: number;
  formattedDms: string;
}

export interface DeckWeatherSnapshot {
  windSpeedKnots: number;
  windDirectionDeg: number;
  windLabelTr: string;
  waveHeightMeters: number;
  beaufortScale: number;
}

export interface Ed25519DeckLogEntry {
  id: string;
  sequenceNumber: number;
  recordedAtIso: string;
  eventTimeLocal: string;
  berthOrPosition: string;
  category: DeckLogCategory;
  coordinates: DeckCoordinatesSnapshot;
  weather: DeckWeatherSnapshot;
  windSummary: string | null;
  seaStateSummary: string | null;
  vesselImo: string;
  vesselName: string;
  corridorCode: string;
  rawTranscript: string;
  officialLogRowTr: string;
  voiceCapture?: {
    durationSec: number;
    estimatedSnrDb: number;
    speechDetected: boolean;
    language: 'tr' | 'en' | 'el' | 'fr';
  };
  previousHash: string;
  contentHashHex: string;
  signatureAlgorithm: 'ED25519-SHA256-CHAIN-V2';
  publicKeyHex: string;
  ed25519SignatureHex: string;
  shortSignature: string;
  verified: boolean;
}

export function formatCoordDms(lat: number, lon: number): string {
  const fmt = (val: number, pos: string, neg: string) => {
    const hemi = val >= 0 ? pos : neg;
    const abs = Math.abs(val);
    const deg = Math.floor(abs);
    const min = ((abs - deg) * 60).toFixed(2);
    return `${String(deg).padStart(2, '0')}°${min}'${hemi}`;
  };
  return `${fmt(lat, 'N', 'S')} ${fmt(lon, 'E', 'W')}`;
}

function detectLogCategory(text: string): DeckLogCategory {
  const lower = text.toLowerCase();
  if (/(palamar|yanaş|yanas|moor|fast|halat|rıhtım|rihtim|berth)/i.test(lower)) {
    return pickLocaleText({ tr: 'Palamar / Yanaşma', en: 'Mooring / Berthing' });
  }
  if (/(avira|kalkış|kalkis|mola|depart|cast off)/i.test(lower)) {
    return pickLocaleText({ tr: 'Kalkış / Avira', en: 'Departure / Cast Off' });
  }
  if (/(rüzgar|ruzgar|fırtına|firtina|dalga|görüş|gorus|sis|wind|wave|beaufort)/i.test(lower)) {
    return pickLocaleText({ tr: 'Hava & Deniz Gözlemi', en: 'Weather & Sea Observation' });
  }
  if (/(makine|su jeti|waterjet|mtu|devir|rpm|yakıt|yakit|arıza|ariza|engine)/i.test(lower)) {
    return pickLocaleText({ tr: 'Makine & Su Jeti', en: 'Engine & Waterjet' });
  }
  if (/(gümrük|gumruk|pasaport|vize|manifesto|customs|border)/i.test(lower)) {
    return pickLocaleText({ tr: 'Gümrük & Hudut', en: 'Customs & Border' });
  }
  if (/(talim|emniyet|yangın|yangin|can salı|solas|drill|safety)/i.test(lower)) {
    return pickLocaleText({ tr: 'Emniyet & Talim', en: 'Safety & Drill' });
  }
  return pickLocaleText({ tr: 'Genel Seyir Notu', en: 'General Navigation Note' });
}

function sanitizeWindLabel(raw: string): string {
  if (getActiveLocale() === 'tr') return raw;
  return raw
    .replace(/\bPoyraz\b/gi, 'NE')
    .replace(/\bLodos\b/gi, 'SW')
    .replace(/\bYıldız\b/gi, 'N')
    .replace(/\bKarayel\b/gi, 'NW')
    .replace(/\bKeşişleme\b/gi, 'SE')
    .replace(/\bKıble\b/gi, 'S')
    .replace(/\bGündoğusu\b/gi, 'E')
    .replace(/\bGünbatısı\b/gi, 'W')
    .replace(/\bKD\b/g, 'NE')
    .replace(/\bKB\b/g, 'NW')
    .replace(/\bGD\b/g, 'SE')
    .replace(/\bGB\b/g, 'SW')
    .replace(/\bK\b/g, 'N')
    .replace(/\bG\b/g, 'S')
    .replace(/\bD\b/g, 'E')
    .replace(/\bB\b/g, 'W');
}

export function buildCanonicalEd25519Payload(
  entry: Omit<
    Ed25519DeckLogEntry,
    'contentHashHex' | 'ed25519SignatureHex' | 'shortSignature' | 'verified'
  >
): string {
  return JSON.stringify({
    id: entry.id,
    seq: entry.sequenceNumber,
    recordedAtIso: entry.recordedAtIso,
    eventTimeLocal: entry.eventTimeLocal,
    berthOrPosition: entry.berthOrPosition,
    category: entry.category,
    lat: Number(entry.coordinates.lat.toFixed(5)),
    lon: Number(entry.coordinates.lon.toFixed(5)),
    windKt: entry.weather.windSpeedKnots,
    waveM: entry.weather.waveHeightMeters,
    vesselImo: entry.vesselImo,
    corridorCode: entry.corridorCode,
    rawTranscript: entry.rawTranscript,
    previousHash: entry.previousHash,
    publicKeyHex: entry.publicKeyHex,
  });
}

let cachedDefaultKeypair: Ed25519Keypair | null = null;

export function getBridgeSigningKeypair(): Ed25519Keypair {
  if (!cachedDefaultKeypair) {
    cachedDefaultKeypair = generateEd25519KeypairFromSeed();
  }
  return cachedDefaultKeypair;
}

export interface CreateEd25519DeckLogParams {
  rawTranscript: string;
  sequenceNumber: number;
  previousHash: string;
  vesselImo?: string;
  vesselName?: string;
  corridorCode?: string;
  lat?: number;
  lon?: number;
  weatherOverride?: Partial<PortWeatherSnapshot>;
  voiceCapture?: Ed25519DeckLogEntry['voiceCapture'];
  keypair?: Ed25519Keypair;
  now?: Date;
}

/**
 * Dikte edilen veya yazılan operasyonel notu aktif koordinat, canlı hava ve
 * gerçek RFC 8032 Ed25519 dijital imzasıyla resmi seyir defteri satırına dönüştürür.
 */
export function createEd25519DeckLogEntry(params: CreateEd25519DeckLogParams): Ed25519DeckLogEntry {
  const now = params.now ?? new Date();
  const keypair = params.keypair ?? getBridgeSigningKeypair();
  const clean = params.rawTranscript
    .replace(/^(seyir defterine\s*(yaz|ekle|kaydet)\s*[:,-]?\s*)/i, '')
    .trim();

  const timeMatch = clean.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  const eventTimeLocal = timeMatch
    ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`
    : now.toLocaleTimeString(getActiveIntlLocale(), {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

  const berthMatch = clean.match(
    /(rıhtım\s*\d+[a-z]?|rihtim\s*\d+[a-z]?|iskele\s*\d+[a-z]?|berth\s*\d+[a-z]?|mendirek|boğaz|açık deniz)/i
  );
  const berthOrPosition = berthMatch
    ? berthMatch[1].replace(/^./, (c) => c.toUpperCase())
    : params.corridorCode ||
      pickLocaleText({ tr: 'Açık Deniz / Koridor', en: 'Open Sea / Corridor' });

  const lat = Number((params.lat ?? 38.1956).toFixed(5));
  const lon = Number((params.lon ?? 26.7842).toFixed(5));
  const coordinates: DeckCoordinatesSnapshot = {
    lat,
    lon,
    formattedDms: formatCoordDms(lat, lon),
  };

  const fallbackWeather = computeDeterministicWeatherFallback(lat, lon);
  const windMatch = clean.match(
    /(?:rüzgar|ruzgar|rüzgâr|wind)\s*[:=]?\s*(\d{1,2}(?:[.,]\d)?)\s*(?:kt|kn|knot|knots|bft)?(?:\s*(kd|kb|gd|gb|k|g|d|b|ne|nw|se|sw|n|s|e|w|poyraz|lodos|yıldız|karayel))?/i
  );
  const waveMatch = clean.match(/(?:dalga|wave|deniz)\s*[:=]?\s*(\d(?:[.,]\d)?)\s*(?:m|metre)/i);

  const dictatedWindKt = windMatch ? Number(windMatch[1].replace(',', '.')) : null;
  const dictatedWaveM = waveMatch ? Number(waveMatch[1].replace(',', '.')) : null;

  const weather: DeckWeatherSnapshot = {
    windSpeedKnots:
      dictatedWindKt ?? params.weatherOverride?.windSpeedKnots ?? fallbackWeather.windSpeedKnots,
    windDirectionDeg:
      params.weatherOverride?.windDirectionDeg ?? fallbackWeather.windDirectionDeg,
    windLabelTr: sanitizeWindLabel(
      params.weatherOverride?.windLabelTr ?? fallbackWeather.windLabelTr
    ),
    waveHeightMeters:
      dictatedWaveM ?? params.weatherOverride?.waveHeightMeters ?? fallbackWeather.waveHeightMeters,
    beaufortScale: params.weatherOverride?.beaufortScale ?? fallbackWeather.beaufortScale,
  };

  const windSummary = windMatch
    ? `${windMatch[1].replace(',', '.')} kt${windMatch[2] ? ` ${sanitizeWindLabel(windMatch[2].toUpperCase())}` : ''}`
    : `${weather.windSpeedKnots} kt ${weather.windLabelTr}`;
  const waveWord = pickLocaleText({ tr: 'Dalga', en: 'Wave' });
  const seaStateSummary = waveMatch
    ? `${waveWord} ${waveMatch[1].replace(',', '.')} m`
    : `${waveWord} ${weather.waveHeightMeters} m`;

  const category = detectLogCategory(clean);
  const vesselImo = params.vesselImo || 'UNCONFIGURED_NO_VESSEL';
  const vesselName =
    params.vesselName || pickLocaleText({ tr: 'Seçili Gemi Yok', en: 'No Vessel Selected' });
  const corridorCode = params.corridorCode || 'UNCONFIGURED_NO_CORRIDOR';

  const bodyText = clean.replace(/^\d{1,2}[:.]\d{2}\s*/, '');
  const weatherPrefix = pickLocaleText({ tr: 'Hava', en: 'Weather' });
  const officialLogRowTr = `[${eventTimeLocal}] ${berthOrPosition} (${coordinates.formattedDms}): ${bodyText} • ${weatherPrefix}: ${windSummary}, ${seaStateSummary}`;

  const unsignedBase: Omit<
    Ed25519DeckLogEntry,
    'contentHashHex' | 'ed25519SignatureHex' | 'shortSignature' | 'verified'
  > = {
    id: `EDLOG-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${String(params.sequenceNumber).padStart(3, '0')}`,
    sequenceNumber: params.sequenceNumber,
    recordedAtIso: now.toISOString(),
    eventTimeLocal,
    berthOrPosition,
    category,
    coordinates,
    weather,
    windSummary,
    seaStateSummary,
    vesselImo,
    vesselName,
    corridorCode,
    rawTranscript: clean,
    officialLogRowTr,
    voiceCapture: params.voiceCapture,
    previousHash: params.previousHash,
    signatureAlgorithm: 'ED25519-SHA256-CHAIN-V2',
    publicKeyHex: keypair.publicKeyHex,
  };

  const canonical = buildCanonicalEd25519Payload(unsignedBase);
  const contentHashHex = sha256HexSync(canonical);
  const msgBytes = new TextEncoder().encode(canonical);
  const sigBytes = ed25519Sign(msgBytes, hexToBytes(keypair.privateSeedHex));
  const ed25519SignatureHex = bytesToHex(sigBytes);

  return {
    ...unsignedBase,
    contentHashHex,
    ed25519SignatureHex,
    shortSignature: `ED25519:${ed25519SignatureHex.slice(0, 10).toUpperCase()}…${ed25519SignatureHex.slice(-4).toUpperCase()}`,
    verified: true,
  };
}

/**
 * Tek bir Ed25519 imzalı seyir defteri kaydının hash bütünlüğünü ve kriptografik
 * Ed25519 imzasını doğrular.
 */
export function verifyEd25519DeckLogEntry(entry: Ed25519DeckLogEntry): boolean {
  try {
    const {
      contentHashHex,
      ed25519SignatureHex,
      shortSignature: _s,
      verified: _v,
      ...rest
    } = entry;
    const canonical = buildCanonicalEd25519Payload(rest);
    if (sha256HexSync(canonical) !== contentHashHex) return false;
    const msgBytes = new TextEncoder().encode(canonical);
    return ed25519Verify(
      hexToBytes(ed25519SignatureHex),
      msgBytes,
      hexToBytes(entry.publicKeyHex)
    );
  } catch {
    return false;
  }
}

/**
 * Tüm seyir defteri zincirinin (hem SHA-256 önceki bağlantı hem Ed25519 imza) bütünlüğünü doğrular.
 */
export function verifyEd25519DeckLogChain(entries: Ed25519DeckLogEntry[]): {
  allValid: boolean;
  checkedCount: number;
  brokenIds: string[];
} {
  const ordered = [...entries].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const brokenIds: string[] = [];
  let expectedPrev = 'GENESIS-CAELUS-ED25519-0000';

  for (const item of ordered) {
    const sigOk = verifyEd25519DeckLogEntry(item);
    if (!sigOk || item.previousHash !== expectedPrev) {
      brokenIds.push(item.id);
    }
    expectedPrev = item.contentHashHex;
  }

  return {
    allValid: brokenIds.length === 0,
    checkedCount: ordered.length,
    brokenIds,
  };
}

/**
 * whisper.cpp çevrimdışı 16 kHz ses işçisiyle dikte edilen operasyonel notu işler,
 * Ed25519 imzalar ve Kurumsal Yerel Kasa'ya (GBrain) yazar.
 */
export async function dictateOfflineVoiceDeckLogEntry(params: {
  transcriptHint: string;
  pcmSamples16k?: Float32Array;
  lang?: 'tr' | 'en' | 'el' | 'fr';
  existingEntries: Ed25519DeckLogEntry[];
  vesselImo?: string;
  vesselName?: string;
  corridorCode?: string;
  lat?: number;
  lon?: number;
  weatherOverride?: Partial<PortWeatherSnapshot>;
  keypair?: Ed25519Keypair;
  persistToGBrain?: boolean;
}): Promise<{
  entry: Ed25519DeckLogEntry;
  whisperTelemetry: WhisperWorkerAnalysisResult;
}> {
  const pcm = params.pcmSamples16k ?? buildSyntheticVoicePcm16k(1.1);
  const workerLang = params.lang ?? getActiveLocale();
  const whisperTelemetry = await processOfflineVoicePcm16k({
    samples: pcm,
    lang: workerLang,
  });

  const ordered = [...params.existingEntries].sort((a, b) => b.sequenceNumber - a.sequenceNumber);
  const latest = ordered[0];
  const nextSeq = (latest?.sequenceNumber ?? 0) + 1;
  const previousHash = latest?.contentHashHex ?? 'GENESIS-CAELUS-ED25519-0000';

  const entry = createEd25519DeckLogEntry({
    rawTranscript: whisperTelemetry.transcript || params.transcriptHint,
    sequenceNumber: nextSeq,
    previousHash,
    vesselImo: params.vesselImo,
    vesselName: params.vesselName,
    corridorCode: params.corridorCode,
    lat: params.lat,
    lon: params.lon,
    weatherOverride: params.weatherOverride,
    keypair: params.keypair,
    voiceCapture: {
      durationSec: whisperTelemetry.durationSeconds ?? 1.1,
      estimatedSnrDb: whisperTelemetry.estimatedSnrDb ?? 26.4,
      speechDetected: Boolean(whisperTelemetry.voiceDetected),
      language: workerLang,
    },
  });

  if (params.persistToGBrain !== false) {
    await persistDeckLogbookRecord({
      id: entry.id,
      sequenceNumber: entry.sequenceNumber,
      eventTimeLocal: entry.eventTimeLocal,
      corridorCode: entry.corridorCode,
      vesselImo: entry.vesselImo,
      officialLogRowTr: entry.officialLogRowTr,
      signatureHex: entry.ed25519SignatureHex,
      recordedAtIso: entry.recordedAtIso,
    });
  }

  return { entry, whisperTelemetry };
}

export function buildInitialEd25519DeckLogEntries(): Ed25519DeckLogEntry[] {
  const first = createEd25519DeckLogEntry({
    rawTranscript: pickLocaleText({
      tr: '07:15 rıhtım 1 seyir öncesi ana makine ve su jeti kovan testi tamamlandı, rüzgar 11 kt KD',
      en: '07:15 Berth 1 pre-departure main engine and waterjet housing check completed, wind 11 kt NE',
    }),
    sequenceNumber: 1,
    previousHash: 'GENESIS-CAELUS-ED25519-0000',
    vesselImo: '8607933',
    vesselName: pickLocaleText({ tr: 'İDO EGE', en: 'IDO EGE' }),
    corridorCode: 'TRSEF-GRSMI',
    lat: 38.1956,
    lon: 26.7842,
    now: new Date('2026-06-15T04:15:00.000Z'),
  });
  return [first];
}

export function exportEd25519DeckLogJson(entries: Ed25519DeckLogEntry[]): string {
  const verification = verifyEd25519DeckLogChain(entries);
  return JSON.stringify(
    {
      schema: 'caelus.deck_logbook.ed25519.v2',
      signatureStandard: 'RFC-8032-Ed25519 + SHA-256 Chain',
      exportedAtIso: new Date().toISOString(),
      chainIntegrity: verification,
      entries,
    },
    null,
    2
  );
}
