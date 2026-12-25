// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeNmeaChecksum,
  createAivdmStreamDecoder,
  decodeAivdmBatch,
  isValidImoNumber,
  validateNmeaSentence,
} from '../../src/network/aivdm';
import {
  clearHeardShips,
  getHeardShipsSnapshot,
  ingestHeardNmeaSentences,
  refreshHeardShipsFromDesktop,
  subscribeHeardShips,
} from '../../src/network/heardShipsStore';
import {
  buildDesktopStationCommands,
  fetchDesktopSerialPorts,
  fetchDesktopStationStatus,
  isNativeStationVisible,
  linkDesktopStationToCompany,
  startDesktopStation,
  stopDesktopStation,
} from '../../src/network/stationDesktopBridge';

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
  latRaw?: number;
  lonRaw?: number;
  lat?: number;
  lon?: number;
  sogRaw?: number;
  sogKn?: number;
  cogRaw?: number;
  cogDeg?: number;
  hdgDeg?: number;
  navStatus?: number;
}): string {
  const lonRaw = p.lonRaw ?? Math.round((p.lon ?? 26.2) * 600_000);
  const latRaw = p.latRaw ?? Math.round((p.lat ?? 38.3) * 600_000);
  const sogRaw = p.sogRaw ?? Math.round((p.sogKn ?? 12.0) * 10);
  const cogRaw = p.cogRaw ?? Math.round((p.cogDeg ?? 180.0) * 10);
  const bits =
    uintBits(1, 6) +
    uintBits(0, 2) +
    uintBits(p.mmsi, 30) +
    uintBits(p.navStatus ?? 0, 4) +
    sintBits(0, 8) +
    uintBits(sogRaw, 10) +
    uintBits(1, 1) +
    sintBits(lonRaw, 28) +
    sintBits(latRaw, 27) +
    uintBits(cogRaw, 12) +
    uintBits(p.hdgDeg ?? 180, 9) +
    uintBits(30, 6) +
    uintBits(0, 25);
  return encodeBitsToAivdm(bits)[0];
}

function makeType5Sentences(p: {
  mmsi: number;
  imo: number;
  callsign: string;
  name: string;
  shipType: number;
  dimBow: number;
  dimStern: number;
  dimPort: number;
  dimStarboard: number;
  destination: string;
  seqId?: string;
}): string[] {
  const bits =
    uintBits(5, 6) +
    uintBits(0, 2) +
    uintBits(p.mmsi, 30) +
    uintBits(0, 2) +
    uintBits(p.imo, 30) +
    sixBitText(p.callsign, 7) +
    sixBitText(p.name, 20) +
    uintBits(p.shipType, 8) +
    uintBits(p.dimBow, 9) +
    uintBits(p.dimStern, 9) +
    uintBits(p.dimPort, 6) +
    uintBits(p.dimStarboard, 6) +
    uintBits(1, 4) +
    uintBits(12, 4) +
    uintBits(25, 5) +
    uintBits(14, 5) +
    uintBits(30, 6) +
    uintBits(85, 8) +
    sixBitText(p.destination, 20) +
    uintBits(0, 2);
  return encodeBitsToAivdm(bits, 'A', p.seqId ?? '4');
}

afterEach(() => {
  clearHeardShips();
  delete (globalThis as { isTauri?: unknown }).isTauri;
  vi.restoreAllMocks();
});

