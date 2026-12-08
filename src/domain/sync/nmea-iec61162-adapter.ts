/**
 * CAELUS OS · Dalga 2 · Modül 10 — NMEA 0183 / 2000 (IEC 61162-1 / -3 / -450) Köprüüstü Adaptörü
 *
 * Desteklenen cümleler ve çerçeveler:
 *   • IEC 61162-1 / NMEA 0183 v4.11 (XOR sağlama toplamı + isteğe bağlı IEC 61162-450 `\...*HH\` etiket bloğu):
 *       - `$xxGGA` : Küresel Konumlandırma Sabitleme Verisi (enlem, boylam, kalite, uydu, HDOP, irtifa)
 *       - `$xxRMC` : Önerilen Asgari GNSS Verisi (UTC tarih/saat, durum, konum, SOG, COG, manyetik sapma)
 *       - `$xxVHW` : Suya Göre Hız (STW) ve Pruva (gerçek / manyetik)
 *       - `$xxMWV` : Rüzgâr Açısı ve Hızı (bağıl R / gerçek T; kn, m/s, km/sa, kara mili → knot)
 *       - `$xxDBT` : Transdüser Altı Derinlik (feet, metre, kulaç)
 *       - `!AIVDM` / `!AIVDO` : ITU-R M.1371-5 6-bit zırhlı AIS (çok parçalı birleştirme dahil;
 *         Tip 1/2/3 Sınıf A konum, Tip 5 Sınıf A statik/sefer, Tip 18 Sınıf B konum, Tip 24 Sınıf B statik)
 *   • IEC 61162-3 / NMEA 2000 ikili PGN çözücü + `$PCDIN` sarmalayıcı:
 *       - PGN 129025 (Hızlı Konum), 129026 (COG/SOG), 127250 (Pruva),
 *         128259 (STW), 128267 (Su Derinliği), 130306 (Rüzgâr)
 *   • `.nmea` kayıt oynatıcı (anlık deterministik toplu ayrıştırma + zaman ölçekli canlı akış) ve
 *     `ais-spoofing-detector.ts` için doğrudan `AisFix[]` üretimi.
 */
import { MPS_PER_KNOT } from '../math/geo';
import { roundTo } from '../math/stats';
import { pickLocaleText } from '../../i18n/activeLocale';
import type { AisFix } from './ais-spoofing-detector';

const RAD_TO_DEG = 180 / Math.PI;

// ───────────────────────── Sağlama Toplamı & Çerçeve ─────────────────────────

export function computeNmeaXorChecksum(body: string): number {
  let xor = 0;
  for (let i = 0; i < body.length; i++) xor ^= body.charCodeAt(i);
  return xor & 0xff;
}

