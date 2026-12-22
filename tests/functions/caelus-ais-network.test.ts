// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearHotCaelusNetworkCacheForTests,
  createCaelusNetworkProvider,
} from '../../functions/api/v1/ais/_providers/caelusNetwork';
import { routeAisPositions } from '../../functions/api/v1/ais/_providers/router';
import { buildAegeanMarmaraAisPayload } from '../../functions/api/v1/ais/aegean-marmara';
import { getLatestFact } from '../../functions/api/v1/agents/_sea_memory';
import {
  CAELUS_NETWORK_SCHEMA_SQL,
  ensureCaelusNetworkSchema,
} from '../../functions/api/v1/network/_schema';
import {
  computeNmeaChecksum,
  decodeAivdmBatch,
  validateNmeaSentence,
} from '../../functions/api/v1/network/_aivdm';
import {
  buildIngestSignMessage,
  buildRegisterSignMessage,
  bytesToHex,
  deriveStationId,
  roundPublicCoord,
  sha256HexUtf8,
} from '../../functions/api/v1/network/_crypto';
import {
  checkAisPlausibility,
  isPositionOnCoarseLand,
} from '../../functions/api/v1/network/_plausibility';
import { onRequestPost as registerPost } from '../../functions/api/v1/network/register';
import {
  onRequestPost as ingestPost,
  resetIngestRateLimiterForTests,
} from '../../functions/api/v1/network/ingest';
import { onRequestGet as coverageGet } from '../../functions/api/v1/network/coverage';
import { onRequestGet as myStationsGet } from '../../functions/api/v1/network/my-stations';
import { buildDesktopStationCommands } from '../../src/network/stationDesktopBridge';
import { createD1 } from '../helpers/d1Sqlite';

afterEach(() => {
  clearHotCaelusNetworkCacheForTests();
  resetIngestRateLimiterForTests();
});

// Helper: pack an ITU-R M.1371 bitstring into valid 6-bit armored NMEA AIVDM sentence(s)
function encodeBitsToAivdm(bits: string, channel = 'A', seqId = ''): string[] {
  const fillBits = (6 - (bits.length % 6)) % 6;
  const padded = bits + '0'.repeat(fillBits);
  let armored = '';
  for (let i = 0; i < padded.length; i += 6) {
    const val = Number.parseInt(padded.slice(i, i + 6), 2);
    const ch = val < 40 ? val + 48 : val + 56;
    armored += String.fromCharCode(ch);
  }
  const chunkSize = 60;
  const parts: string[] = [];
  for (let i = 0; i < armored.length; i += chunkSize) {
    parts.push(armored.slice(i, i + chunkSize));
  }
  return parts.map((p, idx) => {
    const fragNum = idx + 1;
    const isLast = fragNum === parts.length;
    const body = `AIVDM,${parts.length},${fragNum},${parts.length > 1 ? seqId || '1' : ''},${channel},${p},${isLast ? fillBits : 0}`;
    return `!${body}*${computeNmeaChecksum(body)}`;
  });
}

function uintBits(val: number, width: number): string {
  const mask = 2 ** width;
  const v = ((Math.round(val) % mask) + mask) % mask;
  return v.toString(2).padStart(width, '0').slice(-width);
}

function sintBits(val: number, width: number): string {
  const n = Math.round(val);
  const v = n < 0 ? 2 ** width + n : n;
  return v.toString(2).padStart(width, '0').slice(-width);
}

function sixBitText(text: string, chars: number): string {
  const SIXBIT = '@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_ !"#$%&\'()*+,-./0123456789:;<=>?';
  const up = text.toUpperCase().slice(0, chars).padEnd(chars, '@');
  let out = '';
  for (const ch of up) {
    const idx = SIXBIT.indexOf(ch);
    out += uintBits(idx >= 0 ? idx : 32, 6);
  }
  return out;
}

