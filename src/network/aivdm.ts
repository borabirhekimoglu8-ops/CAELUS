/**
 * CAELUS Ağı — Shared Browser/Node ITU-R M.1371 / NMEA 0183 AIVDM/AIVDO Decoder.
 *
 * Pure TypeScript (zero external dependencies, zero DOM, safe in Browser, Tauri WebView,
 * Cloudflare Workers, and Node). Protocol-compatible with `functions/api/v1/network/_aivdm.ts`.
 *
 * Supports:
 *   - Optional NMEA v4 tag blocks (`\s:...\`)
 *   - Strict `*HH` XOR checksum verification
 *   - 6-bit ASCII armoring (`-48`, `>40 ? -8`) with fill-bit stripping
 *   - Multi-fragment sequence reassembly (e.g. 2-part Type 5, multi-part Types 19, 21, 24)
 *   - ITU-R M.1371 Message Types: 1, 2, 3, 5, 18, 19, 21, 24 (Part A & Part B), and 27
 *   - Clean rejection of invalid checksums, malformed payloads, and unavailable/out-of-range
 *     coordinates (`lat=91`, `lon=181`, `(0,0)`) without inventing any fields.
 */

export type SupportedAisMessageType = 1 | 2 | 3 | 5 | 18 | 19 | 21 | 24 | 27;

export interface DecodedAisMessage {
  messageType: SupportedAisMessageType;
  repeatIndicator: number;
  mmsi: string;
  // Dynamic fields (types 1, 2, 3, 18, 19, 21, 27)
  lat?: number | null;
  lon?: number | null;
  sogKn?: number | null;
  cogDeg?: number | null;
  trueHeadingDeg?: number | null;
  navStatus?: number | null;
  rotDegPerMin?: number | null;
  timestampSec?: number | null;
  // Static & voyage fields (types 5, 19, 21, 24)
  imo?: string | null;
  callsign?: string | null;
  name?: string | null;
  shipType?: number | null;
  dimBow?: number | null;
  dimStern?: number | null;
  dimPort?: number | null;
  dimStarboard?: number | null;
  lengthM?: number | null;
  beamM?: number | null;
  draughtM?: number | null;
  destination?: string | null;
  eta?: string | null;
  // Type 21 AtoN specific
  aidType?: number | null;
  offPosition?: boolean | null;
  // Type 24 specific
  partNumber?: 0 | 1;
  mothershipMmsi?: string | null;
}

export interface AivdmBatchDecodeResult {
  messages: DecodedAisMessage[];
  malformedCount: number;
  checksumFailedCount: number;
  unsupportedTypeCount: number;
  incompleteMultipartCount: number;
}

export interface ValidatedNmeaSentence {
  ok: boolean;
  reason?: 'malformed' | 'checksum';
  talker?: string;
  fragCount?: number;
  fragNum?: number;
  seqId?: string;
  channel?: string;
  payload?: string;
  fillBits?: number;
}

export interface AivdmStreamDecoder {
  push: (rawSentence: string) => {
    status: 'decoded' | 'buffered' | 'checksum_failed' | 'malformed' | 'unsupported';
    message?: DecodedAisMessage;
  };
  pendingCount: () => number;
  reset: () => void;
}

const VALID_PREFIX_RE = /^!(?:AI|AB|AD|AN|AR|AS|AT|AX|BS|SA)VD[MO]$/;
const SIXBIT_CHARS = '@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_ !"#$%&\'()*+,-./0123456789:;<=>?';

export function computeNmeaChecksum(bodyBetweenBangAndStar: string): string {
  let xor = 0;
  for (let i = 0; i < bodyBetweenBangAndStar.length; i++) {
    xor ^= bodyBetweenBangAndStar.charCodeAt(i);
  }
  return xor.toString(16).toUpperCase().padStart(2, '0');
}

export function stripNmeaTagBlock(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('\\')) return trimmed;
  const endTag = trimmed.indexOf('\\', 1);
  if (endTag < 0) return trimmed;
  return trimmed.slice(endTag + 1).trim();
}