export function formatNmeaChecksum(xor: number): string {
  return (xor & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

/** Verilen gövdeden (`$`/`!` ve `*` hariç) geçerli NMEA cümlesi üretir. */
export function buildNmeaSentence(body: string, prefix: '$' | '!' = '$'): string {
  return `${prefix}${body}*${formatNmeaChecksum(computeNmeaXorChecksum(body))}`;
}

export interface TagBlockMetadata {
  source?: string;
  timestampMs?: number;
  raw: Record<string, string>;
}

function parseTagBlock(block: string): { ok: true; meta: TagBlockMetadata } | { ok: false; error: string } {
  const star = block.lastIndexOf('*');
  if (star < 0 || star + 3 !== block.length) {
    return {
      ok: false,
      error: pickLocaleText({
        tr: 'IEC 61162-450 etiket bloğu sağlama toplamı eksik',
        en: 'Missing IEC 61162-450 tag block checksum',
      }),
    };
  }
  const body = block.slice(0, star);
  const expected = parseInt(block.slice(star + 1), 16);
  if (Number.isNaN(expected) || computeNmeaXorChecksum(body) !== expected) {
    return {
      ok: false,
      error: pickLocaleText({
        tr: 'IEC 61162-450 etiket bloğu sağlama toplamı hatalı',
        en: 'Invalid IEC 61162-450 tag block checksum',
      }),
    };
  }
  const raw: Record<string, string> = {};
  for (const part of body.split(',')) {
    const idx = part.indexOf(':');
    if (idx > 0) raw[part.slice(0, idx)] = part.slice(idx + 1);
  }
  let timestampMs: number | undefined;
  if (raw.c) {
    const n = Number(raw.c);
    if (Number.isFinite(n) && n > 0) {
      timestampMs = n < 1e11 ? n * 1000 : n;
    }
  }
  return { ok: true, meta: { source: raw.s, timestampMs, raw } };
}

// ───────────────────────── NMEA Koordinat & Saat Yardımcıları ─────────────────────────

/** `ddmm.mmmm` (enlem) veya `dddmm.mmmm` (boylam) → işaretli ondalık derece. */
export function parseNmeaLatLon(rawCoord: string, hemi: string, isLat: boolean): number | null {
  if (!rawCoord || !hemi) return null;
  const degDigits = isLat ? 2 : 3;
  if (rawCoord.length < degDigits + 2) return null;
  const deg = Number(rawCoord.slice(0, degDigits));
  const min = Number(rawCoord.slice(degDigits));
  if (!Number.isFinite(deg) || !Number.isFinite(min) || min < 0 || min >= 60) return null;
  const abs = deg + min / 60;
  if (isLat && abs > 90) return null;
  if (!isLat && abs > 180) return null;
  const h = hemi.toUpperCase();
  if (isLat && h !== 'N' && h !== 'S') return null;
  if (!isLat && h !== 'E' && h !== 'W') return null;
  return h === 'S' || h === 'W' ? -abs : abs;
}

export function parseNmeaUtcTime(
  hhmmss: string,
  ddmmyy?: string,
  referenceDateMs = Date.UTC(2026, 0, 1)
): { utcTimeOfDayMs: number; timestampMs: number } | null {
  const m = hhmmss.match(/^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  if (hh > 23 || mm > 59 || ss >= 60) return null;
  const todMs = Math.round(((hh * 3600 + mm * 60 + ss) * 1000));
  if (ddmmyy && /^\d{6}$/.test(ddmmyy)) {
    const day = Number(ddmmyy.slice(0, 2));
    const mon = Number(ddmmyy.slice(2, 4));
    const yy = Number(ddmmyy.slice(4, 6));
    const year = yy >= 80 ? 1900 + yy : 2000 + yy;
    const base = Date.UTC(year, mon - 1, day);
    return { utcTimeOfDayMs: todMs, timestampMs: base + todMs };
  }
  const refDayStart = Math.floor(referenceDateMs / 86_400_000) * 86_400_000;
  return { utcTimeOfDayMs: todMs, timestampMs: refDayStart + todMs };
}

function optNum(s: string | undefined): number | null {
  if (s === undefined || s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// ───────────────────────── Ayrıştırılmış Mesaj Tipleri ─────────────────────────

export interface GgaSentence {
  kind: 'GGA';
  talker: string;
  timestampMs: number | null;
  lat: number | null;
  lon: number | null;
  fixQuality: number;
  satellites: number;
  hdop: number | null;
  altitudeMeters: number | null;
  geoidSeparationMeters: number | null;
}

export interface RmcSentence {
  kind: 'RMC';
  talker: string;
  status: 'A' | 'V';
  timestampMs: number | null;
  lat: number | null;
  lon: number | null;
  sogKnots: number | null;
  cogDeg: number | null;
  magneticVariationDeg: number | null;
  modeIndicator: string | null;
}

export interface VhwSentence {
  kind: 'VHW';
  talker: string;
  headingTrueDeg: number | null;
  headingMagneticDeg: number | null;
  stwKnots: number | null;
  stwKmh: number | null;
}

export interface MwvSentence {
  kind: 'MWV';
  talker: string;
  windAngleDeg: number | null;
  reference: 'R' | 'T';
  rawSpeed: number | null;
  rawUnit: 'K' | 'M' | 'N' | 'S';
  speedKnots: number | null;
  valid: boolean;
}

export interface DbtSentence {
  kind: 'DBT';
  talker: string;
  depthFeet: number | null;
  depthMeters: number | null;
  depthFathoms: number | null;
}

export interface AisPositionPayload {
  aisKind: 'position';
  messageType: 1 | 2 | 3 | 18;
  mmsi: string;
  navStatus: number | null;
  rotSensor: number | null;
  sogKnots: number | null;
  positionAccuracyHigh: boolean;
  lat: number | null;
  lon: number | null;
  cogDeg: number | null;
  trueHeadingDeg: number | null;
  utcSecond: number | null;
}

export interface AisStaticPayload {
  aisKind: 'static';
  messageType: 5 | 24;
  mmsi: string;
  imo: string | null;
  callSign: string | null;
  vesselName: string | null;
  shipType: number | null;
  loaMeters: number | null;
  beamMeters: number | null;
  draughtMeters: number | null;
  destination: string | null;
}

export interface AisFragmentPending {
  kind: 'AIVDM_FRAGMENT';
  talker: string;
  seqId: string;
  fragmentNumber: number;
  fragmentCount: number;
}

export interface AisDecodedSentence {
  kind: 'AIVDM';
  talker: string;
  ownVessel: boolean;
  channel: string;
  ais: AisPositionPayload | AisStaticPayload | { aisKind: 'unsupported'; messageType: number; mmsi: string };
}

export type Nmea2000Decoded =
  | { pgn: 129025; name: 'PositionRapidUpdate'; lat: number; lon: number }
  | { pgn: 129026; name: 'CogSogRapidUpdate'; cogDeg: number | null; sogKnots: number | null }
  | { pgn: 127250; name: 'VesselHeading'; headingDeg: number | null; reference: 'true' | 'magnetic' }
  | { pgn: 128259; name: 'SpeedWaterReferenced'; stwKnots: number | null; sogKnots: number | null }
  | { pgn: 128267; name: 'WaterDepth'; depthBelowTransducerM: number | null; offsetM: number | null }
  | { pgn: 130306; name: 'WindData'; windSpeedKnots: number | null; windAngleDeg: number | null; reference: 'apparent' | 'true' };

export interface Nmea2000Sentence {
  kind: 'N2K_PGN';
  sourceAddress: number;
  timestampRaw: number;
  decoded: Nmea2000Decoded;
}

export type ParsedNmeaMessage =
  | GgaSentence
  | RmcSentence
  | VhwSentence
  | MwvSentence
  | DbtSentence
  | AisFragmentPending
  | AisDecodedSentence
  | Nmea2000Sentence;

export type NmeaParseOutcome =
  | { ok: true; message: ParsedNmeaMessage; tag?: TagBlockMetadata }
  | { ok: false; reason: 'EmptyOrComment' | 'MalformedFrame' | 'ChecksumMismatch' | 'UnsupportedSentence' | 'InvalidPayload'; detail: string };

// ───────────────────────── ITU-R M.1371-5 6-Bit AIS Çözücü ─────────────────────────

export function armorToSixBitStream(payload: string, fillBits: number): Uint8Array | null {
  if (fillBits < 0 || fillBits > 5) return null;
  const totalBits = payload.length * 6 - fillBits;
  if (totalBits <= 0) return null;
  const bits = new Uint8Array(totalBits);
  let k = 0;
  for (let i = 0; i < payload.length; i++) {
    let v = payload.charCodeAt(i) - 48;
    if (v < 0) return null;
    if (v > 40) v -= 8;
    if (v < 0 || v > 63) return null;
    for (let b = 5; b >= 0 && k < totalBits; b--) {
      bits[k++] = (v >> b) & 1;
    }
  }
  return bits;
}

/** Test ve simülasyon üretimi için bit dizisini ITU-R M.1371 6-bit zırhlı ASCII'ye kodlar. */
export function sixBitStreamToArmor(bits: Uint8Array): { payload: string; fillBits: number } {
  const fillBits = (6 - (bits.length % 6)) % 6;
  let payload = '';
  for (let i = 0; i < bits.length; i += 6) {
    let v = 0;
    for (let b = 0; b < 6; b++) {
      v = (v << 1) | (i + b < bits.length ? bits[i + b] & 1 : 0);
    }
    payload += String.fromCharCode(v < 40 ? v + 48 : v + 56);
  }
  return { payload, fillBits };
}

function readUint(bits: Uint8Array, start: number, len: number): number {
  let v = 0;
  for (let i = 0; i < len; i++) {
    v = v * 2 + (bits[start + i] ?? 0);
  }
  return v;
}

function readInt(bits: Uint8Array, start: number, len: number): number {
  const u = readUint(bits, start, len);
  const signBit = Math.pow(2, len - 1);
  return u >= signBit ? u - signBit * 2 : u;
}

function readAisString(bits: Uint8Array, start: number, chars: number): string {
  let out = '';
  for (let i = 0; i < chars; i++) {
    const idx = readUint(bits, start + i * 6, 6);
    // ITU-R M.1371 Tablo 47: 0..31 -> '@'(64)..'_'(95), 32..63 -> ' '(32)..'?'(63)
    const ch = idx < 32 ? String.fromCharCode(idx + 64) : String.fromCharCode(idx);
    out += ch;
  }
  return out.replace(/@+$/g, '').trim();
}

export function decodeAisBitStream(bits: Uint8Array): AisDecodedSentence['ais'] | null {
  if (bits.length < 38) return null;
  const msgType = readUint(bits, 0, 6);
  const mmsi = String(readUint(bits, 8, 30)).padStart(9, '0');

  if ((msgType === 1 || msgType === 2 || msgType === 3) && bits.length >= 143) {
    const navStatus = readUint(bits, 38, 4);
    const rotRaw = readInt(bits, 42, 8);
    const sogRaw = readUint(bits, 50, 10);
    const posAcc = readUint(bits, 60, 1) === 1;
    const lonRaw = readInt(bits, 61, 28);
    const latRaw = readInt(bits, 89, 27);
    const cogRaw = readUint(bits, 116, 12);
    const hdgRaw = readUint(bits, 128, 9);
    const secRaw = readUint(bits, 137, 6);
    const lon = lonRaw === 0x6791ac0 || Math.abs(lonRaw / 600_000) > 180 ? null : lonRaw / 600_000;
    const lat = latRaw === 0x3412140 || Math.abs(latRaw / 600_000) > 90 ? null : latRaw / 600_000;
    return {
      aisKind: 'position',
      messageType: msgType,
      mmsi,
      navStatus: navStatus === 15 ? null : navStatus,
      rotSensor: rotRaw === -128 ? null : rotRaw,
      sogKnots: sogRaw >= 1023 ? null : sogRaw / 10,
      positionAccuracyHigh: posAcc,
      lat,
      lon,
      cogDeg: cogRaw >= 3600 ? null : cogRaw / 10,
      trueHeadingDeg: hdgRaw >= 511 ? null : hdgRaw,
      utcSecond: secRaw >= 60 ? null : secRaw,
    };
  }

  if (msgType === 18 && bits.length >= 134) {
    const sogRaw = readUint(bits, 46, 10);
    const posAcc = readUint(bits, 56, 1) === 1;
    const lonRaw = readInt(bits, 57, 28);
    const latRaw = readInt(bits, 85, 27);
    const cogRaw = readUint(bits, 112, 12);
    const hdgRaw = readUint(bits, 124, 9);
    const secRaw = bits.length >= 139 ? readUint(bits, 133, 6) : 60;
    return {
      aisKind: 'position',
      messageType: 18,
      mmsi,
      navStatus: null,
      rotSensor: null,
      sogKnots: sogRaw >= 1023 ? null : sogRaw / 10,
      positionAccuracyHigh: posAcc,
      lat: Math.abs(latRaw / 600_000) > 90 ? null : latRaw / 600_000,
      lon: Math.abs(lonRaw / 600_000) > 180 ? null : lonRaw / 600_000,
      cogDeg: cogRaw >= 3600 ? null : cogRaw / 10,
      trueHeadingDeg: hdgRaw >= 511 ? null : hdgRaw,
      utcSecond: secRaw >= 60 ? null : secRaw,
    };
  }

  if (msgType === 5 && bits.length >= 422) {
    const imoNum = readUint(bits, 40, 30);
    const callSign = readAisString(bits, 70, 7) || null;
    const vesselName = readAisString(bits, 112, 20) || null;
    const shipType = readUint(bits, 232, 8);
    const dimA = readUint(bits, 240, 9);
    const dimB = readUint(bits, 249, 9);
    const dimC = readUint(bits, 258, 6);
    const dimD = readUint(bits, 264, 6);
    const draughtRaw = readUint(bits, 294, 8);
    const destination = readAisString(bits, 302, 20) || null;
    return {
      aisKind: 'static',
      messageType: 5,
      mmsi,
      imo: imoNum > 0 ? String(imoNum).padStart(7, '0') : null,
      callSign,
      vesselName,
      shipType: shipType === 0 ? null : shipType,
      loaMeters: dimA + dimB > 0 ? dimA + dimB : null,
      beamMeters: dimC + dimD > 0 ? dimC + dimD : null,
      draughtMeters: draughtRaw > 0 ? draughtRaw / 10 : null,
      destination,
    };
  }

  if (msgType === 24 && bits.length >= 160) {
    const part = readUint(bits, 38, 2);
    if (part === 0) {
      return {
        aisKind: 'static',
        messageType: 24,
        mmsi,
        imo: null,
        callSign: null,
        vesselName: readAisString(bits, 40, 20) || null,
        shipType: null,
        loaMeters: null,
        beamMeters: null,
        draughtMeters: null,
        destination: null,
      };
    }
    if (part === 1 && bits.length >= 162) {
      const shipType = readUint(bits, 40, 8);
      const callSign = readAisString(bits, 90, 7) || null;
      const dimA = readUint(bits, 132, 9);
      const dimB = readUint(bits, 141, 9);
      const dimC = readUint(bits, 150, 6);
      const dimD = readUint(bits, 156, 6);
      return {
        aisKind: 'static',
        messageType: 24,
        mmsi,
        imo: null,
        callSign,
        vesselName: null,
        shipType: shipType === 0 ? null : shipType,
        loaMeters: dimA + dimB > 0 ? dimA + dimB : null,
        beamMeters: dimC + dimD > 0 ? dimC + dimD : null,
        draughtMeters: null,
        destination: null,
      };
    }
  }

  return { aisKind: 'unsupported', messageType: msgType, mmsi };
}

/** Test/simülasyon için Sınıf A Tip 1 AIS `!AIVDM` cümlesi üretir. */
export function encodeAisType1Sentence(input: {
  mmsi: string;
  lat: number;
  lon: number;
  sogKnots: number;
  cogDeg: number;
  trueHeadingDeg?: number;
  navStatus?: number;
  utcSecond?: number;
  channel?: 'A' | 'B';
}): string {
  const bits = new Uint8Array(168);
  const writeUint = (start: number, len: number, val: number) => {
    let u = Math.max(0, Math.round(val));
    for (let i = len - 1; i >= 0; i--) {
      bits[start + i] = u & 1;
      u = Math.floor(u / 2);
    }
  };
  const writeInt = (start: number, len: number, val: number) => {
    const r = Math.round(val);
    const mod = Math.pow(2, len);
    writeUint(start, len, r < 0 ? mod + r : r);
  };
  writeUint(0, 6, 1);
  writeUint(6, 2, 0);
  writeUint(8, 30, Number(input.mmsi));
  writeUint(38, 4, input.navStatus ?? 0);
  writeInt(42, 8, -128);
  writeUint(50, 10, Math.min(1022, Math.round(input.sogKnots * 10)));
  writeUint(60, 1, 1);
  writeInt(61, 28, Math.round(input.lon * 600_000));
  writeInt(89, 27, Math.round(input.lat * 600_000));
  writeUint(116, 12, Math.round(((input.cogDeg % 360) + 360) % 360 * 10));
  writeUint(128, 9, input.trueHeadingDeg !== undefined ? Math.round(input.trueHeadingDeg) : 511);
  writeUint(137, 6, input.utcSecond ?? 0);
  const { payload, fillBits } = sixBitStreamToArmor(bits);
  return buildNmeaSentence(`AIVDM,1,1,,${input.channel ?? 'A'},${payload},${fillBits}`, '!');
}

// ───────────────────────── IEC 61162-3 / NMEA 2000 PGN Çözücü ─────────────────────────

export function decodeNmea2000Pgn(pgn: number, data: Uint8Array): Nmea2000Decoded | null {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (pgn === 129025 && data.byteLength >= 8) {
    const latRaw = dv.getInt32(0, true);
    const lonRaw = dv.getInt32(4, true);
    if (latRaw === 0x7fffffff || lonRaw === 0x7fffffff) return null;
    return { pgn: 129025, name: 'PositionRapidUpdate', lat: latRaw * 1e-7, lon: lonRaw * 1e-7 };
  }
  if (pgn === 129026 && data.byteLength >= 8) {
    const cogRaw = dv.getUint16(2, true);
    const sogRaw = dv.getUint16(4, true);
    return {
      pgn: 129026,
      name: 'CogSogRapidUpdate',
      cogDeg: cogRaw === 0xffff ? null : roundTo(cogRaw * 1e-4 * RAD_TO_DEG, 2),
      sogKnots: sogRaw === 0xffff ? null : roundTo((sogRaw * 0.01) / MPS_PER_KNOT, 2),
    };
  }
  if (pgn === 127250 && data.byteLength >= 8) {
    const hdgRaw = dv.getUint16(1, true);
    const refBits = data[7] & 0x03;
    return {
      pgn: 127250,
      name: 'VesselHeading',
      headingDeg: hdgRaw === 0xffff ? null : roundTo(hdgRaw * 1e-4 * RAD_TO_DEG, 2),
      reference: refBits === 1 ? 'magnetic' : 'true',
    };
  }
  if (pgn === 128259 && data.byteLength >= 5) {
    const stwRaw = dv.getUint16(1, true);
    const sogRaw = dv.getUint16(3, true);
    return {
      pgn: 128259,
      name: 'SpeedWaterReferenced',
      stwKnots: stwRaw === 0xffff ? null : roundTo((stwRaw * 0.01) / MPS_PER_KNOT, 2),
      sogKnots: sogRaw === 0xffff ? null : roundTo((sogRaw * 0.01) / MPS_PER_KNOT, 2),
    };
  }
  if (pgn === 128267 && data.byteLength >= 7) {
    const depthRaw = dv.getUint32(1, true);
    const offRaw = dv.getInt16(5, true);
    return {
      pgn: 128267,
      name: 'WaterDepth',
      depthBelowTransducerM: depthRaw === 0xffffffff ? null : roundTo(depthRaw * 0.01, 2),
      offsetM: offRaw === 0x7fff ? null : roundTo(offRaw * 0.001, 3),
    };
  }
  if (pgn === 130306 && data.byteLength >= 6) {
    const spdRaw = dv.getUint16(1, true);
    const angRaw = dv.getUint16(3, true);
    const ref = data[5] & 0x07;
    return {
      pgn: 130306,
      name: 'WindData',
      windSpeedKnots: spdRaw === 0xffff ? null : roundTo((spdRaw * 0.01) / MPS_PER_KNOT, 2),
      windAngleDeg: angRaw === 0xffff ? null : roundTo(angRaw * 1e-4 * RAD_TO_DEG, 2),
      reference: ref === 2 ? 'apparent' : 'true',
    };
  }
  return null;
}

// ───────────────────────── Durumlu NMEA Akış Ayrıştırıcı ─────────────────────────

interface MultipartState {
  count: number;
  parts: Map<number, { payload: string; fillBits: number }>;
  channel: string;
}

function windToKnots(speed: number, unit: 'K' | 'M' | 'N' | 'S'): number {
  switch (unit) {
    case 'N':
      return speed;
    case 'M':
      return speed / MPS_PER_KNOT;
    case 'K':
      return speed / 1.852;
    case 'S':
      return (speed * 1609.344) / 1852;
  }
}

export class NmeaBridgeParser {
  private readonly aisBuffer = new Map<string, MultipartState>();
  private currentDateMs: number;

  constructor(options: { initialDateMs?: number } = {}) {
    this.currentDateMs = options.initialDateMs ?? Date.UTC(2026, 0, 1);
  }

  parseLine(rawLine: string): NmeaParseOutcome {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      return { ok: false, reason: 'EmptyOrComment', detail: pickLocaleText({ tr: 'Boş veya yorum satırı', en: 'Empty or comment line' }) };
    }

    let tag: TagBlockMetadata | undefined;
    if (line.startsWith('\\')) {
      const endSlash = line.indexOf('\\', 1);
      if (endSlash < 0) {
        return {
          ok: false,
          reason: 'MalformedFrame',
          detail: pickLocaleText({ tr: 'Kapanmamış IEC 61162-450 etiket bloğu', en: 'Unclosed IEC 61162-450 tag block' }),
        };
      }
      const tb = parseTagBlock(line.slice(1, endSlash));
      if (!tb.ok) return { ok: false, reason: 'ChecksumMismatch', detail: tb.error };
      tag = tb.meta;
      if (tag.timestampMs !== undefined) this.currentDateMs = tag.timestampMs;
      line = line.slice(endSlash + 1).trim();
    }

    const prefix = line[0];
    if (prefix !== '$' && prefix !== '!') {
      return {
        ok: false,
        reason: 'MalformedFrame',
        detail: pickLocaleText({ tr: `Geçersiz başlangıç karakteri: "${prefix}"`, en: `Invalid start character: "${prefix}"` }),
      };
    }
    const starIdx = line.lastIndexOf('*');
    if (starIdx < 0 || starIdx + 3 > line.length) {
      return {
        ok: false,
        reason: 'MalformedFrame',
        detail: pickLocaleText({ tr: 'Sağlama toplamı (*HH) eksik', en: 'Missing checksum (*HH)' }),
      };
    }
    const hex = line.slice(starIdx + 1, starIdx + 3);
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) {
      return {
        ok: false,
        reason: 'MalformedFrame',
        detail: pickLocaleText({ tr: `Geçersiz onaltılık sağlama toplamı: "${hex}"`, en: `Invalid hexadecimal checksum: "${hex}"` }),
      };
    }
    const body = line.slice(1, starIdx);
    const actualXor = computeNmeaXorChecksum(body);
    const expectedXor = parseInt(hex, 16);
    if (actualXor !== expectedXor) {
      return {
        ok: false,
        reason: 'ChecksumMismatch',
        detail: pickLocaleText({
          tr: `XOR uyuşmazlığı: beklenen ${formatNmeaChecksum(actualXor)}, gelen ${hex.toUpperCase()}`,
          en: `XOR checksum mismatch: expected ${formatNmeaChecksum(actualXor)}, got ${hex.toUpperCase()}`,
        }),
      };
    }

    const f = body.split(',');
    const header = f[0];
    if (header.length < 5) {
      return {
        ok: false,
        reason: 'MalformedFrame',
        detail: pickLocaleText({ tr: `Kısa adres alanı: "${header}"`, en: `Short address field: "${header}"` }),
      };
    }

    // NMEA 2000 SeaSmart kapsülü: $PCDIN,pgnHex,tsHex,srcHex,dataHex*CC
    if (header === 'PCDIN') {
      if (f.length < 5) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'PCDIN alanları eksik', en: 'Missing PCDIN fields' }) };
      }
      const pgn = parseInt(f[1], 16);
      const ts = parseInt(f[2], 16);
      const src = parseInt(f[3], 16);
      const hexData = f[4];
      if (Number.isNaN(pgn) || hexData.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(hexData)) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'PCDIN ikili verisi geçersiz', en: 'Invalid PCDIN binary payload' }) };
      }
      const bytes = new Uint8Array(hexData.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hexData.slice(i * 2, i * 2 + 2), 16);
      const decoded = decodeNmea2000Pgn(pgn, bytes);
      if (!decoded) {
        return { ok: false, reason: 'UnsupportedSentence', detail: pickLocaleText({ tr: `Desteklenmeyen PGN: ${pgn}`, en: `Unsupported PGN: ${pgn}` }) };
      }
      return { ok: true, message: { kind: 'N2K_PGN', sourceAddress: src, timestampRaw: ts, decoded }, tag };
    }

    const talker = header.slice(0, 2);
    const formatter = header.slice(2);

    if (prefix === '!' && (formatter === 'VDM' || formatter === 'VDO')) {
      if (f.length < 7) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'AIVDM alan sayısı yetersiz', en: 'Insufficient AIVDM fields' }) };
      }
      const fragCount = Number(f[1]);
      const fragNum = Number(f[2]);
      const seqId = f[3] || '0';
      const channel = f[4] || '';
      const payload = f[5];
      const fillBits = Number(f[6]);
      if (!Number.isInteger(fragCount) || fragCount < 1 || fragCount > 9 || !Number.isInteger(fragNum) || fragNum < 1 || fragNum > fragCount) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'AIVDM parça numarası geçersiz', en: 'Invalid AIVDM fragment number' }) };
      }
      let combinedPayload = payload;
      let finalFill = fillBits;
      if (fragCount > 1) {
        const key = `${talker}:${formatter}:${seqId}:${channel}`;
        let st = this.aisBuffer.get(key);
        if (!st || fragNum === 1 || st.count !== fragCount) {
          st = { count: fragCount, parts: new Map(), channel };
          this.aisBuffer.set(key, st);
        }
        st.parts.set(fragNum, { payload, fillBits });
        if (st.parts.size < fragCount) {
          return {
            ok: true,
            message: { kind: 'AIVDM_FRAGMENT', talker, seqId, fragmentNumber: fragNum, fragmentCount: fragCount },
            tag,
          };
        }
        this.aisBuffer.delete(key);
        combinedPayload = '';
        for (let p = 1; p <= fragCount; p++) {
          const part = st.parts.get(p);
          if (!part) {
            return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'Eksik AIVDM parçası', en: 'Missing AIVDM fragment' }) };
          }
          combinedPayload += part.payload;
          if (p === fragCount) finalFill = part.fillBits;
        }
      }
      const bits = armorToSixBitStream(combinedPayload, finalFill);
      if (!bits) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'AIVDM 6-bit zırh çözümü başarısız', en: 'AIVDM 6-bit armor decoding failed' }) };
      }
      const ais = decodeAisBitStream(bits);
      if (!ais) {
        return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'AIS bit akışı çok kısa', en: 'AIS bit stream too short' }) };
      }
      return { ok: true, message: { kind: 'AIVDM', talker, ownVessel: formatter === 'VDO', channel, ais }, tag };
    }

    switch (formatter) {
      case 'GGA': {
        if (f.length < 15) {
          return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'GGA alan sayısı < 15', en: 'GGA field count < 15' }) };
        }
        const time = f[1] ? parseNmeaUtcTime(f[1], undefined, this.currentDateMs) : null;
        const fixQuality = optNum(f[6]) ?? 0;
        const lat = parseNmeaLatLon(f[2], f[3], true);
        const lon = parseNmeaLatLon(f[4], f[5], false);
        return {
          ok: true,
          tag,
          message: {
            kind: 'GGA',
            talker,
            timestampMs: tag?.timestampMs ?? time?.timestampMs ?? null,
            lat,
            lon,
            fixQuality,
            satellites: optNum(f[7]) ?? 0,
            hdop: optNum(f[8]),
            altitudeMeters: optNum(f[9]),
            geoidSeparationMeters: optNum(f[11]),
          },
        };
      }
      case 'RMC': {
        if (f.length < 12) {
          return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'RMC alan sayısı < 12', en: 'RMC field count < 12' }) };
        }
        const status = f[2] === 'A' ? 'A' : 'V';
        const time = f[1] ? parseNmeaUtcTime(f[1], f[9] || undefined, this.currentDateMs) : null;
        if (time) this.currentDateMs = time.timestampMs;
        const magAbs = optNum(f[10]);
        const magSign = f[11] === 'W' ? -1 : 1;
        return {
          ok: true,
          tag,
          message: {
            kind: 'RMC',
            talker,
            status,
            timestampMs: tag?.timestampMs ?? time?.timestampMs ?? null,
            lat: parseNmeaLatLon(f[3], f[4], true),
            lon: parseNmeaLatLon(f[5], f[6], false),
            sogKnots: optNum(f[7]),
            cogDeg: optNum(f[8]),
            magneticVariationDeg: magAbs !== null ? magAbs * magSign : null,
            modeIndicator: f[12] || null,
          },
        };
      }
      case 'VHW': {
        if (f.length < 9) {
          return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'VHW alan sayısı < 9', en: 'VHW field count < 9' }) };
        }
        const stwKn = optNum(f[5]);
        const stwKmh = optNum(f[7]);
        return {
          ok: true,
          tag,
          message: {
            kind: 'VHW',
            talker,
            headingTrueDeg: optNum(f[1]),
            headingMagneticDeg: optNum(f[3]),
            stwKnots: stwKn ?? (stwKmh !== null ? roundTo(stwKmh / 1.852, 3) : null),
            stwKmh: stwKmh ?? (stwKn !== null ? roundTo(stwKn * 1.852, 3) : null),
          },
        };
      }
      case 'MWV': {
        if (f.length < 6) {
          return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'MWV alan sayısı < 6', en: 'MWV field count < 6' }) };
        }
        const ref = f[2] === 'T' ? 'T' : 'R';
        const unit = (['K', 'M', 'N', 'S'].includes(f[4]) ? f[4] : 'N') as 'K' | 'M' | 'N' | 'S';
        const rawSpeed = optNum(f[3]);
        return {
          ok: true,
          tag,
          message: {
            kind: 'MWV',
            talker,
            windAngleDeg: optNum(f[1]),
            reference: ref,
            rawSpeed,
            rawUnit: unit,
            speedKnots: rawSpeed !== null ? roundTo(windToKnots(rawSpeed, unit), 3) : null,
            valid: f[5] === 'A',
          },
        };
      }
      case 'DBT': {
        if (f.length < 7) {
          return { ok: false, reason: 'InvalidPayload', detail: pickLocaleText({ tr: 'DBT alan sayısı < 7', en: 'DBT field count < 7' }) };
        }
        const feet = optNum(f[1]);
        const meters = optNum(f[3]);
        const fathoms = optNum(f[5]);
        const resolvedMeters =
          meters ?? (feet !== null ? roundTo(feet * 0.3048, 3) : fathoms !== null ? roundTo(fathoms * 1.8288, 3) : null);
        return {
          ok: true,
          tag,
          message: {
            kind: 'DBT',
            talker,
            depthFeet: feet,
            depthMeters: resolvedMeters,
            depthFathoms: fathoms,
          },
        };
      }
      default:
        return {
          ok: false,
          reason: 'UnsupportedSentence',
          detail: pickLocaleText({ tr: `Desteklenmeyen NMEA cümlesi: ${header}`, en: `Unsupported NMEA sentence: ${header}` }),
        };
    }
  }
}

