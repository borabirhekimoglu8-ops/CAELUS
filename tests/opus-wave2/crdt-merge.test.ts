import { describe, expect, it } from 'vitest';
import { generateVaultIdentity } from '../../src/domain/compliance/crypto-pqc-vault';
import {
  signDeltaPacket,
  syncPairBidirectional,
  verifyDeltaPacket,
  VesselOfficeReplica,
} from '../../src/domain/sync/crdt-vessel-office';

describe('Dalga 2 · Modül 9b: Çevrimdışı Gemi <-> Merkez Ofis CRDT Delta Senkronu', () => {
  it('eşzamanlı çevrimdışı gemi ve ofis değişikliklerini çakışmasız (LWW, PN-Counter, OR-Set, Log) birleştirir', () => {
    let vesselNow = 1_765_000_000_000;
    let officeNow = 1_765_000_000_000;
    const vessel = new VesselOfficeReplica('VESSEL-CESME-1', { wallClock: () => (vesselNow += 100) });
    const office = new VesselOfficeReplica('OFFICE-IZMIR-HQ', { wallClock: () => (officeNow += 100) });

    // Başlangıç senkronu: gemide bir arıza açıldı
    vessel.addToSet('openDeficiencies', 'GEN-SET-2-COOLING');
    vessel.addCounter('bunkerRobKg', 18_000);
    syncPairBidirectional(vessel, office);
    expect(office.getSet('openDeficiencies')).toEqual(['GEN-SET-2-COOLING']);

    // Uydu bağlantısı koptu — çevrimdışı eşzamanlı işlemler:
    // Gemi: yakıt yaktı (-2400 kg), yeni arıza ekledi, aynı arızayı yeniden gözlemleyip ekledi, öğle raporu girdi
    vessel.addCounter('bunkerRobKg', -2400);
    vessel.addToSet('openDeficiencies', 'RADAR-X-BAND-MAGNETRON');
    vessel.addToSet('openDeficiencies', 'GEN-SET-2-COOLING'); // Eşzamanlı yeniden ekleme
    vessel.setRegister('voyage.speedOrderKnots', 25.5);
    vessel.appendLog('noon_report', { lat: 38.31, lon: 26.19, windKnots: 19 });

    // Merkez Ofis: yakıt ikmali kaydı (+10.000 kg), eski GEN-SET-2-COOLING etiketini sildi, daha ileri zamanla hız emri verdi
    officeNow += 5000;
    office.addCounter('bunkerRobKg', 10_000);
    office.removeFromSet('openDeficiencies', 'GEN-SET-2-COOLING');
    office.setRegister('voyage.speedOrderKnots', 27.0);
    office.appendLog('shore_instruction', { text: 'Sakız rıhtım #2 tahsis edildi' });

    // Yeniden bağlantı: yalnız delta paketleri alınıp verilir
    syncPairBidirectional(vessel, office);

    expect(vessel.snapshot()).toEqual(office.snapshot());
    // PN-Counter: 18.000 - 2.400 + 10.000 = 25.600 kg
    expect(vessel.getCounter('bunkerRobKg')).toBe(25_600);
    // OR-Set Add-Wins: ofis yalnız gözlemlediği eski etiketi sildi; geminin eşzamanlı yeni etiketi korundu
    expect(vessel.getSet('openDeficiencies')).toEqual(['GEN-SET-2-COOLING', 'RADAR-X-BAND-MAGNETRON']);
    // LWW-Map: ofisin daha yüksek HLC zaman damgalı hız emri kazandı
    expect(vessel.getRegister('voyage.speedOrderKnots')).toBe(27.0);
    expect(vessel.getLog().length).toBe(2);
  });

  it('yarı-kafes cebirsel yasalarını (değişme, birleşme, eşgüçlülük) ve paket kaybı telafisini sağlar', () => {
    const t = 1_765_100_000_000;
    const nodeA = new VesselOfficeReplica('SHIP-A', { wallClock: () => t + 10 });
    const nodeB = new VesselOfficeReplica('RELAY-B', { wallClock: () => t + 20 });
    const nodeC = new VesselOfficeReplica('OFFICE-C', { wallClock: () => t + 30 });

    // A'da 3 ardışık işlem üretip paket 2'nin uyduda düştüğünü simüle edelim
    nodeA.setRegister('eta', '2026-12-01T14:00Z');
    const pkt1 = nodeA.exportDelta({});
    const wmAfter1 = nodeA.getSyncWatermark();

    nodeA.addCounter('pax', 180);
    expect(nodeA.exportDelta(wmAfter1).dotsIncluded.length).toBeGreaterThan(0);
    const wmAfter2 = nodeA.getSyncWatermark();

    nodeA.addCounter('pax', 95); // kümülatif sayaç 275'e çıktı, ancak ayrı kayıt da ekleyelim:
    nodeA.addToSet('crew', 'CAPT-DEMIR');
    const pkt3 = nodeA.exportDelta(wmAfter2);

    // B'ye pkt1 ve pkt3 sırasız ulaştı, pkt2 DÜŞTÜ:
    nodeB.applyDelta(pkt3);
    nodeB.applyDelta(pkt1);
    // Çift gönderim (idempotency): pkt3 tekrar uygulanıyor
    const dupReport = nodeB.applyDelta(pkt3);
    expect(dupReport.duplicateOrSupersededCount).toBeGreaterThan(0);

    // B'nin bitişik filigranı boşluk (seq=2 eksik) yüzünden 1'de kalmalı!
    expect(nodeB.getSyncWatermark()['SHIP-A']).toBe(1);

    // Yeniden denemede A, B'nin filigranından (1) itibaren delta üretir ⇒ kayıp seq=2 tamamlanır ve filigran 4 olur!
    const recovery = nodeA.exportDelta(nodeB.getSyncWatermark());
    nodeB.applyDelta(recovery);
    expect(nodeB.getSyncWatermark()['SHIP-A']).toBe(4);
    expect(nodeB.snapshot()).toEqual(nodeA.snapshot());

    // Birleşme & değişme: (A ⊔ B) ⊔ C === A ⊔ (B ⊔ C)
    nodeB.setRegister('berth', 'B-04');
    nodeC.addToSet('crew', 'CHENG-KAYA');
    nodeC.addCounter('pax', -12);

    const left = new VesselOfficeReplica('VERIFIER-1', { wallClock: () => t + 100 });
    left.applyDelta(nodeA.exportDelta({}));
    left.applyDelta(nodeB.exportDelta({}));
    left.applyDelta(nodeC.exportDelta({}));

    const right = new VesselOfficeReplica('VERIFIER-2', { wallClock: () => t + 100 });
    right.applyDelta(nodeC.exportDelta({}));
    right.applyDelta(nodeA.exportDelta({}));
    right.applyDelta(nodeB.exportDelta({}));

    expect(left.snapshot()).toEqual(right.snapshot());
  });

  it('aşırı ileri saat kaymasını (clock drift) reddeder ve ML-DSA-65 delta imzasını doğrular', async () => {
    const vesselId = await generateVaultIdentity();
    const now = 1_765_200_000_000;
    const vessel = new VesselOfficeReplica('VESSEL-1', { wallClock: () => now });
    const office = new VesselOfficeReplica('OFFICE-1', { wallClock: () => now, maxClockDriftMs: 60_000 });

    vessel.setRegister('master', 'Kpt. Yılmaz');
    const signed = signDeltaPacket(vessel.exportDelta({}), vesselId.dsaSecretKey);
    expect(verifyDeltaPacket(signed, vesselId.dsaPublicKey)).toBe(true);
    expect(
      verifyDeltaPacket(
        { ...signed, registers: { master: { ...signed.registers.master, value: 'Sahte' } } },
        vesselId.dsaPublicKey
      )
    ).toBe(false);

    // 10 dakika ileri saat damgalı paket ⇒ 60 sn drift sınırını aşar
    const skewed = new VesselOfficeReplica('ROGUE-CLOCK', { wallClock: () => now + 600_000 });
    skewed.setRegister('x', 1);
    expect(() => office.applyDelta(skewed.exportDelta({}))).toThrow(RangeError);
  });
});
