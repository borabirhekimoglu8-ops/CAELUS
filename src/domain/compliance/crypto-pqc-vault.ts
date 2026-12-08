/**
 * CAELUS OS · Dalga 2 · Modül 9a — Kuantum-Dayanıklı Yerel Kasa
 *
 * Şema (KEM-DEM + imza, hash zinciri):
 *   1. ML-KEM-768 (NIST FIPS 203) kapsülleme → 32 B paylaşılan sır
 *   2. HKDF-SHA-256 (WebCrypto; rastgele 32 B tuz, bağlam "CAELUS-PQC-VAULT-v1") → AES-256-GCM anahtarı
 *   3. AES-256-GCM (WebCrypto; 96 bit rastgele IV, 128 bit etiket); başlık AAD olarak bağlanır
 *   4. ML-DSA-65 (NIST FIPS 204) imzası: kanonik kayıt (imza hariç) üzerinde
 *   5. prevHash = SHA-256(önceki kaydın imzalı baytları) → kurcalamaya dayanıklı karar defteri
 * Gizli anahtarlar diskte PBKDF2-SHA-256 (vars. 600.000 yineleme, OWASP 2023) + AES-256-GCM ile sarılır.
 *
 * PQC ilkelleri: @noble/post-quantum (denetlenmiş, saf TS, MIT). Simetrik/HKDF/PBKDF2/SHA-256:
 * platform WebCrypto (`globalThis.crypto.subtle`). Ağ çağrısı yoktur.
 */
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { pickLocaleText } from '../../i18n/activeLocale';

export const VAULT_ALG = 'ML-KEM-768+HKDF-SHA256+AES-256-GCM/ML-DSA-65' as const;
export const HKDF_INFO = 'CAELUS-PQC-VAULT-v1';
export const GENESIS_HASH = '0'.repeat(64);

/** FIPS 203 / FIPS 204 sabit boyutları (bayt). */
export const PQC_SIZES = {
  mlKem768: { publicKey: 1184, secretKey: 2400, cipherText: 1088, sharedSecret: 32 },
  mlDsa65: { publicKey: 1952, secretKey: 4032, signature: 3309 },
} as const;

function subtle(): SubtleCrypto {
  const s = (globalThis as any).crypto?.subtle as SubtleCrypto | undefined;
  if (!s) {
    throw new Error(
      pickLocaleText({
        tr: 'WebCrypto (crypto.subtle) kullanılamıyor — güvenli bağlam (HTTPS/localhost) gerekli',
        en: 'WebCrypto (crypto.subtle) is unavailable — a secure context (HTTPS/localhost) is required',
      })
    );
  }
  return s;
}

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  (globalThis as any).crypto.getRandomValues(out);
  return out;
}

function ab(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b: string): Uint8Array {
  const s = atob(b);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function toHex(u: Uint8Array): string {
  return Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', ab(data)));
}

export function canonicalize(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalize).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(o[k])}`).join(',')}}`;
}

// ───────────────────────── Kimlik ─────────────────────────

export interface VaultIdentity {
  keyId: string;
  kemPublicKey: Uint8Array;
  kemSecretKey: Uint8Array;
  dsaPublicKey: Uint8Array;
  dsaSecretKey: Uint8Array;
}

export interface PublicIdentity {
  keyId: string;
  kemPublicKey: Uint8Array;
  dsaPublicKey: Uint8Array;
}

/** Deterministik test vektörleri için tohum verilebilir (kem: 64 B, dsa: 32 B). */
export async function generateVaultIdentity(seed?: { kem?: Uint8Array; dsa?: Uint8Array }): Promise<VaultIdentity> {
  const kem = ml_kem768.keygen(seed?.kem ?? randomBytes(64));
  const dsa = ml_dsa65.keygen(seed?.dsa ?? randomBytes(32));
  const idHash = await sha256(new Uint8Array([...kem.publicKey, ...dsa.publicKey]));
  return {
    keyId: toHex(idHash.subarray(0, 16)),
    kemPublicKey: kem.publicKey,
    kemSecretKey: kem.secretKey,
    dsaPublicKey: dsa.publicKey,
    dsaSecretKey: dsa.secretKey,
  };
}

export function publicPart(id: VaultIdentity): PublicIdentity {
  return { keyId: id.keyId, kemPublicKey: id.kemPublicKey, dsaPublicKey: id.dsaPublicKey };
}

// ───────────────────────── Mühürlü kayıt ─────────────────────────

export interface SealedRecord {
  v: 1;
  alg: typeof VAULT_ALG;
  recordId: string;
  createdAt: string;
  recipientKeyId: string;
  signerKeyId: string;
  prevHash: string;
  kemCiphertext: string;
  salt: string;
  iv: string;
  ciphertext: string;
  signature: string;
}

type UnsignedRecord = Omit<SealedRecord, 'signature'>;