// ───────────────────────── Köprüüstü Durum Birleştirici & `.nmea` Replay ─────────────────────────

export interface AisTargetSummary {
  mmsi: string;
  imo: string | null;
  vesselName: string | null;
  callSign: string | null;
  shipType: number | null;
  loaMeters: number | null;
  beamMeters: number | null;
  draughtMeters: number | null;
  destination: string | null;
  lat: number | null;
  lon: number | null;
  sogKnots: number | null;
  cogDeg: number | null;
  trueHeadingDeg: number | null;
  lastUpdatedMs: number;
}

export interface BridgeReplayReport {
  totalLines: number;
  parsedCount: number;
  checksumErrors: number;
  malformedErrors: number;
  unsupportedCount: number;
  ownShip: {
    lat: number | null;
    lon: number | null;
    sogKnots: number | null;
    cogDeg: number | null;
    headingTrueDeg: number | null;
    headingMagneticDeg: number | null;
    stwKnots: number | null;
    apparentWindKnots: number | null;
    apparentWindAngleDeg: number | null;
    trueWindKnots: number | null;
    trueWindAngleDeg: number | null;
    depthBelowTransducerM: number | null;
    hdop: number | null;
    satellites: number;
    lastFixTimestampMs: number | null;
  };
  aisTargets: Record<string, AisTargetSummary>;
  aisFixes: AisFix[];
  messages: ParsedNmeaMessage[];
}