describe('Paket S (C1.3) — Shared AIVDM Decoder (src/network/aivdm.ts)', () => {
  it('decodes real recorded AIVDM Type 1, 2, 3, 2-fragment Type 5, Type 18, Type 19, and Type 24A/B sentences', () => {
    const realType1 = '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C';
    const realType2 = '!AIVDM,1,1,,A,25Cjtd0Oj;Jp7ilG7=UkKBoB0<06,0*63';
    const realType3 = '!AIVDM,1,1,,A,35MsUdPOh8JwI:0HUwquiIFH21>i,0*0A';
    const realType5Part1 =
      '!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D';
    const realType5Part2 = '!AIVDM,2,2,3,B,88888888880,2*24';
    const realType18 = '!AIVDM,1,1,,B,B52K>;h00Fc>jpUlNV@ikwpUoP06,0*4F';
    const realType19 =
      '!AIVDM,1,1,,B,C5N3SRgPEnJGEBT>NhWAwwo862PaLELTBJ:V00000000S0D:R220,0*0B';
    const realType24A = '!AIVDM,1,1,,A,H42O55i18tMET00000000000000,2*6D';
    const realType24B = '!AIVDM,1,1,,A,H42O55lti4hhhilD3nink000?050,0*40';

    const res = decodeAivdmBatch([
      realType1,
      realType2,
      realType3,
      realType5Part1,
      realType5Part2,
      realType18,
      realType19,
      realType24A,
      realType24B,
    ]);

    expect(res.checksumFailedCount).toBe(0);
    expect(res.malformedCount).toBe(0);
    expect(res.incompleteMultipartCount).toBe(0);
    expect(res.messages).toHaveLength(8);

    const t1 = res.messages.find((m) => m.messageType === 1);
    expect(t1).toMatchObject({
      messageType: 1,
      mmsi: '477553000',
      sogKn: 0,
      trueHeadingDeg: 181,
    });
    expect(t1?.lat).toBeCloseTo(47.5828, 3);
    expect(t1?.lon).toBeCloseTo(-122.3458, 3);

    const t2 = res.messages.find((m) => m.messageType === 2);
    expect(t2?.mmsi).toBe('356302000');
    expect(t2?.sogKn).toBeCloseTo(13.9, 1);

    const t3 = res.messages.find((m) => m.messageType === 3);
    expect(t3?.mmsi).toBe('366929330');

    const t5 = res.messages.find((m) => m.messageType === 5);
    expect(t5).toMatchObject({
      messageType: 5,
      mmsi: '351759000',
      imo: '9134270',
      callsign: '3FOF8',
      name: 'EVER DIADEM',
      shipType: 70,
      lengthM: 295,
      beamM: 32,
      destination: 'NEW YORK',
    });
    expect((t5?.dimBow ?? 0) + (t5?.dimStern ?? 0)).toBe(295);
    expect((t5?.dimPort ?? 0) + (t5?.dimStarboard ?? 0)).toBe(32);

    const t18 = res.messages.find((m) => m.messageType === 18);
    expect(t18?.mmsi).toBe('338087471');
    expect(t18?.lat).toBeCloseTo(40.6845, 2);

    const t19 = res.messages.find((m) => m.messageType === 19);
    expect(t19).toMatchObject({
      messageType: 19,
      mmsi: '367059850',
      name: 'CAPT.J.RIMES',
    });

    const t24A = res.messages.find((m) => m.messageType === 24 && m.partNumber === 0);
    const t24B = res.messages.find((m) => m.messageType === 24 && m.partNumber === 1);
    expect(t24A).toMatchObject({ mmsi: '271041815', name: 'PROGUY' });
    expect(t24B).toMatchObject({ mmsi: '271041815', callsign: 'TC6163' });
  });

  it('rejects bad NMEA XOR checksums and malformed sentences without throwing', () => {
    const badChecksum = '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*FF';
    expect(validateNmeaSentence(badChecksum)).toEqual({ ok: false, reason: 'checksum' });
    expect(validateNmeaSentence('NOT_AN_NMEA_LINE')).toEqual({ ok: false, reason: 'malformed' });

    const res = decodeAivdmBatch([
      badChecksum,
      '',
      '!AIVDM,1,1,,A,short,0*00',
      '!GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47',
    ]);
    expect(res.messages).toHaveLength(0);
    expect(res.checksumFailedCount).toBeGreaterThanOrEqual(1);
    expect(res.malformedCount).toBeGreaterThanOrEqual(2);
  });

  it('converts unavailable sentinels (lat=91, lon=181, sog=1023, cog=360, hdg=511), null island (0,0), and bad IMO check digits to null', () => {
    const unavailableSent = makeType1Sentence({
      mmsi: 271044901,
      latRaw: 91 * 600_000,
      lonRaw: 181 * 600_000,
      sogRaw: 1023,
      cogRaw: 3600,
      hdgDeg: 511,
    });
    const nullIslandSent = makeType1Sentence({
      mmsi: 271044902,
      lat: 0,
      lon: 0,
      sogKn: 5.5,
      cogDeg: 90,
      hdgDeg: 90,
    });
    // 9134271 fails IMO check digit (valid check digit for 913427x is 0)
    const badImoType5 = makeType5Sentences({
      mmsi: 271044903,
      imo: 9134271,
      callsign: 'TC1234',
      name: 'AEGEAN TRADER',
      shipType: 70,
      dimBow: 80,
      dimStern: 20,
      dimPort: 8,
      dimStarboard: 8,
      destination: 'TRIZM',
    });

    expect(isValidImoNumber('9134270')).toBe(true);
    expect(isValidImoNumber('9134271')).toBe(false);

    const res = decodeAivdmBatch([unavailableSent, nullIslandSent, ...badImoType5]);
    expect(res.messages).toHaveLength(3);

    const m1 = res.messages.find((m) => m.mmsi === '271044901');
    expect(m1).toMatchObject({
      lat: null,
      lon: null,
      sogKn: null,
      cogDeg: null,
      trueHeadingDeg: null,
    });

    const m2 = res.messages.find((m) => m.mmsi === '271044902');
    expect(m2?.lat).toBeNull();
    expect(m2?.lon).toBeNull();
    expect(m2?.sogKn).toBe(5.5);

    const m3 = res.messages.find((m) => m.mmsi === '271044903');
    expect(m3?.imo).toBeNull();
    expect(m3?.name).toBe('AEGEAN TRADER');
    expect(m3?.dimBow).toBe(80);
    expect(m3?.dimStern).toBe(20);
    expect(m3?.dimPort).toBe(8);
    expect(m3?.dimStarboard).toBe(8);
  });

  it('supports streaming 2-part Type 5 reassembly across separate pushes and strips NMEA v4 tag blocks', () => {
    const decoder = createAivdmStreamDecoder();
    const p1 =
      '\\s:stn1*39\\!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D';
    const p2 = '!AIVDM,2,2,3,B,88888888880,2*24';

    const r1 = decoder.push(p1);
    expect(r1.status).toBe('buffered');
    expect(decoder.pendingCount()).toBe(1);

    const r2 = decoder.push(p2);
    expect(r2.status).toBe('decoded');
    expect(decoder.pendingCount()).toBe(0);
    expect(r2.message?.name).toBe('EVER DIADEM');
  });
});

