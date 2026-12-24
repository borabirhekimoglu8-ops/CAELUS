import { describe, expect, it } from 'vitest';
import {
  buildInitialEd25519DeckLogEntries,
  bytesToHex,
  createEd25519DeckLogEntry,
  dictateOfflineVoiceDeckLogEntry,
  ed25519Sign,
  ed25519Verify,
  exportEd25519DeckLogJson,
  generateEd25519KeypairFromSeed,
  hexToBytes,
  verifyEd25519DeckLogChain,
  verifyEd25519DeckLogEntry,
} from '../../src/voice/OfflineVoiceDeckLogbook';
import {
  extractAndPersistMeetingActions,
  SAMPLE_MEETING_VHF_TRANSCRIPTS,
} from '../../src/voice/LiveMeetingActionExtractor';
import {
  SAMPLE_MARITIME_EMAILS,
  triageMultilingualMaritimeEmail,
} from '../../src/automation/MultilingualMailTriage';
import {
  listCorporateMemorySnapshot,
  listMeetingActionItems,
} from '../../src/corporate/gbrainPgliteStore';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';
import { sha256HexSync } from '../../src/operations/voiceDeckLogbook';
import { readDeckLog, writeDeckLog } from '../../src/voice/deckLogStore';

describe('CAELUS Dalga 2 — Ed25519 Çevrimdışı Sesli Seyir Defteri, VHF/Toplantı & Çok Dilli Yazışma', () => {
  it('RFC 8032 Ed25519 resmi Test Vektörü 1 ile %100 birebir kriptografik uyum sağlar', () => {
    // RFC 8032 Section 7.1 TEST 1 (boş mesaj)
    const secretSeedHex = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
    const expectedPubHex = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
    const expectedSigHex =
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155' +
      '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';

    const kp = generateEd25519KeypairFromSeed(secretSeedHex);
    expect(kp.publicKeyHex).toBe(expectedPubHex);

    const emptyMsg = new Uint8Array(0);
    const sig = ed25519Sign(emptyMsg, hexToBytes(secretSeedHex));
    expect(bytesToHex(sig)).toBe(expectedSigHex);
    expect(ed25519Verify(sig, emptyMsg, hexToBytes(expectedPubHex))).toBe(true);

    // 1 bit bozulduğunda doğrulama reddedilmeli
    const tamperedSig = new Uint8Array(sig);
    tamperedSig[0] ^= 0x01;
    expect(ed25519Verify(tamperedSig, emptyMsg, hexToBytes(expectedPubHex))).toBe(false);
  });

  it('Whisper çevrimdışı ses diktesini koordinat, hava ve Ed25519 imzasıyla resmi deftere yazar ve tahrifatı yakalar', async () => {
    const initial = buildInitialEd25519DeckLogEntries();
    expect(initial).toEqual([]);

    const { entry, whisperTelemetry } = await dictateOfflineVoiceDeckLogEntry({
      transcriptHint: '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD, dalga 1.1 m',
      lang: 'tr',
      existingEntries: initial,
      vesselImo: '8607933',
      vesselName: 'İDO EGE',
      corridorCode: 'TRSEF-GRSMI',
      lat: 38.1956,
      lon: 26.7842,
      persistToGBrain: true,
    });

    expect(whisperTelemetry.voiceDetected).toBe(true);
    expect(entry.sequenceNumber).toBe(1);
    expect(entry.previousHash).toBe('GENESIS-CAELUS-ED25519-0000');
    expect(entry.signatureAlgorithm).toBe('ED25519-SHA256-CHAIN-V3');
    expect(entry.publicKeyHex).toHaveLength(64);
    expect(entry.ed25519SignatureHex).toHaveLength(128);
    expect(entry.coordinates?.formattedDms).toContain('N');
    expect(entry.coordinates?.formattedDms).toContain('E');
    expect(entry.weather.windSpeedKnots).toBe(22);
    expect(entry.weather.waveHeightMeters).toBe(1.1);
    expect(entry.eventTimeLocal).toBe('08:42');
    expect(verifyEd25519DeckLogEntry(entry)).toBe(true);

    const chain = [entry];
    expect(verifyEd25519DeckLogChain(chain).allValid).toBe(true);

    // İmzalı JSON dışa aktarım şeması
    const json = JSON.parse(exportEd25519DeckLogJson(chain));
    expect(json.schema).toBe('caelus.deck_logbook.ed25519.v3');
    expect(json.chainIntegrity.allValid).toBe(true);
    expect(json.entries.length).toBe(1);

    // Tek karakterlik tahrifat hem tekil hem zincir doğrulamada yakalanmalı
    const forged = { ...entry, rawTranscript: entry.rawTranscript.replace('22 kt', '12 kt') };
    expect(verifyEd25519DeckLogEntry(forged)).toBe(false);
    expect(verifyEd25519DeckLogChain([forged]).allValid).toBe(false);

    // İnsanların okuduğu satır da imzanın içindedir
    expect(verifyEd25519DeckLogEntry({ ...entry, officialLogRowTr: `${entry.officialLogRowTr} ek` })).toBe(false);

    // İkinci satırla zincirleme doğrulama
    const second = createEd25519DeckLogEntry({
      rawTranscript: '09:15 mendirek çıkışı avira, görüş 10 deniz mili',
      sequenceNumber: 2,
      previousHash: entry.contentHashHex,
      lat: 38.198,
      lon: 26.765,
    });
    expect(verifyEd25519DeckLogChain([second, entry]).allValid).toBe(true);
  });

  it('bilinmeyen konumu ve havayı boş bırakır, yerine değer uydurmaz', () => {
    const entry = createEd25519DeckLogEntry({
      rawTranscript: 'Vardiya değişti',
      sequenceNumber: 1,
      previousHash: 'GENESIS-CAELUS-ED25519-0000',
    });
    expect(entry.coordinates).toBeNull();
    expect(entry.weather).toEqual({ windSpeedKnots: null, waveHeightMeters: null });
    expect(entry.windSummary).toBeNull();
    expect(entry.seaStateSummary).toBeNull();
    expect(entry.officialLogRowTr).not.toMatch(/\d°|\bkt\b|Dalga|Hava|Açık Deniz/);
    expect(verifyEd25519DeckLogEntry(entry)).toBe(true);
  });

  it('her cihaz kendi rastgele anahtarıyla imzalar, defter yeniden açılınca zincir sürer', () => {
    // Eskiden koda yazılı olan ve herkesin bildiği anahtar artık kullanılmaz.
    const publicOnce = generateEd25519KeypairFromSeed(sha256HexSync('CAELUS-BRIDGE-ED25519-MASTER-KEY-2026'));
    const row = (sequenceNumber: number, previousHash: string) =>
      createEd25519DeckLogEntry({ rawTranscript: `Not ${sequenceNumber}`, sequenceNumber, previousHash });
    const first = row(1, 'GENESIS-CAELUS-ED25519-0000');
    expect(first.publicKeyHex).not.toBe(publicOnce.publicKeyHex);
    expect(generateEd25519KeypairFromSeed().publicKeyHex).not.toBe(generateEd25519KeypairFromSeed().publicKeyHex);
    expect(localStorage.getItem('caelus_deck_log_key_v1')).toMatch(/^[0-9a-f]{64}$/);

    expect(writeDeckLog([first])).toBe(true);
    const back = readDeckLog();
    const second = row(2, back[0]!.contentHashHex);
    expect(second.publicKeyHex).toBe(first.publicKeyHex);
    expect(verifyEd25519DeckLogChain([second, ...back])).toMatchObject({ allValid: true, checkedCount: 2 });

    localStorage.setItem('caelus_deck_log_v3', 'bozuk');
    expect(readDeckLog()).toEqual([]);
  });

  it('Canlı Toplantı / VHF Dinleyici karar ve görevleri çıkarıp GBrain veritabanına yazar', async () => {
    const sample = SAMPLE_MEETING_VHF_TRANSCRIPTS[1]; // Yönetim Kurulu toplantısı
    const result = await extractAndPersistMeetingActions({
      transcript: sample.transcript,
      sourceChannel: sample.channel,
      corridorCode: sample.corridorCode,
    });

    expect(result.decisions.length).toBeGreaterThanOrEqual(2);
    expect(result.tasks.length).toBeGreaterThanOrEqual(2);
    expect(result.persistedDecisionsCount).toBe(result.decisions.length);
    expect(result.persistedTasksCount).toBe(result.tasks.length);
    expect(findForbiddenJargon(result.executiveDigestTr)).toEqual([]);

    const mem = await listCorporateMemorySnapshot();
    expect(
      mem.decisions.some((d) => d.decision_title.toLowerCase().includes('ek akşam seferi'))
    ).toBe(true);
    const storedTasks = await listMeetingActionItems();
    expect(storedTasks.length).toBeGreaterThanOrEqual(2);

    // Gün söylenmediyse gün uydurulmaz; iş yoksa iş çıkarılmaz.
    const undated = await extractAndPersistMeetingActions({ transcript: 'Kaptan: Can salı kontrol edilecek.', corridorCode: 'TRSEF-GRSMI' });
    expect(undated.tasks).toHaveLength(1);
    expect(undated.tasks[0]!.deadlineTr).not.toMatch(/\d/);
    const chat = await extractAndPersistMeetingActions({ transcript: 'Hava bugün güzeldi.', corridorCode: 'TRSEF-GRSMI' });
    expect([...chat.tasks, ...chat.decisions]).toEqual([]);
  });

  it('Çok Dilli Yazışma Triyajı EN / EL / FR e-postalarını özetler, hukuki risk belirler ve aynı dilde yanıtlar', async () => {
    for (const sample of SAMPLE_MARITIME_EMAILS) {
      const res = await triageMultilingualMaritimeEmail({
        rawText: sample.rawContent,
        filename: sample.filename,
        persistActionsToGBrain: true,
      });
      expect(res.detectedLanguage).toBe(sample.lang);
      expect(res.diplomaticReplyLang).toBe(sample.lang);
      expect(res.turkishExecutiveSummary.length).toBeGreaterThan(40);
      expect(res.actionItems.length).toBeGreaterThanOrEqual(1);
      expect(res.regulatoryTags.length).toBeGreaterThanOrEqual(1);
      expect(res.persistedActionCount).toBe(res.actionItems.length);
      expect(findForbiddenJargon(res.turkishExecutiveSummary)).toEqual([]);
    }
  });
});