export function validateNmeaSentence(raw: string): ValidatedNmeaSentence {
  if (typeof raw !== 'string') return { ok: false, reason: 'malformed' };
  const line = stripNmeaTagBlock(raw);
  if (!line.startsWith('!')) return { ok: false, reason: 'malformed' };
  const starIdx = line.lastIndexOf('*');
  if (starIdx < 7 || starIdx + 3 !== line.length) {
    return { ok: false, reason: 'malformed' };
  }
  const givenHex = line.slice(starIdx + 1).toUpperCase();
  if (!/^[0-9A-F]{2}$/.test(givenHex)) {
    return { ok: false, reason: 'malformed' };
  }
  const body = line.slice(1, starIdx);
  const expectedHex = computeNmeaChecksum(body);
  if (expectedHex !== givenHex) {
    return { ok: false, reason: 'checksum' };
  }
  const fields = `!${body}`.split(',');
  if (fields.length !== 7) {
    return { ok: false, reason: 'malformed' };
  }
  const [talker, fragCountStr, fragNumStr, seqId, channel, payload, fillStr] = fields;
  if (!VALID_PREFIX_RE.test(talker)) {
    return { ok: false, reason: 'malformed' };
  }
  const fragCount = Number(fragCountStr);
  const fragNum = Number(fragNumStr);
  const fillBits = Number(fillStr);
  if (
    !Number.isInteger(fragCount) ||
    fragCount < 1 ||
    fragCount > 9 ||
    !Number.isInteger(fragNum) ||
    fragNum < 1 ||
    fragNum > fragCount ||
    !Number.isInteger(fillBits) ||
    fillBits < 0 ||
    fillBits > 5 ||
    !payload
  ) {
    return { ok: false, reason: 'malformed' };
  }
  return {
    ok: true,
    talker,
    fragCount,
    fragNum,
    seqId: seqId ?? '',
    channel: channel ?? '',
    payload,
    fillBits,
  };
}

export function armorPayloadToBits(payload: string, fillBits: number): string | null {
  if (!payload || fillBits < 0 || fillBits > 5) return null;
  let bits = '';
  for (let i = 0; i < payload.length; i++) {
    let val = payload.charCodeAt(i) - 48;
    if (val < 0) return null;
    if (val > 40) val -= 8;
    if (val < 0 || val > 63) return null;
    bits += val.toString(2).padStart(6, '0');
  }
  if (fillBits > 0) {
    if (fillBits > bits.length) return null;
    bits = bits.slice(0, bits.length - fillBits);
  }
  return bits;
}

export function readUint(bits: string, start: number, len: number): number {
  if (start < 0 || len <= 0 || start + len > bits.length) return 0;
  let val = 0;
  for (let i = start; i < start + len; i++) {
    val = val * 2 + (bits.charCodeAt(i) === 49 ? 1 : 0);
  }
  return val;
}

export function readSint(bits: string, start: number, len: number): number {
  const u = readUint(bits, start, len);
  const signBit = 2 ** (len - 1);
  return u >= signBit ? u - 2 ** len : u;
}