export function replayNmeaLog(
  nmeaContent: string,
  options: { initialDateMs?: number; syntheticTickMs?: number } = {}
): BridgeReplayReport {
  const parser = new NmeaBridgeParser({ initialDateMs: options.initialDateMs });
  const tickStep = options.syntheticTickMs ?? 1000;
  let clockMs = options.initialDateMs ?? Date.UTC(2026, 0, 1);

  const ownShip: BridgeReplayReport['ownShip'] = {
    lat: null,
    lon: null,
    sogKnots: null,
    cogDeg: null,
    headingTrueDeg: null,
    headingMagneticDeg: null,
    stwKnots: null,
    apparentWindKnots: null,
    apparentWindAngleDeg: null,
    trueWindKnots: null,
    trueWindAngleDeg: null,
    depthBelowTransducerM: null,
    hdop: null,
    satellites: 0,
    lastFixTimestampMs: null,
  };

  const aisTargets: Record<string, AisTargetSummary> = {};
  const aisFixes: AisFix[] = [];
  const messages: ParsedNmeaMessage[] = [];
  let checksumErrors = 0;
  let malformedErrors = 0;
  let unsupportedCount = 0;

  const lines = nmeaContent.replace(/\r\n?/g, '\n').split('\n');
  let nonEmptyLines = 0;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    nonEmptyLines++;
    const res = parser.parseLine(line);
    if (!res.ok) {
      if (res.reason === 'ChecksumMismatch') checksumErrors++;
      else if (res.reason === 'UnsupportedSentence') unsupportedCount++;
      else if (res.reason !== 'EmptyOrComment') malformedErrors++;
      continue;
    }
    if (res.tag?.timestampMs !== undefined) clockMs = res.tag.timestampMs;
    const msg = res.message;
    messages.push(msg);

    switch (msg.kind) {
      case 'GGA':
        if (msg.timestampMs !== null) clockMs = msg.timestampMs;
        if (msg.fixQuality > 0 && msg.lat !== null && msg.lon !== null) {
          ownShip.lat = msg.lat;
          ownShip.lon = msg.lon;
          ownShip.lastFixTimestampMs = clockMs;
        }
        ownShip.hdop = msg.hdop;
        ownShip.satellites = msg.satellites;
        break;
      case 'RMC':
        if (msg.timestampMs !== null) clockMs = msg.timestampMs;
        if (msg.status === 'A') {
          if (msg.lat !== null && msg.lon !== null) {
            ownShip.lat = msg.lat;
            ownShip.lon = msg.lon;
            ownShip.lastFixTimestampMs = clockMs;
          }
          if (msg.sogKnots !== null) ownShip.sogKnots = msg.sogKnots;
          if (msg.cogDeg !== null) ownShip.cogDeg = msg.cogDeg;
        }
        break;
      case 'VHW':
        if (msg.headingTrueDeg !== null) ownShip.headingTrueDeg = msg.headingTrueDeg;
        if (msg.headingMagneticDeg !== null) ownShip.headingMagneticDeg = msg.headingMagneticDeg;
        if (msg.stwKnots !== null) ownShip.stwKnots = msg.stwKnots;
        break;
      case 'MWV':
        if (msg.valid) {
          if (msg.reference === 'R') {
            ownShip.apparentWindKnots = msg.speedKnots;
            ownShip.apparentWindAngleDeg = msg.windAngleDeg;
          } else {
            ownShip.trueWindKnots = msg.speedKnots;
            ownShip.trueWindAngleDeg = msg.windAngleDeg;
          }
        }
        break;
      case 'DBT':
        if (msg.depthMeters !== null) ownShip.depthBelowTransducerM = msg.depthMeters;
        break;
      case 'AIVDM': {
        const a = msg.ais;
        const target =
          aisTargets[a.mmsi] ??
          (aisTargets[a.mmsi] = {
            mmsi: a.mmsi,
            imo: null,
            vesselName: null,
            callSign: null,
            shipType: null,
            loaMeters: null,
            beamMeters: null,
            draughtMeters: null,
            destination: null,
            lat: null,
            lon: null,
            sogKnots: null,
            cogDeg: null,
            trueHeadingDeg: null,
            lastUpdatedMs: clockMs,
          });
        target.lastUpdatedMs = clockMs;
        if (a.aisKind === 'position') {
          if (a.lat !== null && a.lon !== null) {
            target.lat = a.lat;
            target.lon = a.lon;
            aisFixes.push({
              mmsi: a.mmsi,
              timestampMs: clockMs,
              lat: a.lat,
              lon: a.lon,
              sogKnots: a.sogKnots ?? undefined,
              cogDeg: a.cogDeg ?? undefined,
            });
          }
          if (a.sogKnots !== null) target.sogKnots = a.sogKnots;
          if (a.cogDeg !== null) target.cogDeg = a.cogDeg;
          if (a.trueHeadingDeg !== null) target.trueHeadingDeg = a.trueHeadingDeg;
        } else if (a.aisKind === 'static') {
          if (a.imo !== null) target.imo = a.imo;
          if (a.vesselName !== null) target.vesselName = a.vesselName;
          if (a.callSign !== null) target.callSign = a.callSign;
          if (a.shipType !== null) target.shipType = a.shipType;
          if (a.loaMeters !== null) target.loaMeters = a.loaMeters;
          if (a.beamMeters !== null) target.beamMeters = a.beamMeters;
          if (a.draughtMeters !== null) target.draughtMeters = a.draughtMeters;
          if (a.destination !== null) target.destination = a.destination;
        }
        break;
      }
      case 'N2K_PGN': {
        const d = msg.decoded;
        if (d.pgn === 129025) {
          ownShip.lat = d.lat;
          ownShip.lon = d.lon;
          ownShip.lastFixTimestampMs = clockMs;
        } else if (d.pgn === 129026) {
          if (d.sogKnots !== null) ownShip.sogKnots = d.sogKnots;
          if (d.cogDeg !== null) ownShip.cogDeg = d.cogDeg;
        } else if (d.pgn === 127250 && d.headingDeg !== null) {
          if (d.reference === 'true') ownShip.headingTrueDeg = d.headingDeg;
          else ownShip.headingMagneticDeg = d.headingDeg;
        } else if (d.pgn === 128259 && d.stwKnots !== null) {
          ownShip.stwKnots = d.stwKnots;
        } else if (d.pgn === 128267 && d.depthBelowTransducerM !== null) {
          ownShip.depthBelowTransducerM = d.depthBelowTransducerM;
        } else if (d.pgn === 130306) {
          if (d.reference === 'apparent') {
            ownShip.apparentWindKnots = d.windSpeedKnots;
            ownShip.apparentWindAngleDeg = d.windAngleDeg;
          } else {
            ownShip.trueWindKnots = d.windSpeedKnots;
            ownShip.trueWindAngleDeg = d.windAngleDeg;
          }
        }
        break;
      }
      case 'AIVDM_FRAGMENT':
        break;
    }
    if (res.tag?.timestampMs === undefined) clockMs += tickStep;
  }

  return {
    totalLines: nonEmptyLines,
    parsedCount: messages.length,
    checksumErrors,
    malformedErrors,
    unsupportedCount,
    ownShip,
    aisTargets,
    aisFixes,
    messages,
  };
}