function aadOf(r: Omit<UnsignedRecord, 'ciphertext'>): Uint8Array {
  return enc.encode(canonicalize(r));
}

async function deriveAesKey(sharedSecret: Uint8Array, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const ikm = await subtle().importKey('raw', ab(sharedSecret), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ab(salt), info: ab(enc.encode(HKDF_INFO)) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export interface SealOptions {
  recordId: string;
  createdAt: string;
  prevHash?: string;
}

export async function sealRecord(
  payload: unknown,
  recipient: Pick<PublicIdentity, 'keyId' | 'kemPublicKey'>,
  signer: Pick<VaultIdentity, 'keyId' | 'dsaSecretKey'>,
  opts: SealOptions
): Promise<SealedRecord> {
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.kemPublicKey);
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const header: Omit<UnsignedRecord, 'ciphertext'> = {
    v: 1,
    alg: VAULT_ALG,
    recordId: opts.recordId,
    createdAt: opts.createdAt,
    recipientKeyId: recipient.keyId,
    signerKeyId: signer.keyId,
    prevHash: opts.prevHash ?? GENESIS_HASH,
    kemCiphertext: toBase64(cipherText),
    salt: toBase64(salt),
    iv: toBase64(iv),
  };
  const key = await deriveAesKey(sharedSecret, salt, ['encrypt']);
  sharedSecret.fill(0);
  const ct = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(aadOf(header)), tagLength: 128 }, key, ab(enc.encode(canonicalize(payload))))
  );
  const unsigned: UnsignedRecord = { ...header, ciphertext: toBase64(ct) };
  const signature = ml_dsa65.sign(enc.encode(canonicalize(unsigned)), signer.dsaSecretKey);
  return { ...unsigned, signature: toBase64(signature) };
}

export function verifyRecordSignature(record: SealedRecord, signerDsaPublicKey: Uint8Array): boolean {
  try {
    const { signature, ...unsigned } = record;
    return ml_dsa65.verify(fromBase64(signature), enc.encode(canonicalize(unsigned)), signerDsaPublicKey);
  } catch {
    return false;
  }
}

export class VaultIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VaultIntegrityError';
  }
}

export async function openRecord<T = unknown>(
  record: SealedRecord,
  recipient: Pick<VaultIdentity, 'kemSecretKey'>,
  signerDsaPublicKey: Uint8Array
): Promise<T> {
  if (record.v !== 1 || record.alg !== VAULT_ALG) {
    throw new VaultIntegrityError(
      pickLocaleText({
        tr: 'Desteklenmeyen kayıt sürümü/algoritması',
        en: 'Unsupported record version/algorithm',
      })
    );
  }
  if (!verifyRecordSignature(record, signerDsaPublicKey)) {
    throw new VaultIntegrityError(
      pickLocaleText({
        tr: 'ML-DSA-65 imzası geçersiz — kayıt kurcalanmış veya imzalayan yanlış',
        en: 'Invalid ML-DSA-65 signature — record tampered or wrong signer',
      })
    );
  }
  const sharedSecret = ml_kem768.decapsulate(fromBase64(record.kemCiphertext), recipient.kemSecretKey);
  const { signature: _s, ciphertext, ...header } = record;
  const key = await deriveAesKey(sharedSecret, fromBase64(record.salt), ['decrypt']);
  sharedSecret.fill(0);
  let pt: ArrayBuffer;
  try {
    pt = await subtle().decrypt({ name: 'AES-GCM', iv: ab(fromBase64(record.iv)), additionalData: ab(aadOf(header)), tagLength: 128 }, key, ab(fromBase64(ciphertext)));
  } catch {
    throw new VaultIntegrityError(
      pickLocaleText({
        tr: 'AES-256-GCM kimlik doğrulaması başarısız — yanlış alıcı anahtarı veya bozulmuş şifreli metin',
        en: 'AES-256-GCM authentication failed — wrong recipient key or corrupted ciphertext',
      })
    );
  }
  return JSON.parse(dec.decode(pt)) as T;
}

export async function recordHash(record: SealedRecord): Promise<string> {
  return toHex(await sha256(enc.encode(canonicalize(record))));
}

export interface ChainVerification {
  valid: boolean;
  checked: number;
  brokenAt: number | null;
  reasonTr: string | null;
}

