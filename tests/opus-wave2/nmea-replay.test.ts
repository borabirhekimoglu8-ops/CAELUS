import { describe, expect, it } from 'vitest';
import { detectAisSpoofing } from '../../src/domain/sync/ais-spoofing-detector';
import {
  buildNmeaSentence,
  encodeAisType1Sentence,
  NmeaBridgeParser,
  replayNmeaLog,
  streamNmeaReplay,
} from '../../src/domain/sync/nmea-iec61162-adapter';

describe('Dalga 2 · Modül 10: NMEA 0183 / 2000 (IEC 61162) Köprüüstü Adaptörü & Replay', () => {
  it('$GPGGA, $GPRMC, $IIVHW, $IIMWV, $IIDBT ve çok parçalı !AIVDM cümlelerini ayrıştırır', () => {
    const lines = [
      '# CAELUS Köprüüstü Kayıt Testi',
      buildNmeaSentence('GPRMC,083559.00,A,3819.3500,N,02613.4400,E,24.6,225.0,150726,4.1,E,A'),
      buildNmeaSentence('GPGGA,083559.00,3819.3500,N,02613.4400,E,2,11,0.8,14.2,M,36.1,M,,'),
      buildNmeaSentence('IIVHW,226.5,T,222.4,M,25.1,N,46.48,K'),
      buildNmeaSentence('IIMWV,032.0,R,10.0,M,A'), // 10 m/s bağıl rüzgâr ≈ 19.438 kn
      buildNmeaSentence('IIMWV,255.0,T,16.5,N,A'), // 16.5 kn gerçek rüzgâr
      buildNmeaSentence('IIDBT,98.4,f,30.0,M,16.4,F'),
      // Gerçek ITU-R M.1371-5 2-parçalı Tip 5 AIS statik mesajı + Tip 1 konum mesajı
      '!AIVDM,2,1,3,B,55?MbV02>H97ac<H4eEK6@T4@Dn2222222222216:PE885AU0A`888888888,0*7F',
      '!AIVDM,2,2,3,B,88888888880,2*26',
      encodeAisType1Sentence({
        mmsi: '271044555',
        lat: 38.305,
        lon: 26.215,
        sogKnots: 18.4,
        cogDeg: 182.3,
        trueHeadingDeg: 183,
      }),
    ];
    // Not: 2-parçalı Tip 5 ilk satırının gerçek XOR sağlama toplamını doğrula/üret
    lines[7] = buildNmeaSentence('AIVDM,2,1,3,B,55?MbV02>H97ac<H4eEK6@T4@Dn2222222222216:PE885AU0A`888888888,0', '!');
    lines[8] = buildNmeaSentence('AIVDM,2,2,3,B,88888888880,2', '!');

    const report = replayNmeaLog(lines.join('\n'));

    expect(report.checksumErrors).toBe(0);
    expect(report.malformedErrors).toBe(0);
    expect(report.ownShip.lat).toBeCloseTo(38 + 19.35 / 60, 5);
    expect(report.ownShip.lon).toBeCloseTo(26 + 13.44 / 60, 5);
    expect(report.ownShip.sogKnots).toBe(24.6);
    expect(report.ownShip.cogDeg).toBe(225.0);
    expect(report.ownShip.stwKnots).toBe(25.1);
    expect(report.ownShip.headingTrueDeg).toBe(226.5);
    expect(report.ownShip.apparentWindKnots).toBeCloseTo(19.438, 2);
    expect(report.ownShip.trueWindKnots).toBe(16.5);
    expect(report.ownShip.depthBelowTransducerM).toBe(30.0);
    expect(report.ownShip.satellites).toBe(11);

    // Tip 1 AIS hedefi
    const target = report.aisTargets['271044555'];
    expect(target).toBeDefined();
    expect(target.lat!).toBeCloseTo(38.305, 3);
    expect(target.lon!).toBeCloseTo(26.215, 3);
    expect(target.sogKnots).toBeCloseTo(18.4, 1);

    // 2-parçalı Tip 5 AIS hedefi (MMSI 351759000)
    expect(Object.values(report.aisTargets).some((t) => t.imo !== null || t.vesselName !== null)).toBe(true);
  });

  it('IEC 61162-450 etiket bloğunu, NMEA 2000 $PCDIN PGN çerçevelerini ayrıştırır ve hatalı XOR cümleyi reddeder', () => {
    const parser = new NmeaBridgeParser();

    // Hatalı XOR sağlama toplamı
    const bad = parser.parseLine('$IIDBT,32.8,f,10.0,M,5.5,F*FF');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe('ChecksumMismatch');

    // IEC 61162-450 etiket bloklu cümle
    const tagBody = 's:BRIDGE01,c:1765000123';
    const tagChk = (
      Array.from(tagBody).reduce((x, ch) => x ^ ch.charCodeAt(0), 0) & 0xff
    )
      .toString(16)
      .toUpperCase()
      .padStart(2, '0');
    const tagged = `\\${tagBody}*${tagChk}\\${buildNmeaSentence('IIDBT,,f,22.5,M,,F')}`;
    const okTagged = parser.parseLine(tagged);
    expect(okTagged.ok).toBe(true);
    if (okTagged.ok) {
      expect(okTagged.tag?.source).toBe('BRIDGE01');
      expect(okTagged.tag?.timestampMs).toBe(1_765_000_123_000);
      expect(okTagged.message.kind).toBe('DBT');
    }

    // NMEA 2000 PGN 129025 (0x01F801): lat = 38.3000000°, lon = 26.2000000° (küçük-uçlu int32 × 1e-7)
    const pgnBuf = new Uint8Array(8);
    const dv = new DataView(pgnBuf.buffer);
    dv.setInt32(0, 383_000_000, true);
    dv.setInt32(4, 262_000_000, true);
    const hexPayload = Array.from(pgnBuf, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
    const pcdin = buildNmeaSentence(`PCDIN,01F801,000003E8,15,${hexPayload}`);
    const n2k = parser.parseLine(pcdin);
    expect(n2k.ok).toBe(true);
    if (n2k.ok && n2k.message.kind === 'N2K_PGN' && n2k.message.decoded.pgn === 129025) {
      expect(n2k.message.decoded.lat).toBeCloseTo(38.3, 5);
      expect(n2k.message.decoded.lon).toBeCloseTo(26.2, 5);
    }
  });

  it('.nmea kaydındaki sahte AIS sıçramasını streamNmeaReplay ve detectAisSpoofing hattında uçtan uca yakalar', async () => {
    const logLines = [
      buildNmeaSentence('GPRMC,100000.00,A,3820.0000,N,02615.0000,E,15.0,180.0,150726,,,A'),
      encodeAisType1Sentence({ mmsi: '271888999', lat: 38.33, lon: 26.25, sogKnots: 12, cogDeg: 180 }),
      buildNmeaSentence('GPRMC,100010.00,A,3819.9500,N,02615.0000,E,15.0,180.0,150726,,,A'),
      // 10 saniyede 48 deniz mili sıçrama!
      encodeAisType1Sentence({ mmsi: '271888999', lat: 37.53, lon: 26.25, sogKnots: 12, cogDeg: 180 }),
    ].join('\n');

    const streamed: number[] = [];
    for await (const frame of streamNmeaReplay(logLines, { speedMultiplier: 5000 })) {
      if (frame.outcome.ok) streamed.push(frame.lineNumber);
    }
    expect(streamed).toEqual([1, 2, 3, 4]);

    const rep = replayNmeaLog(logLines);
    const spoof = detectAisSpoofing(rep.aisFixes);
    expect(spoof.alerts.some((a) => a.mmsi === '271888999' && a.rule === 'IMPOSSIBLE_SPEED')).toBe(true);
  });
});