/** Zaman ölçekli canlı `.nmea` akış oynatıcısı (köprüüstü simülatörü / UI beslemesi için). */
export async function* streamNmeaReplay(
  nmeaContent: string,
  options: { speedMultiplier?: number; initialDateMs?: number; signal?: AbortSignal } = {}
): AsyncGenerator<{ lineNumber: number; outcome: NmeaParseOutcome }> {
  const parser = new NmeaBridgeParser({ initialDateMs: options.initialDateMs });
  const mult = options.speedMultiplier ?? Infinity;
  let lastTs: number | null = null;
  const lines = nmeaContent.replace(/\r\n?/g, '\n').split('\n');

  for (let i = 0; i < lines.length; i++) {
    if (options.signal?.aborted) return;
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const outcome = parser.parseLine(trimmed);
    if (outcome.ok && Number.isFinite(mult) && mult > 0) {
      const ts =
        outcome.tag?.timestampMs ??
        (outcome.message.kind === 'RMC' || outcome.message.kind === 'GGA' ? outcome.message.timestampMs : null);
      if (ts !== null && lastTs !== null && ts > lastTs) {
        const waitMs = Math.min(2000, Math.round((ts - lastTs) / mult));
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      }
      if (ts !== null) lastTs = ts;
    }
    yield { lineNumber: i + 1, outcome };
  }
}
