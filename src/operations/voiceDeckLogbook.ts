/**
 * Çevrimdışı Sesli Seyir & Olay Defteri (Offline Voice Deck Logbook)
 * Sesli/yazılı operasyonel notları otomatik zaman damgasıyla resmi seyir defteri satırına
 * ve SHA-256 hash-zincirli imzalı JSON kaydına dönüştürür.
 */

import { getActiveIntlLocale, pickLocaleText } from '../i18n/activeLocale';

export type DeckLogCategory =
  | 'Mooring / Berthing'
  | 'Departure / Cast Off'
  | 'Weather & Sea Observation'
  | 'Engine & Waterjet'
  | 'Customs & Border'
  | 'Safety & Drill'
  | 'General Navigation Note'
  | 'Palamar / Yanaşma'
  | 'Kalkış / Avira'
  | 'Hava & Deniz Gözlemi'
  | 'Makine & Su Jeti'
  | 'Gümrük & Hudut'
  | 'Emniyet & Talim'
  | 'Genel Seyir Notu';

export interface SignedDeckLogEntry {
  id: string;
  sequenceNumber: number;
  recordedAtIso: string;
  eventTimeLocal: string;
  berthOrPosition: string;
  category: DeckLogCategory;
  windSummary: string | null;
  seaStateSummary: string | null;
  vesselImo: string;
  vesselName: string;
  corridorCode: string;
  rawTranscript: string;
  officialLogRowTr: string;
  previousHash: string;
  signatureAlgorithm: 'SHA-256-CHAIN-V1';
  signatureHex: string;
  shortSignature: string;
  verified: boolean;
}

/**
 * %100 senkron ve çevrimdışı çalışan saf SHA-256 uygulaması (FIPS 180-4)
 * Hem tarayıcıda hem JSDOM/Node test ortamında harici kütüphanesiz sıfır hatayla çalışır.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexSync(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function buildCanonicalLogPayload(entry: Omit<SignedDeckLogEntry, 'signatureHex' | 'shortSignature' | 'verified'>): string {
  return JSON.stringify({
    id: entry.id,
    seq: entry.sequenceNumber,
    recordedAtIso: entry.recordedAtIso,
    eventTimeLocal: entry.eventTimeLocal,
    berthOrPosition: entry.berthOrPosition,
    category: entry.category,
    windSummary: entry.windSummary,
    seaStateSummary: entry.seaStateSummary,
    vesselImo: entry.vesselImo,
    corridorCode: entry.corridorCode,
    rawTranscript: entry.rawTranscript,
    previousHash: entry.previousHash,
  });
}

function detectCategory(text: string): DeckLogCategory {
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

export function createSignedDeckLogEntry(params: {
  rawTranscript: string;
  sequenceNumber: number;
  previousHash: string;
  vesselImo?: string;
  vesselName?: string;
  corridorCode?: string;
  now?: Date;
}): SignedDeckLogEntry {
  const now = params.now ?? new Date();
  const clean = params.rawTranscript
    .replace(/^(seyir defterine\s*(yaz|ekle|kaydet)\s*[:,-]?\s*)/i, '')
    .trim();

  // Zaman yakalama (örn. 08:42 veya 08.42)
  const timeMatch = clean.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  const eventTimeLocal = timeMatch
    ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`
    : now.toLocaleTimeString(getActiveIntlLocale(), {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });

  // Rıhtım / İskele / Mevki yakalama
  const berthMatch = clean.match(
    /(rıhtım\s*\d+[a-z]?|rihtim\s*\d+[a-z]?|iskele\s*\d+[a-z]?|berth\s*\d+[a-z]?|mendirek|boğaz|açık deniz)/i
  );
  const berthOrPosition = berthMatch
    ? berthMatch[1].replace(/^./, (c) => c.toUpperCase())
    : params.corridorCode ||
      pickLocaleText({ tr: 'Açık Deniz / Koridor', en: 'Open Sea / Corridor' });

  // Rüzgâr yakalama (örn. "rüzgar 22 kt KD" veya "wind 22 kt NE")
  const windMatch = clean.match(
    /(?:rüzgar|ruzgar|rüzgâr|wind)\s*[:=]?\s*(\d{1,2}(?:[.,]\d)?)\s*(?:kt|kn|knot|knots|bft)?(?:\s*(kd|kb|gd|gb|k|g|d|b|ne|nw|se|sw|n|s|e|w|poyraz|lodos|yıldız|karayel))?/i
  );
  const windSummary = windMatch
    ? `${windMatch[1].replace(',', '.')} kt${windMatch[2] ? ` ${windMatch[2].toUpperCase()}` : ''}`
    : null;

  // Dalga / Deniz durumu yakalama
  const waveMatch = clean.match(/(?:dalga|wave|deniz)\s*[:=]?\s*(\d(?:[.,]\d)?)\s*(?:m|metre)/i);
  const waveLabel = pickLocaleText({ tr: 'Dalga', en: 'Wave' });
  const seaStateSummary = waveMatch ? `${waveLabel} ${waveMatch[1].replace(',', '.')} m` : null;

  const category = detectCategory(clean);
  const vesselImo = params.vesselImo || 'UNCONFIGURED_NO_VESSEL';
  const vesselName =
    params.vesselName || pickLocaleText({ tr: 'Seçili Gemi Yok', en: 'No Vessel Selected' });
  const corridorCode = params.corridorCode || 'UNCONFIGURED_NO_CORRIDOR';

  const officialParts = [
    `[${eventTimeLocal}]`,
    `${berthOrPosition}:`,
    clean.replace(/^\d{1,2}[:.]\d{2}\s*/, ''),
  ];
  if (windSummary && !clean.toLowerCase().includes(windSummary.toLowerCase())) {
    officialParts.push(`• ${pickLocaleText({ tr: 'Rüzgâr', en: 'Wind' })} ${windSummary}`);
  }
  const officialLogRowTr = officialParts.join(' ');

  const baseEntry: Omit<SignedDeckLogEntry, 'signatureHex' | 'shortSignature' | 'verified'> = {
    id: `LOG-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${String(params.sequenceNumber).padStart(3, '0')}`,
    sequenceNumber: params.sequenceNumber,
    recordedAtIso: now.toISOString(),
    eventTimeLocal,
    berthOrPosition,
    category,
    windSummary,
    seaStateSummary,
    vesselImo,
    vesselName,
    corridorCode,
    rawTranscript: clean,
    officialLogRowTr,
    previousHash: params.previousHash,
    signatureAlgorithm: 'SHA-256-CHAIN-V1',
  };

  const signatureHex = sha256HexSync(buildCanonicalLogPayload(baseEntry));
  return {
    ...baseEntry,
    signatureHex,
    shortSignature: `${signatureHex.slice(0, 10).toUpperCase()}…${signatureHex.slice(-4).toUpperCase()}`,
    verified: true,
  };
}