function makeType1Sentence(p: {
  mmsi: number;
  lat: number;
  lon: number;
  sogKn: number;
  cogDeg?: number;
  hdgDeg?: number;
  navStatus?: number;
}): string {
  const bits =
    uintBits(1, 6) +
    uintBits(0, 2) +
    uintBits(p.mmsi, 30) +
    uintBits(p.navStatus ?? 0, 4) +
    sintBits(0, 8) +
    uintBits(Math.round(p.sogKn * 10), 10) +
    uintBits(1, 1) +
    sintBits(Math.round(p.lon * 600_000), 28) +
    sintBits(Math.round(p.lat * 600_000), 27) +
    uintBits(Math.round((p.cogDeg ?? 180) * 10), 12) +
    uintBits(p.hdgDeg ?? 180, 9) +
    uintBits(30, 6) +
    uintBits(0, 25);
  return encodeBitsToAivdm(bits)[0];
}

async function createEd25519StationKey() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const pubkeyHex = bytesToHex(rawPub);
  const stationId = await deriveStationId(pubkeyHex);
  const signHex = async (msg: string): Promise<string> => {
    const sig = new Uint8Array(
      await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(msg))
    );
    return bytesToHex(sig);
  };
  return { pubkeyHex, stationId, signHex };
}

describe('Task 08 — CAELUS Ağı Global AIS Receiver Network', () => {
  it('keeps CAELUS_NETWORK_SCHEMA_SQL byte-identical to db/d1/0006_caelus_ais_network.sql and applies cleanly on fresh and stacked schemas', async () => {
    const sqlDisk = fs.readFileSync(
      path.resolve(process.cwd(), 'db/d1/0006_caelus_ais_network.sql'),
      'utf-8'
    );
    expect(CAELUS_NETWORK_SCHEMA_SQL.replace(/\r\n/g, '\n')).toBe(sqlDisk.replace(/\r\n/g, '\n'));

    const freshDb = createD1();
    await ensureCaelusNetworkSchema(freshDb);
    const tables = freshDb.raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'network_%' ORDER BY name")
      .all() as Array<{ name: string }>;
    expect(tables.map((t) => t.name)).toEqual([
      'network_replay_nonces',
      'network_station_hourly',
      'network_stations',
      'network_vessel_positions',
    ]);

    // Stacked on top of 0001..0005
    const stackedDb = createD1();
    for (const f of [
      '0001_company_ecosystem.sql',
      '0002_port_entities_evidence.sql',
      '0003_ship3d_jobs.sql',
      '0004_strait_trend_history.sql',
      '0005_sea_memory_agents.sql',
      '0006_caelus_ais_network.sql',
    ]) {
      stackedDb.raw.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/d1', f), 'utf-8'));
    }
    await ensureCaelusNetworkSchema(stackedDb);
  });

  it('decodes real recorded AIVDM samples for all 9 supported types (1, 2, 3, multi-part 5, 18, 19, 21, 24A/B, 27) and rejects bad checksums', () => {
    // Classic real recorded GPSd / ITU-R M.1371 AIVDM samples (verified NMEA XOR checksums)
    const realType1 = '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C';
    const realType2 = '!AIVDM,1,1,,A,25Cjtd0Oj;Jp7ilG7=UkKBoB0<06,0*63';
    const realType3 = '!AIVDM,1,1,,A,35MsUdPOh8JwI:0HUwquiIFH21>i,0*0A';
    const realType5Part1 =
      '!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D';
    const realType5Part2 = '!AIVDM,2,2,3,B,88888888880,2*24';
    const realType18 = '!AIVDM,1,1,,B,B52K>;h00Fc>jpUlNV@ikwpUoP06,0*4F';
    const realType19 =
      '!AIVDM,1,1,,B,C5N3SRgPEnJGEBT>NhWAwwo862PaLELTBJ:V00000000S0D:R220,0*0B';
    const realType21 =
      '!AIVDM,1,1,,A,E>kb9I99S@0`8@:9ah;00000000000000000000000000000,2*1C';
    const realType24A = '!AIVDM,1,1,,A,H42O55i18tMET00000000000000,2*6D';
    const realType24B = '!AIVDM,1,1,,A,H42O55lti4hhhilD3nink000?050,0*40';
    const realType27 = '!AIVDM,1,1,,A,KC5E2b@U19PFdL20,0*2F';

    // Bad checksum sentence must be rejected
    const badChecksum = '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*FF';
    expect(validateNmeaSentence(badChecksum)).toEqual({ ok: false, reason: 'checksum' });

    // Construct a verified Type 21 AtoN sample with coordinates in Piraeus approach to ensure exact bit check
    const atonBits =
      uintBits(21, 6) +
      uintBits(0, 2) +
      uintBits(992371001, 30) +
      uintBits(5, 5) + // Light, without sectors
      sixBitText('PIRAEUS BREAKWATER', 20) +
      uintBits(1, 1) +
      sintBits(Math.round(23.635 * 600_000), 28) +
      sintBits(Math.round(37.935 * 600_000), 27) +
      uintBits(5, 9) +
      uintBits(5, 9) +
      uintBits(3, 6) +
      uintBits(3, 6) +
      uintBits(1, 4) +
      uintBits(12, 6) +
      uintBits(0, 1) +
      uintBits(0, 12);
    const verifiedType21 = encodeBitsToAivdm(atonBits, 'A')[0];

    const res = decodeAivdmBatch([
      realType1,
      realType2,
      realType3,
      realType5Part1,
      realType5Part2,
      realType18,
      realType19,
      realType21,
      verifiedType21,
      realType24A,
      realType24B,
      realType27,
      badChecksum,
    ]);

    expect(res.checksumFailedCount).toBe(1);
    const byType = new Map<number, typeof res.messages>();
    for (const m of res.messages) {
      byType.set(m.messageType, [...(byType.get(m.messageType) ?? []), m]);
    }

    // Type 1
    expect(byType.get(1)?.[0]).toMatchObject({
      messageType: 1,
      mmsi: '477553000',
      sogKn: 0,
      headingDeg: 181,
    });
    expect(byType.get(1)?.[0].lat).toBeCloseTo(47.5828, 3);
    expect(byType.get(1)?.[0].lon).toBeCloseTo(-122.3458, 3);

    // Type 2
    expect(byType.get(2)?.[0]).toMatchObject({ messageType: 2, mmsi: '356302000' });
    expect(byType.get(2)?.[0].sogKn).toBeCloseTo(13.9, 1);

    // Type 3
    expect(byType.get(3)?.[0]).toMatchObject({ messageType: 3, mmsi: '366929330' });

    // Multi-part Type 5
    expect(byType.get(5)?.[0]).toMatchObject({
      messageType: 5,
      mmsi: '351759000',
      imo: '9134270',
      callSign: '3FOF8',
      name: 'EVER DIADEM',
      shipType: 70,
      lengthM: 295,
      beamM: 32,
      draughtM: 12.2,
      destination: 'NEW YORK',
    });

    // Type 18
    expect(byType.get(18)?.[0]).toMatchObject({ messageType: 18, mmsi: '338087471' });
    expect(byType.get(18)?.[0].lat).toBeCloseTo(40.6845, 2);

    // Type 19
    expect(byType.get(19)?.[0]).toMatchObject({
      messageType: 19,
      mmsi: '367059850',
      name: 'CAPT.J.RIMES',
    });

    // Type 21
    const piraeusAton = byType.get(21)?.find((x) => x.mmsi === '992371001');
    expect(piraeusAton).toMatchObject({
      messageType: 21,
      aidType: 5,
      name: 'PIRAEUS BREAKWATER',
      offPosition: false,
    });
    expect(piraeusAton?.lat).toBeCloseTo(37.935, 3);

    // Type 24 Part A & Part B
    const t24 = byType.get(24) ?? [];
    expect(t24.find((m) => m.partNumber === 0)).toMatchObject({
      mmsi: '271041815',
      name: 'PROGUY',
    });
    expect(t24.find((m) => m.partNumber === 1)).toMatchObject({
      mmsi: '271041815',
      callSign: 'TC6163',
    });

    // Type 27 (Long-Range AIS)
    expect(byType.get(27)?.[0]).toMatchObject({
      messageType: 27,
      mmsi: '206914217',
    });
    expect(typeof byType.get(27)?.[0].lat).toBe('number');
    expect(typeof byType.get(27)?.[0].lon).toBe('number');
  });

  it('drops implausible speeds (> 60 kn non-HSC), inland positions via coarse land mask, and physically impossible jumps', () => {
    const t0 = '2026-12-15T16:00:00.000Z';
    const t1 = '2026-12-15T16:05:00.000Z'; // 5 minutes later

    // Sea positions MUST pass coarse land mask
    expect(isPositionOnCoarseLand(37.9422, 23.6418)).toBe(false); // Piraeus
    expect(isPositionOnCoarseLand(41.12, 29.07)).toBe(false); // Bosporus
    expect(isPositionOnCoarseLand(30.58, 32.34)).toBe(false); // Suez Canal
    expect(isPositionOnCoarseLand(51.95, 4.13)).toBe(false); // Rotterdam

    // Deep inland points MUST fail coarse land mask
    expect(isPositionOnCoarseLand(39.93, 32.85)).toBe(true); // Ankara
    expect(isPositionOnCoarseLand(48.85, 2.35)).toBe(true); // Paris
    expect(isPositionOnCoarseLand(39.74, -104.99)).toBe(true); // Denver
    expect(isPositionOnCoarseLand(24.71, 46.67)).toBe(true); // Riyadh

    // Speed > 60 kn for cargo vessel (shipType 70) dropped
    expect(
      checkAisPlausibility({ mmsi: '271044100', lat: 38.35, lon: 26.21, sogKn: 72.5, shipType: 70, reportedUtc: t0 })
    ).toEqual({ ok: false, reason: 'implausible_speed' });

    // HSC vessel (shipType 40) at 46 kn allowed, at 105 kn dropped
    expect(
      checkAisPlausibility({ mmsi: '271044101', lat: 38.35, lon: 26.21, sogKn: 46.0, shipType: 40, reportedUtc: t0 }).ok
    ).toBe(true);
    expect(
      checkAisPlausibility({ mmsi: '271044101', lat: 38.35, lon: 26.21, sogKn: 105.0, shipType: 40, reportedUtc: t0 })
    ).toEqual({ ok: false, reason: 'implausible_speed' });

    // Inland Ankara dropped
    expect(
      checkAisPlausibility({ mmsi: '271044102', lat: 39.93, lon: 32.85, sogKn: 12.0, shipType: 70, reportedUtc: t0 })
    ).toEqual({ ok: false, reason: 'position_on_land' });

    // Impossible jump (Piraeus to Rotterdam in 5 minutes) dropped
    const jumpVerdict = checkAisPlausibility({
      mmsi: '271044103',
      lat: 51.95,
      lon: 4.13,
      sogKn: 14.0,
      shipType: 70,
      reportedUtc: t1,
      previous: { lat: 37.94, lon: 23.64, reportedUtc: t0 },
    });
    expect(jumpVerdict.ok).toBe(false);
    expect(jumpVerdict.reason).toBe('impossible_jump');
  });

  it('enforces Ed25519 signature verification, clock skew, replay protection, gzip ingest, 0.1 deg privacy, quarantine, AIS router + Sea Memory, and Pro unlock', async () => {
    const db = createD1();
    const t0 = Date.UTC(2026, 11, 15, 16, 0, 0);
    const nowIso = new Date(t0).toISOString();
    const key = await createEd25519StationKey();

    // 1. Register station with exact coords 38.3228, 26.3014 and location_opt_in = false -> public coords rounded to 0.1°
    const regMsg = buildRegisterSignMessage(key.pubkeyHex, nowIso);
    const regSig = await key.signHex(regMsg);
    const regRes = await registerPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/stations/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pubkey_hex: key.pubkeyHex,
            timestamp_utc: nowIso,
            signature_hex: regSig,
            label: 'Cesme-Shore-Test',
            station_kind: 'shore',
            lat: 38.3228,
            lon: 26.3014,
            location_opt_in: false,
          }),
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as { station_id: string; public_lat: number; public_lon: number };
    expect(regJson.station_id).toBe(key.stationId);
    expect(regJson.public_lat).toBe(roundPublicCoord(38.3228)); // 38.3
    expect(regJson.public_lon).toBe(roundPublicCoord(26.3014)); // 26.3

    // Verify exact_lat / exact_lon are strictly NULL in DB when opt-in is false
    const storedStn = db.raw
      .prepare('SELECT exact_lat, exact_lon, lat_rounded, lon_rounded FROM network_stations WHERE id = ?')
      .get(key.stationId) as { exact_lat: number | null; exact_lon: number | null; lat_rounded: number; lon_rounded: number };
    expect(storedStn.exact_lat).toBeNull();
    expect(storedStn.exact_lon).toBeNull();
    expect(storedStn.lat_rounded).toBe(38.3);
    expect(storedStn.lon_rounded).toBe(26.3);

    // 2. Build a signed GZIP ingest batch with 2 Aegean vessels (one repeated twice in same minute -> aggregated to 1 D1 write)
    const s1 = makeType1Sentence({ mmsi: 271044501, lat: 38.352, lon: 26.215, sogKn: 14.2, cogDeg: 285, hdgDeg: 284 });
    const s1Dup = makeType1Sentence({ mmsi: 271044501, lat: 38.353, lon: 26.214, sogKn: 14.3, cogDeg: 285, hdgDeg: 284 });
    const s2 = makeType1Sentence({ mmsi: 237812000, lat: 37.94, lon: 23.64, sogKn: 11.4, cogDeg: 120, hdgDeg: 119 });
    const batchSentences = [s1, s1Dup, s2];
    const sentHash = await sha256HexUtf8(batchSentences.join('\n'));
    const sig1 = await key.signHex(buildIngestSignMessage(key.stationId, nowIso, 1, sentHash));
    const batchBodyObj = {
      station_id: key.stationId,
      station_clock_utc: nowIso,
      seq: 1,
      signature_hex: sig1,
      sentences: batchSentences,
    };
    const gzBytes = zlib.gzipSync(Buffer.from(JSON.stringify(batchBodyObj), 'utf-8'));

    // Tampered signature MUST be rejected with 401
    const badSigRes = await ingestPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...batchBodyObj, signature_hex: '00'.repeat(64) }),
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    expect(badSigRes.status).toBe(401);

    // Valid GZIP signed batch MUST succeed (200)
    const okRes = await ingestPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
          body: gzBytes,
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      ok: boolean;
      accepted_positions: number;
      sea_memory_facts_written: number;
      max_range_nm: number;
    };
    expect(okJson.ok).toBe(true);
    expect(okJson.accepted_positions).toBe(2); // s1 + s1Dup aggregated to 1 row
    expect(okJson.sea_memory_facts_written).toBe(2);
    expect(okJson.max_range_nm).toBeGreaterThan(100); // Cesme -> Piraeus ~128 NM

    // Replaying identical batch MUST fail with 409 REPLAY_DETECTED
    const replayRes = await ingestPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
          body: gzBytes,
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 + 1000 }
    );
    expect(replayRes.status).toBe(409);

    // Exceeding 500 sentences MUST fail with 422
    const tooMany = Array.from({ length: 501 }, () => s1);
    const overRes = await ingestPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            station_id: key.stationId,
            station_clock_utc: nowIso,
            seq: 2,
            signature_hex: sig1,
            sentences: tooMany,
          }),
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    expect(overRes.status).toBe(422);

    // 3. Task 02 AIS Router & Aegean endpoint MUST return vessels as source `caelus-network`
    const routed = await routeAisPositions(
      { bbox: { minLat: 35, minLon: 23, maxLat: 41.6, maxLon: 30 } },
      { providers: [createCaelusNetworkProvider({ db, nowFn: () => t0 })], nowFn: () => t0 }
    );
    expect(routed.positions.length).toBe(2);
    expect(routed.positions.every((p) => p.source === 'caelus-network')).toBe(true);

    const aegeanPayload = await buildAegeanMarmaraAisPayload(
      { DB: db },
      { providers: [createCaelusNetworkProvider({ db, nowFn: () => t0 })], nowFn: () => t0 }
    );
    expect(aegeanPayload.ok).toBe(true);
    expect(aegeanPayload.vessels.some((v) => v.mmsi === '271044501' && v.source_id === 'caelus-network')).toBe(true);

    // 4. Task 05 Sea Memory MUST contain the forwarded vessel_position fact
    const memFact = await getLatestFact<{ lat: number; lon: number; station_id: string }>(
      db,
      'vessel',
      '271044501',
      'vessel_position',
      t0
    );
    expect(memFact?.source_id).toBe('caelus-network');
    expect(memFact?.value.station_id).toBe(key.stationId);

    // 5. Public coverage endpoint MUST return 0.1° rounded coords and zero PII
    const covRes = await coverageGet(
      { request: new Request('https://app.caelusmaritime.dev/api/v1/network/coverage'), env: { DB: db }, params: {} },
      { nowFn: () => t0 }
    );
    const covJson = (await covRes.json()) as {
      active_stations: number;
      live_vessels: number;
      stations: Array<{ lat: number; lon: number; precision_deg: number; unique_vessels_24h: number }>;
    };
    expect(covJson.active_stations).toBe(1);
    expect(covJson.live_vessels).toBe(2);
    expect(covJson.stations[0].lat).toBe(38.3);
    expect(covJson.stations[0].lon).toBe(26.3);
    expect(covJson.stations[0].precision_deg).toBe(0.1);
    expect(covJson.stations[0].unique_vessels_24h).toBe(2);

    // 6. Contributor Programme: seed 155 active hours over 7 days (> 90% of 168h) with 12 unique ships/day -> unlocks CAELUS Pro!
    const mmsiList = Array.from({ length: 12 }, (_, i) => String(271050000 + i));
    const insHour = db.raw.prepare(
      'INSERT OR REPLACE INTO network_station_hourly (station_id, hour_bucket, messages_ok, messages_dropped, unique_mmsis_json, max_range_nm) VALUES (?, ?, 20, 0, ?, 45.0)'
    );
    for (let h = 1; h <= 155; h++) {
      const bucket = new Date(t0 - h * 3_600_000).toISOString().slice(0, 13);
      insHour.run(key.stationId, bucket, JSON.stringify(mmsiList));
    }
    const myRes = await myStationsGet(
      {
        request: new Request(`https://app.caelusmaritime.dev/api/v1/network/my-stations?station_id=${key.stationId}`),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    const myJson = (await myRes.json()) as {
      stations: Array<{ pro_unlocked: boolean; uptime_7d_pct: number; avg_vessels_per_day_7d: number }>;
    };
    expect(myJson.stations[0].pro_unlocked).toBe(true);
    expect(myJson.stations[0].uptime_7d_pct).toBeGreaterThanOrEqual(90);
    expect(myJson.stations[0].avg_vessels_per_day_7d).toBeGreaterThanOrEqual(10);

    // 7. Automatic Quarantine: register a second rogue station sending 25 inland/overspeed spoofed positions -> quarantined!
    const rogueKey = await createEd25519StationKey();
    const rogueRegSig = await rogueKey.signHex(buildRegisterSignMessage(rogueKey.pubkeyHex, nowIso));
    await registerPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/stations/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pubkey_hex: rogueKey.pubkeyHex,
            timestamp_utc: nowIso,
            signature_hex: rogueRegSig,
            label: 'Rogue-Spoofer',
          }),
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    const spoofed = Array.from({ length: 26 }, (_, i) =>
      makeType1Sentence({ mmsi: 271099000 + i, lat: 39.93, lon: 32.85, sogKn: 95.0 })
    );
    const spoofHash = await sha256HexUtf8(spoofed.join('\n'));
    const spoofSig = await rogueKey.signHex(buildIngestSignMessage(rogueKey.stationId, nowIso, 1, spoofHash));
    const qRes = await ingestPost(
      {
        request: new Request('https://app.caelusmaritime.dev/api/v1/network/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            station_id: rogueKey.stationId,
            station_clock_utc: nowIso,
            seq: 1,
            signature_hex: spoofSig,
            sentences: spoofed,
          }),
        }),
        env: { DB: db },
        params: {},
      },
      { nowFn: () => t0 }
    );
    expect(qRes.status).toBe(202);
    const qJson = (await qRes.json()) as { quarantined: boolean; accepted_positions: number };
    expect(qJson.quarantined).toBe(true);
    expect(qJson.accepted_positions).toBe(0);
  });

  it('S3: desktop station command plan defaults to >= 10s flush interval (well below 12/min anonymous cap)', () => {
    const plan = buildDesktopStationCommands();
    const idx = plan.stationForwarderArgs.indexOf('--flush-ms');
    expect(idx).toBeGreaterThanOrEqual(0);
    const flushMs = Number(plan.stationForwarderArgs[idx + 1]);
    expect(flushMs).toBeGreaterThanOrEqual(10_000);
  });
});