export async function verifyChain(records: SealedRecord[], signers: Map<string, Uint8Array>): Promise<ChainVerification> {
  let prev = GENESIS_HASH;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.prevHash !== prev) {
      return {
        valid: false,
        checked: i,
        brokenAt: i,
        reasonTr: pickLocaleText({ tr: `Kayıt ${i}: prevHash zinciri kopuk`, en: `Record ${i}: broken prevHash chain` }),
      };
    }
    const pk = signers.get(r.signerKeyId);
    if (!pk) {
      return {
        valid: false,
        checked: i,
        brokenAt: i,
        reasonTr: pickLocaleText({ tr: `Kayıt ${i}: bilinmeyen imzalayan ${r.signerKeyId}`, en: `Record ${i}: unknown signer ${r.signerKeyId}` }),
      };
    }
    if (!verifyRecordSignature(r, pk)) {
      return {
        valid: false,
        checked: i,
        brokenAt: i,
        reasonTr: pickLocaleText({ tr: `Kayıt ${i}: imza geçersiz`, en: `Record ${i}: invalid signature` }),
      };
    }
    prev = await recordHash(r);
  }
  return { valid: true, checked: records.length, brokenAt: null, reasonTr: null };
}

// ───────────────────────── Parola ile anahtar sarma ─────────────────────────

export interface WrappedSecrets {
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  keyId: string;
}

async function passphraseKey(passphrase: string, salt: Uint8Array, iterations: number, usage: KeyUsage[]): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', ab(enc.encode(passphrase)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: ab(salt), iterations }, base, { name: 'AES-GCM', length: 256 }, false, usage);
}

export async function wrapIdentity(id: VaultIdentity, passphrase: string, iterations = 600_000): Promise<WrappedSecrets> {
  if (passphrase.length < 12) {
    throw new RangeError(pickLocaleText({ tr: 'Parola en az 12 karakter olmalı', en: 'Passphrase must be at least 12 characters' }));
  }
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await passphraseKey(passphrase, salt, iterations, ['encrypt']);
  const body = enc.encode(canonicalize({ kemSecretKey: toBase64(id.kemSecretKey), dsaSecretKey: toBase64(id.dsaSecretKey), kemPublicKey: toBase64(id.kemPublicKey), dsaPublicKey: toBase64(id.dsaPublicKey) }));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(enc.encode(id.keyId)) }, key, ab(body)));
  return { kdf: 'PBKDF2-SHA256', iterations, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(ct), keyId: id.keyId };
}

export async function unwrapIdentity(w: WrappedSecrets, passphrase: string): Promise<VaultIdentity> {
  const key = await passphraseKey(passphrase, fromBase64(w.salt), w.iterations, ['decrypt']);
  let pt: ArrayBuffer;
  try {
    pt = await subtle().decrypt({ name: 'AES-GCM', iv: ab(fromBase64(w.iv)), additionalData: ab(enc.encode(w.keyId)) }, key, ab(fromBase64(w.ciphertext)));
  } catch {
    throw new VaultIntegrityError(
      pickLocaleText({
        tr: 'Parola yanlış veya sarılı anahtar bozulmuş',
        en: 'Invalid passphrase or corrupted wrapped key',
      })
    );
  }
  const o = JSON.parse(dec.decode(pt));
  return { keyId: w.keyId, kemSecretKey: fromBase64(o.kemSecretKey), dsaSecretKey: fromBase64(o.dsaSecretKey), kemPublicKey: fromBase64(o.kemPublicKey), dsaPublicKey: fromBase64(o.dsaPublicKey) };
}

// ───────────────────────── Karar defteri (append-only) ─────────────────────────

export interface DecisionRecord {
  engine: string;
  decisionTr: string;
  inputFingerprint: string;
  outputDigest: string;
  actor: string;
  verdict?: string;
}

export interface VaultStorage {
  append(record: SealedRecord): Promise<void>;
  list(): Promise<SealedRecord[]>;
}

export function createMemoryVaultStorage(): VaultStorage {
  const rows: SealedRecord[] = [];
  return {
    async append(r) {
      rows.push(r);
    },
    async list() {
      return [...rows];
    },
  };
}

export class DecisionLedger {
  private head = GENESIS_HASH;
  private seq = 0;

  constructor(
    private readonly owner: VaultIdentity,
    private readonly storage: VaultStorage = createMemoryVaultStorage(),
    private readonly clock: () => Date = () => new Date()
  ) {}

  async sealDecision(decision: DecisionRecord): Promise<SealedRecord> {
    const recordId = `${this.owner.keyId.slice(0, 8)}-${String(++this.seq).padStart(8, '0')}`;
    const rec = await sealRecord(decision, this.owner, this.owner, { recordId, createdAt: this.clock().toISOString(), prevHash: this.head });
    await this.storage.append(rec);
    this.head = await recordHash(rec);
    return rec;
  }

  async verify(): Promise<ChainVerification> {
    return verifyChain(await this.storage.list(), new Map([[this.owner.keyId, this.owner.dsaPublicKey]]));
  }

  async readAll(): Promise<DecisionRecord[]> {
    const rows = await this.storage.list();
    return Promise.all(rows.map((r) => openRecord<DecisionRecord>(r, this.owner, this.owner.dsaPublicKey)));
  }

  get chainHead(): string {
    return this.head;
  }
}