export function verifyDeckLogChain(entries: SignedDeckLogEntry[]): {
  allValid: boolean;
  checkedCount: number;
  brokenIds: string[];
} {
  const ordered = [...entries].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const brokenIds: string[] = [];
  let expectedPrev = 'GENESIS-CAELUS-LOG-0000';

  for (const item of ordered) {
    const { signatureHex, shortSignature: _s, verified: _v, ...rest } = item;
    const recomputed = sha256HexSync(buildCanonicalLogPayload(rest));
    if (recomputed !== signatureHex || item.previousHash !== expectedPrev) {
      brokenIds.push(item.id);
    }
    expectedPrev = signatureHex;
  }

  return {
    allValid: brokenIds.length === 0,
    checkedCount: ordered.length,
    brokenIds,
  };
}

export function buildInitialDeckLogEntries(): SignedDeckLogEntry[] {
  const first = createSignedDeckLogEntry({
    rawTranscript: pickLocaleText({
      tr: '07:15 rıhtım 1 seyir öncesi ana makine ve su jeti kovan testi tamamlandı, rüzgar 11 kt KD',
      en: '07:15 Berth 1 pre-departure main engine and waterjet housing check completed, wind 11 kt NE',
    }),
    sequenceNumber: 1,
    previousHash: 'GENESIS-CAELUS-LOG-0000',
    vesselImo: '8607933',
    vesselName: pickLocaleText({ tr: 'İDO EGE', en: 'IDO EGE' }),
    corridorCode: 'TRSEF-GRSMI',
    now: new Date('2026-06-15T04:15:00.000Z'),
  });
  return [first];
}

export function exportSignedDeckLogJson(entries: SignedDeckLogEntry[]): string {
  const verification = verifyDeckLogChain(entries);
  return JSON.stringify(
    {
      schema: 'caelus.deck_logbook.signed.v1',
      exportedAtIso: new Date().toISOString(),
      chainIntegrity: verification,
      entries,
    },
    null,
    2
  );
}
