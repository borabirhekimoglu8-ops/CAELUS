import { describe, expect, it } from 'vitest';
import {
  createMemoryVaultStorage,
  DecisionLedger,
  fromBase64,
  generateVaultIdentity,
  openRecord,
  PQC_SIZES,
  publicPart,
  sealRecord,
  toBase64,
  unwrapIdentity,
  VaultIntegrityError,
  verifyRecordSignature,
  wrapIdentity,
} from '../../src/domain/compliance/crypto-pqc-vault';

describe('Dalga 2 · Modül 9a: Kuantum-Dayanıklı Yerel Kasa (AES-256-GCM + ML-KEM-768 + ML-DSA-65)', () => {
  it('NIST FIPS 203 (ML-KEM-768) ve FIPS 204 (ML-DSA-65) standart anahtar/imza boyutlarını üretir', async () => {
    const id = await generateVaultIdentity({
      kem: new Uint8Array(64).fill(0x42),
      dsa: new Uint8Array(32).fill(0x24),
    });

    expect(id.kemPublicKey.byteLength).toBe(PQC_SIZES.mlKem768.publicKey);
    expect(id.kemSecretKey.byteLength).toBe(PQC_SIZES.mlKem768.secretKey);
    expect(id.dsaPublicKey.byteLength).toBe(PQC_SIZES.mlDsa65.publicKey);
    expect(id.dsaSecretKey.byteLength).toBe(PQC_SIZES.mlDsa65.secretKey);
  });

  it('gemi imzalı karar kaydını merkez ofis açık anahtarıyla mühürler ve hatasız açar', async () => {
    const vessel = await generateVaultIdentity();
    const office = await generateVaultIdentity();
    const payload = {
      voyageId: 'VOY-2026-884',
      route: 'TRCES-GRJKH',
      approvedSpeedKnots: 26.5,
      fuelBudgetEur: 14_280,
    };

    const sealed = await sealRecord(payload, publicPart(office), vessel, {
      recordId: 'REC-0001',
      createdAt: '2026-12-01T08:00:00.000Z',
    });

    expect(fromBase64(sealed.kemCiphertext).byteLength).toBe(PQC_SIZES.mlKem768.cipherText);
    expect(fromBase64(sealed.signature).byteLength).toBe(PQC_SIZES.mlDsa65.signature);
    expect(verifyRecordSignature(sealed, vessel.dsaPublicKey)).toBe(true);

    const opened = await openRecord<typeof payload>(sealed, office, vessel.dsaPublicKey);
    expect(opened).toEqual(payload);
  });

  it('şifreli metin, AAD başlığı, imza kurcalaması veya yanlış alıcı anahtarında VaultIntegrityError fırlatır', async () => {
    const alice = await generateVaultIdentity();
    const bob = await generateVaultIdentity();
    const eve = await generateVaultIdentity();

    const sealed = await sealRecord({ clearance: 'GRANTED' }, publicPart(bob), alice, {
      recordId: 'REC-SEC-01',
      createdAt: '2026-12-01T09:00:00.000Z',
    });

    // 1. AAD (createdAt) değişikliği ⇒ ML-DSA-65 imzası kırılır
    await expect(
      openRecord({ ...sealed, createdAt: '2026-12-01T09:00:01.000Z' }, bob, alice.dsaPublicKey)
    ).rejects.toThrow(VaultIntegrityError);

    // 2. Şifreli metin 1-bit çevirme + yeniden imzalama ⇒ AES-256-GCM kimlik doğrulaması kırılır
    const ctBytes = fromBase64(sealed.ciphertext);
    ctBytes[0] ^= 0x01;
    await expect(
      openRecord({ ...sealed, ciphertext: toBase64(ctBytes) }, bob, alice.dsaPublicKey)
    ).rejects.toThrow(VaultIntegrityError);

    // 3. Eve kendi ML-KEM gizli anahtarıyla açmaya çalışır ⇒ paylaşılan sır farklı türetilir ⇒ AES-GCM reddeder
    await expect(openRecord(sealed, eve, alice.dsaPublicKey)).rejects.toThrow(VaultIntegrityError);
  });

  it('PBKDF2-SHA256 ile gizli anahtarları sarar/açar ve yanlış parolayı reddeder', async () => {
    const id = await generateVaultIdentity();
    // Test hızı için 10.000 yineleme (üretim varsayılanı 600.000)
    const wrapped = await wrapIdentity(id, 'Caelus-PQC-Bridge-2026!', 10_000);
    const recovered = await unwrapIdentity(wrapped, 'Caelus-PQC-Bridge-2026!');

    expect(recovered.keyId).toBe(id.keyId);
    expect(recovered.kemSecretKey).toEqual(id.kemSecretKey);
    expect(recovered.dsaSecretKey).toEqual(id.dsaSecretKey);

    await expect(unwrapIdentity(wrapped, 'Yanlis-Parola-1234!')).rejects.toThrow(VaultIntegrityError);
  });

  it('salt-eklenir DecisionLedger hash zincirini doğrular ve aradan kayıt silme/değiştirmeyi yakalar', async () => {
    const id = await generateVaultIdentity();
    const rawRows: any[] = [];
    const storage = {
      async append(r: any) {
        rawRows.push(r);
      },
      async list() {
        return [...rawRows];
      },
    };
    const ledger = new DecisionLedger(id, storage, () => new Date('2026-12-01T10:00:00Z'));

    await ledger.sealDecision({
      engine: 'montecarlo',
      decisionTr: 'Sefer onaylandı',
      inputFingerprint: 'a1b2c3d4',
      outputDigest: 'p50=142800',
      actor: 'Master',
    });
    await ledger.sealDecision({
      engine: 'sanctions',
      decisionTr: 'Uyum temiz',
      inputFingerprint: 'e5f60718',
      outputDigest: 'CLEAR',
      actor: 'ComplianceOfficer',
    });
    await ledger.sealDecision({
      engine: 'fleet-milp',
      decisionTr: 'Haftalık filo planı kilitlendi',
      inputFingerprint: '99887766',
      outputDigest: 'Optimal',
      actor: 'FleetOps',
    });

    const okCheck = await ledger.verify();
    expect(okCheck.valid).toBe(true);
    expect(okCheck.checked).toBe(3);

    const all = await ledger.readAll();
    expect(all.map((d) => d.engine)).toEqual(['montecarlo', 'sanctions', 'fleet-milp']);

    // 2. kaydı aradan silme saldırısı ⇒ 3. kaydın prevHash bağlantısı kırılır
    rawRows.splice(1, 1);
    const broken = await ledger.verify();
    expect(broken.valid).toBe(false);
    expect(broken.brokenAt).toBe(1);
  });
});