describe('Paket S (C1.3) — Typed Heard-Ships Publisher (src/network/heardShipsStore.ts)', () => {
  it('merges static (Type 5/24) and dynamic (Type 1/18) messages per MMSI and notifies subscribers', () => {
    const t0 = Date.UTC(2026, 11, 25, 18, 0, 0);
    const t1 = t0 + 30_000;
    const notifications = vi.fn();
    const unsubscribe = subscribeHeardShips(notifications);

    // Snapshot stability when empty
    const snapA = getHeardShipsSnapshot();
    const snapB = getHeardShipsSnapshot();
    expect(snapA).toBe(snapB);
    expect(snapA).toHaveLength(0);

    // 1. Dynamic position for MMSI 351759000 arrives first (name unknown -> null)
    const dynEver = makeType1Sentence({
      mmsi: 351759000,
      lat: 38.4125,
      lon: 26.3211,
      sogKn: 14.6,
      cogDeg: 274.5,
      hdgDeg: 275,
    });
    ingestHeardNmeaSentences([dynEver], { stationId: 'stn_abc123', nowMs: t0 });
    expect(notifications).toHaveBeenCalledTimes(1);

    const afterDyn = getHeardShipsSnapshot();
    expect(afterDyn).toHaveLength(1);
    expect(afterDyn[0]).toMatchObject({
      mmsi: '351759000',
      imo: null,
      name: null,
      sogKn: 14.6,
      cogDeg: 274.5,
      headingDeg: 275,
      source: 'local_station',
      stationId: 'stn_abc123',
      heardAtUtc: new Date(t0).toISOString(),
    });

    // 2. 2-part Type 5 arrives 30s later -> merges static fields while keeping dynamic coords & speed
    const p1 = '!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D';
    const p2 = '!AIVDM,2,2,3,B,88888888880,2*24';
    ingestHeardNmeaSentences([p1, p2], { stationId: 'stn_abc123', nowMs: t1 });
    expect(notifications).toHaveBeenCalledTimes(2);

    const merged = getHeardShipsSnapshot();
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      mmsi: '351759000',
      imo: '9134270',
      name: 'EVER DIADEM',
      shipType: 70,
      sogKn: 14.6,
      headingDeg: 275,
      source: 'local_station',
      stationId: 'stn_abc123',
      heardAtUtc: new Date(t1).toISOString(),
    });
    expect(merged[0].lat).toBeCloseTo(38.4125, 3);
    expect(merged[0].lon).toBeCloseTo(26.3211, 3);

    // 3. Type 24A + 24B + dynamic for Class B vessel
    const t24A = '!AIVDM,1,1,,A,H42O55i18tMET00000000000000,2*6D';
    const t24B = '!AIVDM,1,1,,A,H42O55lti4hhhilD3nink000?050,0*40';
    ingestHeardNmeaSentences([t24A, t24B], { stationId: 'stn_abc123', nowMs: t1 + 5_000 });
    expect(getHeardShipsSnapshot().map((s) => s.mmsi)).toEqual(['271041815', '351759000']);
    expect(getHeardShipsSnapshot()[0].name).toBe('PROGUY');

    unsubscribe();
    clearHeardShips();
    expect(notifications).toHaveBeenCalledTimes(3); // no call after unsubscribe
    expect(getHeardShipsSnapshot()).toHaveLength(0);
  });

  it('prunes vessels older than TTL and caps at maxVessels sorted by freshest heardAtUtc', () => {
    const baseMs = Date.UTC(2026, 11, 25, 19, 0, 0);
    const oldSent = makeType1Sentence({ mmsi: 271000001, lat: 38.1, lon: 26.1, sogKn: 10.0 });
    const midSent = makeType1Sentence({ mmsi: 271000002, lat: 38.2, lon: 26.2, sogKn: 11.0 });
    const freshSent = makeType1Sentence({ mmsi: 271000003, lat: 38.3, lon: 26.3, sogKn: 12.0 });

    ingestHeardNmeaSentences([oldSent], { nowMs: baseMs, ttlMs: 15 * 60_000 });
    ingestHeardNmeaSentences([midSent], { nowMs: baseMs + 10 * 60_000, ttlMs: 15 * 60_000 });
    // At baseMs + 16 min, oldSent is 16 min old (> 15 min TTL) and MUST be dropped!
    ingestHeardNmeaSentences([freshSent], { nowMs: baseMs + 16 * 60_000, ttlMs: 15 * 60_000 });

    expect(getHeardShipsSnapshot().map((s) => s.mmsi)).toEqual(['271000003', '271000002']);

    // Cap test: keep only 2 freshest when a 4th arrives with maxVessels=2
    const newestSent = makeType1Sentence({ mmsi: 271000004, lat: 38.4, lon: 26.4, sogKn: 13.0 });
    ingestHeardNmeaSentences([newestSent], {
      nowMs: baseMs + 17 * 60_000,
      ttlMs: 15 * 60_000,
      maxVessels: 2,
    });
    expect(getHeardShipsSnapshot().map((s) => s.mmsi)).toEqual(['271000004', '271000003']);
  });

  it('refreshes heard ships from GET /api/v1/desktop/station/heard via refreshHeardShipsFromDesktop', async () => {
    const t0 = '2026-12-25T19:15:00.000Z';
    const fetcher = vi.fn(async (url: string) => {
      expect(url).toBe('/api/v1/desktop/station/heard');
      return new Response(
        JSON.stringify({
          ok: true,
          station_id: 'stn_0123456789abcdef01234567',
          fetched_at_utc: t0,
          sentences: [
            { raw: '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C', received_utc: t0 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const ships = await refreshHeardShipsFromDesktop({ fetcher });
    expect(ships).toHaveLength(1);
    expect(ships[0]).toMatchObject({
      mmsi: '477553000',
      stationId: 'stn_0123456789abcdef01234567',
      source: 'local_station',
      heardAtUtc: t0,
    });
  });
});

describe('Paket S (C1.3) — Desktop Station Bridge IPC Helpers (src/network/stationDesktopBridge.ts)', () => {
  it('preserves buildDesktopStationCommands backward compatibility and gates visibility to Tauri runtime', () => {
    const plan = buildDesktopStationCommands();
    expect(plan.aisCatcherArgs).toEqual(['-u', '127.0.0.1', '10110', '-q']);
    expect(plan.stationForwarderArgs).toContain('--flush-ms');
    expect(isNativeStationVisible()).toBe(false);

    (globalThis as { isTauri?: boolean }).isTauri = true;
    expect(isNativeStationVisible()).toBe(true);
  });

  it('calls status, ports, start (>=10s flush), stop, and signed register-payload -> register flow', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url === '/api/v1/desktop/station/status') {
        return new Response(
          JSON.stringify({
            ok: true,
            running: false,
            station_id: 'stn_111111111111111111111111',
            batches_sent: 4,
            sentences_received: 120,
            last_flush_utc: '2026-12-25T19:00:00.000Z',
            last_error: null,
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/desktop/station/ports') {
        return new Response(
          JSON.stringify({
            ok: true,
            ports: [{ port_name: 'COM4', manufacturer: 'FTDI', product: 'AIS USB' }],
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/desktop/station/start') {
        const body = JSON.parse(String(init?.body)) as { flush_ms: number; mode: string };
        expect(body.flush_ms).toBeGreaterThanOrEqual(10_000);
        expect(body.mode).toBe('udp');
        return new Response(
          JSON.stringify({
            ok: true,
            running: true,
            station_id: 'stn_111111111111111111111111',
            batches_sent: 4,
            sentences_received: 120,
            last_flush_utc: '2026-12-25T19:00:00.000Z',
            last_error: null,
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/desktop/station/stop') {
        return new Response(
          JSON.stringify({
            ok: true,
            running: false,
            station_id: 'stn_111111111111111111111111',
            batches_sent: 5,
            sentences_received: 150,
            last_flush_utc: '2026-12-25T19:01:00.000Z',
            last_error: null,
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/desktop/station/register-payload') {
        return new Response(
          JSON.stringify({
            ok: true,
            payload: {
              pubkey_hex: 'a'.repeat(64),
              timestamp_utc: '2026-12-25T19:02:00.000Z',
              signature_hex: 'b'.repeat(128),
              station_id: 'stn_111111111111111111111111',
            },
          }),
          { status: 200 }
        );
      }
      if (url === '/api/v1/desktop/station/register') {
        expect(init?.credentials).toBe('include');
        const body = JSON.parse(String(init?.body)) as {
          pubkey_hex: string;
          signature_hex: string;
        };
        expect(body.pubkey_hex).toBe('a'.repeat(64));
        expect(body.signature_hex).toBe('b'.repeat(128));
        return new Response(
          JSON.stringify({
            ok: true,
            station_id: 'stn_111111111111111111111111',
            linked_company: true,
            registered_utc: '2026-12-25T19:02:01.000Z',
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });

    const st = await fetchDesktopStationStatus(fetcher);
    expect(st.running).toBe(false);
    expect(st.batches_sent).toBe(4);

    const ports = await fetchDesktopSerialPorts(fetcher);
    expect(ports.ports).toHaveLength(1);
    expect(ports.ports[0].port_name).toBe('COM4');

    const started = await startDesktopStation({ mode: 'udp', flush_ms: 2_000 }, fetcher);
    expect(started.running).toBe(true);

    const stopped = await stopDesktopStation(fetcher);
    expect(stopped.running).toBe(false);

    const link = await linkDesktopStationToCompany({ fetcher });
    expect(link).toMatchObject({
      ok: true,
      station_id: 'stn_111111111111111111111111',
      linked_company: true,
    });
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/desktop/station/status',
      '/api/v1/desktop/station/ports',
      '/api/v1/desktop/station/start',
      '/api/v1/desktop/station/stop',
      '/api/v1/desktop/station/register-payload',
      '/api/v1/desktop/station/register',
    ]);
  });
});