export function readSixBitString(bits: string, start: number, len: number): string | null {
  const end = Math.min(bits.length, start + len);
  let out = '';
  for (let pos = start; pos + 6 <= end; pos += 6) {
    const code = readUint(bits, pos, 6);
    out += SIXBIT_CHARS[code] ?? ' ';
  }
  const cleaned = out.replace(/@+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

/** Validates a 7-digit IMO ship identification number using the official IMO check digit. */
export function isValidImoNumber(imo: string | number | null | undefined): boolean {
  const s = typeof imo === 'number' ? String(imo) : String(imo ?? '').trim();
  if (!/^[1-9]\d{6}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    sum += Number(s[i]) * (7 - i);
  }
  return sum % 10 === Number(s[6]);
}

function formatMmsi(raw: number): string {
  return String(raw).padStart(9, '0');
}

function decodeLon28(bits: string, start: number): number | null {
  const raw = readSint(bits, start, 28);
  if (raw === 0x6791ac0 || raw === 181 * 600_000) return null; // 181.0 deg unavailable
  const deg = raw / 600_000;
  return deg >= -180 && deg <= 180 ? Number(deg.toFixed(6)) : null;
}

function decodeLat27(bits: string, start: number): number | null {
  const raw = readSint(bits, start, 27);
  if (raw === 0x3412140 || raw === 91 * 600_000) return null; // 91.0 deg unavailable
  const deg = raw / 600_000;
  return deg >= -90 && deg <= 90 ? Number(deg.toFixed(6)) : null;
}

function rejectNullIsland(
  lat: number | null,
  lon: number | null
): { lat: number | null; lon: number | null } {
  if (lat === 0 && lon === 0) return { lat: null, lon: null };
  return { lat, lon };
}

function decodeSog10(bits: string, start: number): number | null {
  const raw = readUint(bits, start, 10);
  if (raw === 1023) return null;
  return Number((raw / 10).toFixed(1));
}

function decodeCog12(bits: string, start: number): number | null {
  const raw = readUint(bits, start, 12);
  if (raw >= 3600) return null;
  return Number((raw / 10).toFixed(1));
}

function decodeHeading9(bits: string, start: number): number | null {
  const raw = readUint(bits, start, 9);
  if (raw === 511 || raw >= 360) return null;
  return raw;
}

function decodeDimensions(
  bits: string,
  bowStart: number
): {
  dimBow: number | null;
  dimStern: number | null;
  dimPort: number | null;
  dimStarboard: number | null;
  lengthM: number | null;
  beamM: number | null;
} {
  const toBow = readUint(bits, bowStart, 9);
  const toStern = readUint(bits, bowStart + 9, 9);
  const toPort = readUint(bits, bowStart + 18, 6);
  const toStarboard = readUint(bits, bowStart + 24, 6);
  const hasAny = toBow > 0 || toStern > 0 || toPort > 0 || toStarboard > 0;
  const length = toBow + toStern;
  const beam = toPort + toStarboard;
  return {
    dimBow: hasAny ? toBow : null,
    dimStern: hasAny ? toStern : null,
    dimPort: hasAny ? toPort : null,
    dimStarboard: hasAny ? toStarboard : null,
    lengthM: length > 0 ? length : null,
    beamM: beam > 0 ? beam : null,
  };
}

export function decodeAisBitPayload(bits: string):
  | { ok: true; message: DecodedAisMessage }
  | { ok: false; reason: 'malformed' | 'unsupported' } {
  if (bits.length < 38) return { ok: false, reason: 'malformed' };
  const msgType = readUint(bits, 0, 6);
  const repeatIndicator = readUint(bits, 6, 2);
  const mmsiNum = readUint(bits, 8, 30);
  if (mmsiNum === 0) return { ok: false, reason: 'malformed' };
  const mmsi = formatMmsi(mmsiNum);

  // Types 1, 2, 3: Class A Position Report (168 bits)
  if (msgType === 1 || msgType === 2 || msgType === 3) {
    if (bits.length < 149) return { ok: false, reason: 'malformed' };
    const navStatus = readUint(bits, 38, 4);
    const rotRaw = readSint(bits, 42, 8);
    const rotDegPerMin =
      rotRaw === -128
        ? null
        : Number((Math.sign(rotRaw) * (Math.abs(rotRaw) / 4.733) ** 2).toFixed(1));
    const { lat, lon } = rejectNullIsland(decodeLat27(bits, 89), decodeLon28(bits, 61));
    return {
      ok: true,
      message: {
        messageType: msgType,
        repeatIndicator,
        mmsi,
        navStatus: navStatus <= 15 ? navStatus : null,
        rotDegPerMin,
        sogKn: decodeSog10(bits, 50),
        lon,
        lat,
        cogDeg: decodeCog12(bits, 116),
        trueHeadingDeg: decodeHeading9(bits, 128),
        timestampSec: readUint(bits, 137, 6),
      },
    };
  }

  // Type 5: Class A Static and Voyage Related Data (424 bits, usually 2 fragments)
  if (msgType === 5) {
    if (bits.length < 420) return { ok: false, reason: 'malformed' };
    const imoNum = readUint(bits, 40, 30);
    const imoStr = isValidImoNumber(imoNum) ? String(imoNum) : null;
    const callsign = readSixBitString(bits, 70, 42);
    const name = readSixBitString(bits, 112, 120);
    const shipType = readUint(bits, 232, 8);
    const dims = decodeDimensions(bits, 240);
    const month = readUint(bits, 274, 4);
    const day = readUint(bits, 278, 5);
    const hour = readUint(bits, 283, 5);
    const minute = readUint(bits, 288, 6);
    const eta =
      month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59
        ? `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}Z`
        : null;
    const draughtRaw = readUint(bits, 294, 8);
    const draughtM = draughtRaw > 0 ? Number((draughtRaw / 10).toFixed(1)) : null;
    const destination = readSixBitString(bits, 302, 120);
    return {
      ok: true,
      message: {
        messageType: 5,
        repeatIndicator,
        mmsi,
        imo: imoStr,
        callsign,
        name,
        shipType: shipType > 0 ? shipType : null,
        ...dims,
        draughtM,
        destination,
        eta,
      },
    };
  }

  // Type 18: Standard Class B CS Position Report (168 bits)
  if (msgType === 18) {
    if (bits.length < 140) return { ok: false, reason: 'malformed' };
    const { lat, lon } = rejectNullIsland(decodeLat27(bits, 85), decodeLon28(bits, 57));
    return {
      ok: true,
      message: {
        messageType: 18,
        repeatIndicator,
        mmsi,
        sogKn: decodeSog10(bits, 46),
        lon,
        lat,
        cogDeg: decodeCog12(bits, 112),
        trueHeadingDeg: decodeHeading9(bits, 124),
        timestampSec: readUint(bits, 133, 6),
      },
    };
  }

  // Type 19: Extended Class B Equipment Position Report (312 bits)
  if (msgType === 19) {
    if (bits.length < 301) return { ok: false, reason: 'malformed' };
    const { lat, lon } = rejectNullIsland(decodeLat27(bits, 85), decodeLon28(bits, 57));
    const name = readSixBitString(bits, 143, 120);
    const shipType = readUint(bits, 263, 8);
    const dims = decodeDimensions(bits, 271);
    return {
      ok: true,
      message: {
        messageType: 19,
        repeatIndicator,
        mmsi,
        sogKn: decodeSog10(bits, 46),
        lon,
        lat,
        cogDeg: decodeCog12(bits, 112),
        trueHeadingDeg: decodeHeading9(bits, 124),
        timestampSec: readUint(bits, 133, 6),
        name,
        shipType: shipType > 0 ? shipType : null,
        ...dims,
      },
    };
  }

  // Type 21: Aid-to-Navigation Report (272..360 bits)
  if (msgType === 21) {
    if (bits.length < 270) return { ok: false, reason: 'malformed' };
    const aidType = readUint(bits, 38, 5);
    const baseName = readSixBitString(bits, 43, 120) ?? '';
    const extName =
      bits.length > 272 ? (readSixBitString(bits, 272, bits.length - 272) ?? '') : '';
    const fullName = `${baseName}${extName}`.trim() || null;
    const { lat, lon } = rejectNullIsland(decodeLat27(bits, 192), decodeLon28(bits, 164));
    const dims = decodeDimensions(bits, 219);
    const timestampSec = readUint(bits, 253, 6);
    const offPosition = readUint(bits, 259, 1) === 1;
    return {
      ok: true,
      message: {
        messageType: 21,
        repeatIndicator,
        mmsi,
        aidType,
        name: fullName,
        lon,
        lat,
        ...dims,
        timestampSec,
        offPosition,
      },
    };
  }

  // Type 24: Class B Static Data Report (Part A = 0: Name, Part B = 1: Type/Callsign/Dimensions)
  if (msgType === 24) {
    if (bits.length < 160) return { ok: false, reason: 'malformed' };
    const part = readUint(bits, 38, 2);
    if (part === 0) {
      return {
        ok: true,
        message: {
          messageType: 24,
          repeatIndicator,
          mmsi,
          partNumber: 0,
          name: readSixBitString(bits, 40, 120),
        },
      };
    }
    if (part === 1) {
      if (bits.length < 162) return { ok: false, reason: 'malformed' };
      const shipType = readUint(bits, 40, 8);
      const callsign = readSixBitString(bits, 90, 42);
      const isAuxiliary = mmsi.startsWith('98');
      if (isAuxiliary) {
        const mothership = formatMmsi(readUint(bits, 132, 30));
        return {
          ok: true,
          message: {
            messageType: 24,
            repeatIndicator,
            mmsi,
            partNumber: 1,
            shipType: shipType > 0 ? shipType : null,
            callsign,
            mothershipMmsi: mothership,
          },
        };
      }
      const dims = decodeDimensions(bits, 132);
      return {
        ok: true,
        message: {
          messageType: 24,
          repeatIndicator,
          mmsi,
          partNumber: 1,
          shipType: shipType > 0 ? shipType : null,
          callsign,
          ...dims,
        },
      };
    }
    return { ok: false, reason: 'malformed' };
  }

  // Type 27: Long-Range AIS Broadcast Message (96 bits)
  if (msgType === 27) {
    if (bits.length < 94) return { ok: false, reason: 'malformed' };
    const navStatus = readUint(bits, 40, 4);
    const lonRaw = readSint(bits, 44, 18);
    const latRaw = readSint(bits, 62, 17);
    const sogRaw = readUint(bits, 79, 6);
    const cogRaw = readUint(bits, 85, 9);
    const rawLon =
      lonRaw === 181 * 600 || lonRaw === 0x1a838 ? null : Number((lonRaw / 600).toFixed(4));
    const rawLat =
      latRaw === 91 * 600 || latRaw === 0xd548 ? null : Number((latRaw / 600).toFixed(4));
    const validLon = rawLon !== null && rawLon >= -180 && rawLon <= 180 ? rawLon : null;
    const validLat = rawLat !== null && rawLat >= -90 && rawLat <= 90 ? rawLat : null;
    const { lat, lon } = rejectNullIsland(validLat, validLon);
    return {
      ok: true,
      message: {
        messageType: 27,
        repeatIndicator,
        mmsi,
        navStatus: navStatus <= 15 ? navStatus : null,
        lon,
        lat,
        sogKn: sogRaw === 63 ? null : sogRaw,
        cogDeg: cogRaw >= 360 ? null : cogRaw,
      },
    };
  }

  return { ok: false, reason: 'unsupported' };
}

/**
 * Stateful streaming AIVDM/AIVDO decoder that reassembles multi-fragment messages across calls.
 */
export function createAivdmStreamDecoder(maxPending = 64): AivdmStreamDecoder {
  const pending = new Map<
    string,
    { fragCount: number; nextNum: number; payload: string; fillBits: number }
  >();

  return {
    push(rawSentence: string) {
      if (typeof rawSentence !== 'string' || !rawSentence.trim()) {
        return { status: 'malformed' as const };
      }
      const parsed = validateNmeaSentence(rawSentence);
      if (!parsed.ok) {
        return {
          status:
            parsed.reason === 'checksum'
              ? ('checksum_failed' as const)
              : ('malformed' as const),
        };
      }

      let combinedPayload: string | null = null;
      let finalFillBits = parsed.fillBits!;

      if (parsed.fragCount === 1) {
        combinedPayload = parsed.payload!;
      } else {
        const key = `${parsed.seqId ?? ''}|${parsed.channel ?? ''}|${parsed.fragCount}`;
        if (parsed.fragNum === 1) {
          if (pending.size >= maxPending) {
            const oldestKey = pending.keys().next().value;
            if (oldestKey !== undefined) pending.delete(oldestKey);
          }
          pending.set(key, {
            fragCount: parsed.fragCount!,
            nextNum: 2,
            payload: parsed.payload!,
            fillBits: parsed.fillBits!,
          });
          return { status: 'buffered' as const };
        }
        const acc = pending.get(key);
        if (!acc || acc.nextNum !== parsed.fragNum) {
          pending.delete(key);
          return { status: 'malformed' as const };
        }
        acc.payload += parsed.payload!;
        acc.fillBits = parsed.fillBits!;
        if (parsed.fragNum === acc.fragCount) {
          combinedPayload = acc.payload;
          finalFillBits = acc.fillBits;
          pending.delete(key);
        } else {
          acc.nextNum += 1;
          return { status: 'buffered' as const };
        }
      }

      const bits = armorPayloadToBits(combinedPayload, finalFillBits);
      if (!bits) return { status: 'malformed' as const };

      const decoded = decodeAisBitPayload(bits);
      if (!decoded.ok) {
        return {
          status:
            decoded.reason === 'unsupported'
              ? ('unsupported' as const)
              : ('malformed' as const),
        };
      }
      return { status: 'decoded' as const, message: decoded.message };
    },
    pendingCount: () => pending.size,
    reset: () => {
      pending.clear();
    },
  };
}

/**
 * Decodes a batch of raw NMEA AIVDM/AIVDO lines, reassembling multi-part sentences
 * (e.g. 2-part Type 5, multi-part Types 19, 21, 24) in order.
 */
export function decodeAivdmBatch(sentences: readonly string[]): AivdmBatchDecodeResult {
  const messages: DecodedAisMessage[] = [];
  let malformedCount = 0;
  let checksumFailedCount = 0;
  let unsupportedTypeCount = 0;
  const stream = createAivdmStreamDecoder(128);

  for (const raw of sentences) {
    const out = stream.push(raw);
    if (out.status === 'decoded' && out.message) {
      messages.push(out.message);
    } else if (out.status === 'checksum_failed') {
      checksumFailedCount += 1;
    } else if (out.status === 'unsupported') {
      unsupportedTypeCount += 1;
    } else if (out.status === 'malformed') {
      malformedCount += 1;
    }
  }

  return {
    messages,
    malformedCount,
    checksumFailedCount,
    unsupportedTypeCount,
    incompleteMultipartCount: stream.pendingCount(),
  };
}
