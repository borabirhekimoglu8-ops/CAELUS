/**
 * CAELUS Task 10 (Part B) — Pure Deterministic Maritime Operations Email & Attachment Extractor.
 *
 * Zero external runtime dependencies; executes identically in:
 *  - Cloudflare Email Workers (`email(message, env, ctx)`)
 *  - Node / Vitest offline suites
 *  - Local Tauri 2 mail-folder ingestion (Task 12) where nothing leaves the user's device
 */
import { isValidImo } from '../company/shipFields';
import { type DaLineCode, type DaLineItem, round2 } from '../marketplace/daBenchmarkAndVariance';

export type InboxDocKind = 'NOR' | 'SOF' | 'DA' | 'ETA_UPDATE' | 'OPS_NOTE';

export interface ParsedEmailAttachment {
  filename: string;
  contentType: string;
  bytes: Uint8Array;
  extractedText: string;
}

export interface ParsedHeaderField {
  /** Lower-cased header name. */
  name: string;
  value: string;
}

export interface ParsedMimeEmail {
  headers: Record<string, string>;
  /**
   * Top-level header fields in wire order (topmost first). Trace headers such as
   * `Authentication-Results` are prepended by each receiving hop, so only the topmost
   * one written by our own receiver can be trusted (RFC 8601 §5).
   */
  headerList: ParsedHeaderField[];
  from: string;
  to: string;
  subject: string;
  date: string | null;
  messageId: string | null;
  authResults: string;
  receivedSpf: string;
  textBody: string;
  attachments: ParsedEmailAttachment[];
}

export interface SenderAuthVerdict {
  verified: boolean;
  senderDomain: string;
  spf: 'pass' | 'fail' | 'none';
  dkim: 'pass' | 'fail' | 'none';
  domainAllowed: boolean;
  /** authserv-id of the Authentication-Results header the verdict was read from, or null. */
  trustedAuthservId: string | null;
  reason: string;
}

/**
 * authserv-id written by Cloudflare Email Routing on the `Authentication-Results` and
 * `Received-SPF` headers it prepends to every inbound message before the Email Worker runs.
 */
export const CLOUDFLARE_EMAIL_ROUTING_AUTHSERV_ID = 'mx.cloudflare.net';

export interface SenderAuthOptions {
  /**
   * `email_routing` (default): the message came through Cloudflare Email Routing, so the
   * topmost `Authentication-Results` written by a trusted authserv-id decides SPF/DKIM.
   * `member_upload`: a signed-in fleet_manager uploaded the `.eml` by hand. Every header in
   * such a file is under the uploader's control, so no SPF/DKIM claim in it is believed;
   * the message is accepted on the member's own authority, still only from a proven domain.
   */
  mode?: 'email_routing' | 'member_upload';
  /** authserv-ids whose results are trusted. Default: Cloudflare Email Routing only. */
  trustedAuthservIds?: readonly string[];
}

export interface ExtractedMaritimeOperation {
  doc_kind: InboxDocKind;
  vessel_imo: string | null;
  vessel_name: string | null;
  unlocode: string | null;
  port_name: string | null;
  eta_utc: string | null;
  nor_tendered_utc: string | null;
  all_fast_utc: string | null;
  ops_commenced_utc: string | null;
  ops_completed_utc: string | null;
  sailed_utc: string | null;
  agent_name: string | null;
  terminal_name: string | null;
  cargo_type: string | null;
  cargo_quantity: number | null;
  cargo_unit: 'MT' | 'TEU' | 'CBM' | 'UNITS' | null;
  currency: string | null;
  total_amount: number | null;
  da_lines: DaLineItem[];
  source_snippet: string;
  confidence: number;
  needs_ai_fallback: boolean;
}

const KNOWN_PORTS: ReadonlyArray<{ unlocode: string; name: string; aliases: readonly string[] }> = [
  { unlocode: 'TRMER', name: 'Mersin', aliases: ['mersin', 'mip mersin', 'mersin international port'] },
  { unlocode: 'GRPIR', name: 'Piraeus', aliases: ['piraeus', 'pire', 'peiraias', 'piraeus container terminal'] },
  { unlocode: 'TRIST', name: 'Istanbul', aliases: ['istanbul', 'ambarli', 'haydarpasa', 'pendik'] },
  { unlocode: 'TRALI', name: 'Aliaga', aliases: ['aliaga', 'aliağa', 'nemrut bay', 'nemrut'] },
  { unlocode: 'TRIZM', name: 'Izmir', aliases: ['izmir', 'alsancak'] },
  { unlocode: 'TRISK', name: 'Iskenderun', aliases: ['iskenderun', 'limakport'] },
  { unlocode: 'TRGEM', name: 'Gemlik', aliases: ['gemlik', 'gemport', 'borusan port'] },
  { unlocode: 'TRIZT', name: 'Izmit', aliases: ['izmit', 'derince', 'evyapport', 'yarimca'] },
  { unlocode: 'GRSKG', name: 'Thessaloniki', aliases: ['thessaloniki', 'selanik'] },
  { unlocode: 'NLRTM', name: 'Rotterdam', aliases: ['rotterdam', 'maasvlakte', 'europoort'] },
  { unlocode: 'BEANR', name: 'Antwerp', aliases: ['antwerp', 'antwerpen'] },
  { unlocode: 'DEHAM', name: 'Hamburg', aliases: ['hamburg'] },
  { unlocode: 'SGSIN', name: 'Singapore', aliases: ['singapore'] },
  { unlocode: 'BRSSZ', name: 'Santos', aliases: ['santos'] },
  { unlocode: 'ESALG', name: 'Algeciras', aliases: ['algeciras'] },
  { unlocode: 'EGPSD', name: 'Port Said', aliases: ['port said'] },
  { unlocode: 'ROCND', name: 'Constanta', aliases: ['constanta', 'constanța'] },
];

const UNLOCODE_TO_NAME = new Map(KNOWN_PORTS.map((p) => [p.unlocode, p.name]));

const MONTH_MAP: Readonly<Record<string, number>> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });
const latin1Decoder = new TextDecoder('iso-8859-1');

function decodeBase64ToBytes(input: string): Uint8Array {
  const cleaned = input.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!cleaned) return new Uint8Array(0);
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return utf8Decoder.decode(new Uint8Array(bytes));
}

function decodeRfc2047Word(value: string): string {
  return value.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, _charset: string, enc: string, payload: string) => {
    try {
      if (enc.toUpperCase() === 'B') {
        return utf8Decoder.decode(decodeBase64ToBytes(payload));
      }
      return decodeQuotedPrintable(payload.replace(/_/g, ' '));
    } catch {
      return payload;
    }
  });
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(tr|p|div|li|br|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitHeaderAndBody(raw: string): { rawHeaders: string; body: string } {
  const sep = raw.indexOf('\r\n\r\n');
  if (sep !== -1) return { rawHeaders: raw.slice(0, sep), body: raw.slice(sep + 4) };
  const sepLf = raw.indexOf('\n\n');
  if (sepLf !== -1) return { rawHeaders: raw.slice(0, sepLf), body: raw.slice(sepLf + 2) };
  return { rawHeaders: raw, body: '' };
}

function parseHeaderList(rawHeaders: string): ParsedHeaderField[] {
  const out: ParsedHeaderField[] = [];
  const lines = rawHeaders.replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    if (/^[ \t]/.test(line)) {
      const last = out[out.length - 1];
      if (last) last.value = `${last.value} ${line.trim()}`.trim();
      continue;
    }
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    out.push({ name: line.slice(0, idx).trim().toLowerCase(), value: line.slice(idx + 1).trim() });
  }
  return out;
}

function parseHeaders(rawHeaders: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = rawHeaders.replace(/\r\n/g, '\n').split('\n');
  let curKey = '';
  for (const line of lines) {
    if (/^[ \t]/.test(line) && curKey) {
      out[curKey] = `${out[curKey]} ${line.trim()}`.trim();
      continue;
    }
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    curKey = line.slice(0, idx).trim().toLowerCase();
    const val = decodeRfc2047Word(line.slice(idx + 1).trim());
    out[curKey] = out[curKey] ? `${out[curKey]}; ${val}` : val;
  }
  return out;
}

function extractHeaderParam(headerVal: string, param: string): string | null {
  const re = new RegExp(`${param}\\s*=\\s*(?:"([^"]+)"|([^;\\s]+))`, 'i');
  const m = re.exec(headerVal);
  return (m?.[1] ?? m?.[2] ?? '').trim() || null;
}

async function inflateBytes(compressed: Uint8Array, format: 'deflate-raw' | 'deflate'): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    await writer.write(compressed as BufferSource);
    await writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Pure zero-dependency PDF text extractor supporting literal `(text) Tj`, array `[(a) -10 (b)] TJ`,
 * and FlateDecode streams via standard Web `DecompressionStream('deflate')`.
 */
async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const rawLatin = latin1Decoder.decode(bytes);
  const chunks: string[] = [];

  const collectTextOperators = (content: string) => {
    const tjLiteralRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = tjLiteralRe.exec(content)) !== null) {
      const unescaped = m[1].replace(/\\([()\\])/g, '$1').replace(/\\n/g, '\n');
      if (unescaped.trim()) chunks.push(unescaped);
    }
    const tjArrayRe = /\[([^\]]+)\]\s*TJ/g;
    while ((m = tjArrayRe.exec(content)) !== null) {
      const inner = m[1];
      const parts: string[] = [];
      const partRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let pm: RegExpExecArray | null;
      while ((pm = partRe.exec(inner)) !== null) {
        parts.push(pm[1].replace(/\\([()\\])/g, '$1'));
      }
      if (parts.length > 0) chunks.push(parts.join(''));
    }
  };

  collectTextOperators(rawLatin);

  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let sm: RegExpExecArray | null;
  while ((sm = streamRe.exec(rawLatin)) !== null) {
    const startOffset = sm.index + sm[0].indexOf('\n') + 1;
    const endOffset = sm.index + sm[0].lastIndexOf('endstream');
    let actualEnd = endOffset;
    if (actualEnd > startOffset && bytes[actualEnd - 1] === 0x0a) actualEnd -= 1;
    if (actualEnd > startOffset && bytes[actualEnd - 1] === 0x0d) actualEnd -= 1;
    if (actualEnd <= startOffset) continue;
    const slice = bytes.subarray(startOffset, actualEnd);
    const inflated = await inflateBytes(slice, 'deflate');
    if (inflated) {
      collectTextOperators(latin1Decoder.decode(inflated));
    }
  }

  return chunks.join('\n').trim();
}

function readUint16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}

function readUint32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Pure zero-dependency ZIP / OOXML `.xlsx` cell text extractor using Central Directory headers
 * (`0x02014b50`) and Web `DecompressionStream('deflate-raw')` (works with Excel, LibreOffice, and ExcelJS).
 */
async function extractXlsxText(bytes: Uint8Array): Promise<string> {
  // Locate End of Central Directory (0x06054b50)
  let eocdOff = -1;
  const minOff = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff === -1) return '';

  const cdCount = readUint16LE(bytes, eocdOff + 10);
  const cdOffset = readUint32LE(bytes, eocdOff + 16);
  const entries = new Map<string, Uint8Array>();

  let ptr = cdOffset;
  for (let idx = 0; idx < cdCount && ptr + 46 <= bytes.length; idx++) {
    if (readUint32LE(bytes, ptr) !== 0x02014b50) break;
    const method = readUint16LE(bytes, ptr + 10);
    const compSize = readUint32LE(bytes, ptr + 20);
    const nameLen = readUint16LE(bytes, ptr + 28);
    const extraLen = readUint16LE(bytes, ptr + 30);
    const commentLen = readUint16LE(bytes, ptr + 32);
    const localHeaderOff = readUint32LE(bytes, ptr + 42);
    const name = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (
      name === 'xl/sharedStrings.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)
    ) {
      if (localHeaderOff + 30 > bytes.length || readUint32LE(bytes, localHeaderOff) !== 0x04034b50) {
        continue;
      }
      const lNameLen = readUint16LE(bytes, localHeaderOff + 26);
      const lExtraLen = readUint16LE(bytes, localHeaderOff + 28);
      const dataStart = localHeaderOff + 30 + lNameLen + lExtraLen;
      const dataEnd = Math.min(bytes.length, dataStart + compSize);
      const slice = bytes.subarray(dataStart, dataEnd);
      if (method === 0) {
        entries.set(name, slice);
      } else if (method === 8) {
        const inflated = await inflateBytes(slice, 'deflate-raw');
        if (inflated) entries.set(name, inflated);
      }
    }
  }

  const sharedStrings: string[] = [];
  const ssBytes = entries.get('xl/sharedStrings.xml');
  if (ssBytes) {
    const ssXml = utf8Decoder.decode(ssBytes);
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
    let m: RegExpExecArray | null;
    while ((m = siRe.exec(ssXml)) !== null) {
      const tParts: string[] = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(m[1])) !== null) tParts.push(decodeXmlEntities(tm[1]));
      sharedStrings.push(tParts.join(''));
    }
  }

  const lines: string[] = [];
  const sheetNames = Array.from(entries.keys())
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort();
  for (const sheetName of sheetNames) {
    const xml = utf8Decoder.decode(entries.get(sheetName)!);
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(xml)) !== null) {
      const cells: string[] = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const attrs = cm[1];
        const inner = cm[2];
        const typeMatch = /\bt="([^"]+)"/.exec(attrs);
        const cellType = typeMatch?.[1] ?? '';
        if (cellType === 'inlineStr') {
          const tm = /<t\b[^>]*>([\s\S]*?)<\/t>/i.exec(inner);
          if (tm) cells.push(decodeXmlEntities(tm[1]).trim());
        } else {
          const vm = /<v>([\s\S]*?)<\/v>/i.exec(inner);
          if (!vm) continue;
          const rawVal = vm[1].trim();
          if (cellType === 's') {
            const sIdx = Number(rawVal);
            if (Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined) {
              cells.push(sharedStrings[sIdx].trim());
            }
          } else {
            cells.push(decodeXmlEntities(rawVal));
          }
        }
      }
      const rowText = cells.filter(Boolean).join(': ');
      if (rowText) lines.push(rowText);
    }
  }

  return lines.join('\n').trim();
}

async function decodeAttachmentText(filename: string, contentType: string, bytes: Uint8Array): Promise<string> {
  const lowerName = filename.toLowerCase();
  const lowerCt = contentType.toLowerCase();
  if (lowerName.endsWith('.pdf') || lowerCt.includes('application/pdf')) {
    return extractPdfText(bytes);
  }
  if (
    lowerName.endsWith('.xlsx') ||
    lowerCt.includes('spreadsheetml') ||
    lowerCt.includes('application/vnd.openxmlformats')
  ) {
    return extractXlsxText(bytes);
  }
  if (
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt') ||
    lowerCt.startsWith('text/')
  ) {
    const txt = utf8Decoder.decode(bytes);
    return lowerCt.includes('text/html') ? stripHtmlTags(txt) : txt.trim();
  }
  return '';
}

async function walkMimePart(
  rawPart: string,
  textParts: string[],
  htmlParts: string[],
  attachments: ParsedEmailAttachment[]
): Promise<void> {
  const { rawHeaders, body } = splitHeaderAndBody(rawPart);
  const headers = parseHeaders(rawHeaders);
  const ct = headers['content-type'] || 'text/plain; charset=utf-8';
  const cte = (headers['content-transfer-encoding'] || '').trim().toLowerCase();
  const cd = headers['content-disposition'] || '';

  if (/^multipart\//i.test(ct)) {
    const boundary = extractHeaderParam(ct, 'boundary');
    if (!boundary) return;
    const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const chunks = body.split(new RegExp(`--${escaped}(?:--)?\\r?\\n?`));
    for (const chunk of chunks.slice(1)) {
      const trimmed = chunk.trim();
      if (!trimmed || trimmed === '--') continue;
      await walkMimePart(trimmed, textParts, htmlParts, attachments);
    }
    return;
  }

  const filename = extractHeaderParam(cd, 'filename') || extractHeaderParam(ct, 'name');
  const isAttachment = Boolean(filename) || /^attachment/i.test(cd);

  if (isAttachment) {
    const bytes =
      cte === 'base64'
        ? decodeBase64ToBytes(body)
        : cte === 'quoted-printable'
          ? new TextEncoder().encode(decodeQuotedPrintable(body))
          : new TextEncoder().encode(body);
    const fname = filename || 'attachment.bin';
    const extractedText = await decodeAttachmentText(fname, ct, bytes);
    attachments.push({
      filename: fname,
      contentType: ct.split(';')[0].trim().toLowerCase(),
      bytes,
      extractedText,
    });
    return;
  }

  const decodedText =
    cte === 'base64'
      ? utf8Decoder.decode(decodeBase64ToBytes(body))
      : cte === 'quoted-printable'
        ? decodeQuotedPrintable(body)
        : body;

  if (/text\/html/i.test(ct)) {
    htmlParts.push(stripHtmlTags(decodedText));
  } else {
    textParts.push(decodedText.trim());
  }
}

export async function parseRawMimeEmail(rawInput: Uint8Array | string): Promise<ParsedMimeEmail> {
  const raw = typeof rawInput === 'string' ? rawInput : utf8Decoder.decode(rawInput);
  const { rawHeaders } = splitHeaderAndBody(raw);
  const headers = parseHeaders(rawHeaders);
  const headerList = parseHeaderList(rawHeaders);

  const textParts: string[] = [];
  const htmlParts: string[] = [];
  const attachments: ParsedEmailAttachment[] = [];
  await walkMimePart(raw, textParts, htmlParts, attachments);

  const textBody = (textParts.length > 0 ? textParts.join('\n\n') : htmlParts.join('\n\n')).trim();
  return {
    headers,
    headerList,
    from: headers['from'] || '',
    to: headers['to'] || '',
    subject: headers['subject'] || '',
    date: headers['date'] || null,
    messageId: headers['message-id'] || null,
    authResults: headers['authentication-results'] || '',
    receivedSpf: headers['received-spf'] || '',
    textBody,
    attachments,
  };
}

export function extractEmailAddress(raw: string): string {
  const angle = /<([^>\s]+@[^>\s]+)>/.exec(raw);
  if (angle) return angle[1].trim().toLowerCase();
  const bare = /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(raw);
  return bare ? bare[1].trim().toLowerCase() : raw.trim().toLowerCase();
}

export function extractDomainFromAddress(addr: string): string {
  const email = extractEmailAddress(addr);
  const at = email.lastIndexOf('@');
  return at >= 0 ? email.slice(at + 1).trim().toLowerCase() : '';
}

function domainAligned(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

function stripHeaderComments(value: string): string {
  // RFC 5322 comments may nest one level in practice; two passes cover it.
  return value.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' ');
}

interface AuthResultEntry {
  method: string;
  result: string;
  props: Record<string, string>;
}

/** Parses one `Authentication-Results` value (RFC 8601) into its authserv-id and results. */
export function parseAuthenticationResults(value: string): { authservId: string; results: AuthResultEntry[] } {
  const clean = stripHeaderComments(value);
  const segments = clean.split(';').map((seg) => seg.trim());
  const authservId = (segments.shift() || '').split(/\s+/)[0]?.trim().toLowerCase() ?? '';
  const results: AuthResultEntry[] = [];
  for (const seg of segments) {
    if (!seg) continue;
    const tokens = seg.split(/\s+/).filter(Boolean);
    const first = /^([a-z0-9_-]+)\s*=\s*([a-z0-9_-]+)$/i.exec(tokens[0] ?? '');
    if (!first) continue;
    const props: Record<string, string> = {};
    for (const tok of tokens.slice(1)) {
      const kv = /^([a-z0-9_.-]+)\s*=\s*"?([^"\s]+)"?$/i.exec(tok);
      if (kv) props[kv[1].toLowerCase()] = kv[2];
    }
    results.push({ method: first[1].toLowerCase(), result: first[2].toLowerCase(), props });
  }
  return { authservId, results };
}

/**
 * Verifies an inbound email before CAELUS processes it.
 *
 * 1. The visible `From:` domain (the identity DMARC protects) must be one of the company's
 *    domains whose ownership was proven by DNS TXT record.
 * 2. In `email_routing` mode only the topmost `Authentication-Results` header is read, and only
 *    when its authserv-id is our own receiver (Cloudflare Email Routing). A sender can put any
 *    `Authentication-Results: spf=pass` line in the message it sends; those sit lower in the
 *    header block and are ignored.
 * 3. SPF or DKIM must pass *aligned* with the `From:` domain (DMARC relaxed alignment).
 */
export function verifySenderDomainAuth(
  parsed: ParsedMimeEmail,
  envelopeFrom: string,
  allowedDomains: readonly string[],
  options: SenderAuthOptions = {}
): SenderAuthVerdict {
  const mode = options.mode ?? 'email_routing';
  const trustedIds = (options.trustedAuthservIds ?? [CLOUDFLARE_EMAIL_ROUTING_AUTHSERV_ID]).map((d) =>
    d.trim().toLowerCase()
  );
  const headerFromDomain = extractDomainFromAddress(parsed.from);
  const envDomain = extractDomainFromAddress(envelopeFrom || '');
  const senderDomain = headerFromDomain;

  const normalizedAllowed = allowedDomains
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
  const domainAllowed =
    Boolean(senderDomain) &&
    normalizedAllowed.some((d) => senderDomain === d || senderDomain.endsWith(`.${d}`));

  if (mode === 'member_upload') {
    return {
      verified: domainAllowed,
      senderDomain,
      spf: 'none',
      dkim: 'none',
      domainAllowed,
      trustedAuthservId: null,
      reason: domainAllowed ? 'member_attested_upload' : 'sender_domain_not_owned',
    };
  }

  const headerList = parsed.headerList ?? [];
  const topAuth = headerList.find((h) => h.name === 'authentication-results');
  const parsedTop = topAuth ? parseAuthenticationResults(topAuth.value) : null;
  const trustedTop = parsedTop && trustedIds.includes(parsedTop.authservId) ? parsedTop : null;

  let spf: 'pass' | 'fail' | 'none' = 'none';
  let dkim: 'pass' | 'fail' | 'none' = 'none';
  let spfAligned = false;
  let dkimAligned = false;

  if (trustedTop) {
    for (const r of trustedTop.results) {
      if (r.method === 'spf') {
        const mailFrom = r.props['smtp.mailfrom'] ?? '';
        const mailFromDomain = mailFrom.includes('@')
          ? extractDomainFromAddress(mailFrom)
          : mailFrom.toLowerCase() || envDomain;
        if (r.result === 'pass') {
          spf = 'pass';
          if (domainAligned(mailFromDomain, senderDomain)) spfAligned = true;
        } else if (spf !== 'pass' && (r.result === 'fail' || r.result === 'softfail' || r.result === 'permerror')) {
          spf = 'fail';
        }
      } else if (r.method === 'dkim') {
        const d = (r.props['header.d'] ?? r.props['header.i']?.replace(/^.*@/, '') ?? '').toLowerCase();
        if (r.result === 'pass') {
          dkim = 'pass';
          if (domainAligned(d, senderDomain)) dkimAligned = true;
        } else if (dkim !== 'pass' && (r.result === 'fail' || r.result === 'permerror')) {
          dkim = 'fail';
        }
      }
    }
  }

  // `Received-SPF` (RFC 7208 §9.1) is also prepended by the receiver: only the topmost one,
  // and only when our receiver wrote it, may fill in a missing SPF result.
  if (spf === 'none') {
    const topSpf = headerList.find((h) => h.name === 'received-spf');
    if (topSpf) {
      const v = topSpf.value.toLowerCase();
      const writtenByTrusted = trustedIds.some(
        (id) => v.includes(`receiver=${id}`) || v.includes(`(${id}:`) || v.includes(`(${id} `)
      );
      if (writtenByTrusted) {
        const res = /^\s*([a-z]+)/.exec(v)?.[1] ?? '';
        if (res === 'pass') {
          spf = 'pass';
          const env = /envelope-from=<?"?([^\s;">]+)/.exec(v)?.[1] ?? envelopeFrom;
          if (domainAligned(extractDomainFromAddress(env) || envDomain, senderDomain)) spfAligned = true;
        } else if (res === 'fail' || res === 'softfail' || res === 'permerror') {
          spf = 'fail';
        }
      }
    }
  }

  const authPassed = spfAligned || dkimAligned;
  const verified = domainAllowed && authPassed;

  let reason = 'verified';
  if (!domainAllowed) reason = 'sender_domain_not_owned';
  else if (!trustedTop && spf === 'none') reason = 'no_trusted_authentication_results';
  else if (!authPassed) reason = 'spf_dkim_verification_failed';

  return {
    verified,
    senderDomain,
    spf,
    dkim,
    domainAllowed,
    trustedAuthservId: trustedTop ? trustedTop.authservId : null,
    reason,
  };
}

function parseTimestampToIsoUtc(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  // 1. ISO-8601: 2026-12-16T08:30Z or 2026-12-16 08:30 UTC
  const isoM = /\b(20\d{2})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?\s*(?:Z|UTC|GMT|LT)?\b/i.exec(s);
  if (isoM) {
    const sec = isoM[6] ?? '00';
    const d = new Date(`${isoM[1]}-${isoM[2]}-${isoM[3]}T${isoM[4]}:${isoM[5]}:${sec}Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  // 2. DD/MM/YYYY HH:MM or DD.MM.YYYY HH:MM
  const dmyNum = /\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})[,\s]+(\d{2}):(\d{2})(?:\s*(?:hrs?|UTC|GMT|LT|Z))?\b/i.exec(s);
  if (dmyNum) {
    const day = dmyNum[1].padStart(2, '0');
    const mon = dmyNum[2].padStart(2, '0');
    const d = new Date(`${dmyNum[3]}-${mon}-${day}T${dmyNum[4]}:${dmyNum[5]}:00Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  // 3. DD MMM YYYY HH:MM (e.g. 16 Dec 2026 08:15 UTC)
  const dmyWord = /\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})(?:[,\s@at]+)?(\d{2}):(\d{2})(?:\s*(?:hrs?|UTC|GMT|LT|Z))?\b/i.exec(s);
  if (dmyWord) {
    const monNum = MONTH_MAP[dmyWord[2].toLowerCase()];
    if (monNum) {
      const day = dmyWord[1].padStart(2, '0');
      const mon = String(monNum).padStart(2, '0');
      const d = new Date(`${dmyWord[3]}-${mon}-${day}T${dmyWord[4]}:${dmyWord[5]}:00Z`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return null;
}

function parseLocaleNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/[^\d.,]/g, '');
  if (!cleaned) return null;
  // Detect European 12.345,67 vs US 12,345.67
  if (/\d+\.\d{3},\d{1,2}$/.test(cleaned)) {
    const n = Number(cleaned.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  if (/\d+,\d{1,2}$/.test(cleaned) && !cleaned.includes('.')) {
    const n = Number(cleaned.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(cleaned.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function detectDocumentKind(subject: string, corpus: string): InboxDocKind {
  const s = `${subject}\n${corpus.slice(0, 1200)}`;
  if (/\b(?:proforma\s+da|final\s+da|disbursement\s+account|proforma\s+disbursement|pda\s*#|fda\s*#|masraf\s+hesab[ıi])\b/i.test(s)) {
    return 'DA';
  }
  if (/\b(?:statement\s+of\s+facts|\bsof\b|time\s*sheet|olay\s+tutana[gğ][ıi])\b/i.test(s)) {
    return 'SOF';
  }
  if (/\b(?:notice\s+of\s+readiness|\bnor\b\s+(?:tendered|notice|letter)|haz[ıi]rl[ıi]k\s+mektubu)\b/i.test(s)) {
    return 'NOR';
  }
  if (/\b(?:eta\s+update|revised\s+eta|arrival\s+notice|pre-?arrival|line-?up|berth\s+prospects|24h\s+notice|72h\s+notice)\b/i.test(s)) {
    return 'ETA_UPDATE';
  }
  return 'OPS_NOTE';
}

function extractVesselImo(corpus: string): string | null {
  const matches = corpus.matchAll(/\bIMO\s*(?:NO\.?|NUMBER|#)?\s*[:-]?\s*(\d{7})\b/gi);
  for (const m of matches) {
    if (isValidImo(m[1])) return m[1];
  }
  return null;
}

function extractVesselName(subject: string, corpus: string): string | null {
  const combined = `${subject}\n${corpus}`;
  const patterns = [
    /\b(?:VESSEL(?:\s+NAME)?|SHIP(?:\s+NAME)?|GEM[İI])\s*[:-]\s*(?:M\/?V|MT|M\/T|S\/S|MV)?\s*([A-Z0-9][A-Z0-9 .'-]{2,42})/i,
    /\b(?:M\/V|M\/T|MV|MT)\s+([A-Z][A-Z0-9 .'-]{2,36}?)(?=\s*(?:\(|\/|,|IMO\b|@|AT\b|\||-|\r|\n|$))/i,
  ];
  for (const re of patterns) {
    const m = re.exec(combined);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/\b(?:IMO|VOY|VOYAGE|ARRIVAL|NOR|SOF|DA|ETA)\b.*$/i, '')
        .replace(/[\s,.\-|/:]+$/, '')
        .trim();
      if (cleaned.length >= 3) return cleaned.toUpperCase();
    }
  }
  return null;
}

function extractPort(subject: string, corpus: string): { unlocode: string | null; port_name: string | null } {
  const combined = `${subject}\n${corpus}`;
  // 1. Explicit UN/LOCODE label or known 5-char code in parens / port line
  const explicit = /\b(?:UN\/?LOCODE|LOCODE|PORT\s+CODE)\s*[:-]?\s*([A-Z]{2}[A-Z0-9]{3})\b/i.exec(combined);
  if (explicit) {
    const code = explicit[1].toUpperCase();
    return { unlocode: code, port_name: UNLOCODE_TO_NAME.get(code) ?? code };
  }
  for (const p of KNOWN_PORTS) {
    if (new RegExp(`\\b${p.unlocode}\\b`).test(combined)) {
      return { unlocode: p.unlocode, port_name: p.name };
    }
  }
  // 2. Port line or known port alias
  const lower = combined.toLowerCase();
  for (const p of KNOWN_PORTS) {
    for (const alias of p.aliases) {
      if (new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower)) {
        return { unlocode: p.unlocode, port_name: p.name };
      }
    }
  }
  const portLine = /\b(?:PORT(?:\s+OF\s+CALL)?|L[İI]MAN)\s*[:-]\s*([A-Za-zÀ-ÿ .'-]{3,40})/i.exec(combined);
  if (portLine?.[1]) {
    return { unlocode: null, port_name: portLine[1].trim() };
  }
  return { unlocode: null, port_name: null };
}

function extractLabeledTimestamp(corpus: string, labelPatterns: readonly RegExp[]): string | null {
  const lines = corpus.split(/\r?\n/);
  for (const re of labelPatterns) {
    for (const line of lines) {
      if (!re.test(line)) continue;
      const ts = parseTimestampToIsoUtc(line);
      if (ts) return ts;
    }
  }
  return null;
}

function extractAgentName(corpus: string): string | null {
  const re =
    /\b(?:PORT\s+AGENT|SHIP(?:'S)?\s+AGENT|AGENCY|APPOINTED\s+AGENT|AGENTS?\s+AT\s+PORT|ACENTE)\s*[:-]\s*([^\r\n;|]{3,80})/i;
  const m = re.exec(corpus);
  if (m?.[1]) {
    return m[1].replace(/\s*\(as\s+agents?\s+only\)\s*/i, '').trim();
  }
  const asAgents = /^([A-Z][A-Za-z0-9 &.,'-]{3,60})\s*\(?as\s+agents?\s+only\)?/im.exec(corpus);
  return asAgents?.[1]?.trim() || null;
}

function extractTerminalName(corpus: string): string | null {
  const re = /\b(?:TERMINAL|BERTH|QUAY|PIER|RIHTIM)\s*[:-]\s*([^\r\n;|]{2,70})/i;
  const m = re.exec(corpus);
  return m?.[1]?.trim() || null;
}

function extractCargo(corpus: string): {
  cargo_type: string | null;
  cargo_quantity: number | null;
  cargo_unit: 'MT' | 'TEU' | 'CBM' | 'UNITS' | null;
} {
  const cargoLine = /\b(?:CARGO|COMMODITY|Y[ÜU]K)\s*[:-]\s*([^\r\n;]{3,90})/i.exec(corpus);
  const searchArea = cargoLine?.[1] ?? corpus;
  const qtyRe = /([\d.,]+)\s*(MT|M\/T|TONS?|METRIC\s+TONS?|TEU|CBM|M3|UNITS)\b(?:\s+(?:OF\s+)?([A-Za-z0-9 /'-]{3,40}))?/i;
  const qm = qtyRe.exec(searchArea);
  let qty: number | null = null;
  let unit: 'MT' | 'TEU' | 'CBM' | 'UNITS' | null = null;
  let cargoType: string | null = null;

  if (qm) {
    qty = parseLocaleNumber(qm[1]);
    const uRaw = qm[2].toUpperCase();
    if (uRaw.startsWith('TEU')) unit = 'TEU';
    else if (uRaw === 'CBM' || uRaw === 'M3') unit = 'CBM';
    else if (uRaw === 'UNITS') unit = 'UNITS';
    else unit = 'MT';
    if (qm[3]) {
      cargoType = qm[3].replace(/[.,;:\s]+$/, '').trim();
    }
  }
  if (!cargoType && cargoLine?.[1]) {
    cargoType = cargoLine[1]
      .replace(/[\d.,]+\s*(?:MT|M\/T|TONS?|METRIC\s+TONS?|TEU|CBM|M3|UNITS)\b/gi, '')
      .replace(/^[\s\-:,/]+|[\s\-:,/]+$/g, '')
      .trim() || null;
  }
  return { cargo_type: cargoType, cargo_quantity: qty, cargo_unit: unit };
}

const DA_LINE_PATTERNS: ReadonlyArray<{ code: DaLineCode; re: RegExp }> = [
  { code: 'port_dues', re: /\b(?:port\s+dues?|harbour\s+dues?|tonnage\s+dues?|liman\s+resmi)\b/i },
  { code: 'pilotage', re: /\b(?:pilotage|pilot\s+fee|k[ıi]lavuzluk)\b/i },
  { code: 'towage', re: /\b(?:towage|tug(?:boat)?\s*(?:hire|fee|assistance)?|r[öo]mork[öo]r)\b/i },
  { code: 'mooring', re: /\b(?:mooring|unmooring|linesmen|palamar)\b/i },
  { code: 'agency_fee', re: /\b(?:agency\s+fee|attendance\s+fee|husbandry\s+fee|acente\s+[üu]creti)\b/i },
  { code: 'light_dues', re: /\b(?:light\s+dues?|fener|sanitary\s+dues?|tahlisiye)\b/i },
  { code: 'customs_health', re: /\b(?:customs|health|immigration|free\s+pratique|g[üu]mr[üu]k)\b/i },
  { code: 'launch_boat', re: /\b(?:launch\s+boat|service\s+boat|motor\s+hire)\b/i },
  { code: 'waste_marpol', re: /\b(?:waste|sludge|garbage|marpol)\b/i },
];

function extractDaAmounts(corpus: string): {
  currency: string | null;
  total_amount: number | null;
  da_lines: DaLineItem[];
} {
  let currency: string | null = null;
  const currMatch = /\b(USD|EUR|GBP|TRY)\b/.exec(corpus);
  if (currMatch) currency = currMatch[1].toUpperCase();
  else if (corpus.includes('€')) currency = 'EUR';
  else if (corpus.includes('$')) currency = 'USD';

  const daLines: DaLineItem[] = [];
  const lines = corpus.split(/\r?\n/);

  for (const line of lines) {
    if (/\btotal\b/i.test(line)) continue;
    for (const pat of DA_LINE_PATTERNS) {
      if (!pat.re.test(line)) continue;
      const amtMatch = /(?:(USD|EUR|GBP|TRY|€|\$)\s*)?([\d.,]+)(?:\s*(USD|EUR|GBP|TRY))?\s*$/i.exec(line.trim());
      if (!amtMatch) break;
      const val = parseLocaleNumber(amtMatch[2]);
      if (val !== null && val > 0) {
        const lineCurr = (amtMatch[1] || amtMatch[3] || currency || 'USD')
          .replace('€', 'EUR')
          .replace('$', 'USD')
          .toUpperCase();
        if (!currency) currency = lineCurr;
        daLines.push({
          line_code: pat.code,
          description: line.split(/[:\t]| {2,}/)[0].trim().slice(0, 80),
          amount: round2(val),
          currency: lineCurr,
        });
      }
      break;
    }
  }

  let totalAmount: number | null = null;
  const totalRe =
    /\b(?:GRAND\s+TOTAL|TOTAL\s+(?:PROFORMA\s+|FINAL\s+)?(?:DA|DISBURSEMENT(?:\s+ACCOUNT)?|AMOUNT|DUE|PAYABLE)|PROFORMA\s+TOTAL|FINAL\s+DA\s+TOTAL)\b[^0-9\r\n]{0,20}(?:(USD|EUR|GBP|TRY|€|\$)\s*)?([\d.,]+)(?:\s*(USD|EUR|GBP|TRY))?/i;
  const tm = totalRe.exec(corpus);
  if (tm) {
    totalAmount = parseLocaleNumber(tm[2]);
    const tCurr = (tm[1] || tm[3] || '').replace('€', 'EUR').replace('$', 'USD').toUpperCase();
    if (tCurr) currency = tCurr;
  } else if (daLines.length > 0) {
    totalAmount = round2(daLines.reduce((acc, l) => acc + l.amount, 0));
  }

  return { currency, total_amount: totalAmount !== null ? round2(totalAmount) : null, da_lines: daLines };
}

/**
 * Deterministic-first maritime operations extractor.
 * Extracts vessel, port, operational timestamps, agent, terminal, cargo, and DA amounts
 * from subject, plain/HTML body, and PDF/XLSX/CSV attachments.
 */
export function extractMaritimeOperationsFromEmail(parsed: ParsedMimeEmail): ExtractedMaritimeOperation {
  const attachmentText = parsed.attachments
    .map((a) => (a.extractedText ? `[ATTACHMENT ${a.filename}]\n${a.extractedText}` : ''))
    .filter(Boolean)
    .join('\n\n');
  const corpus = [parsed.subject, parsed.textBody, attachmentText].filter(Boolean).join('\n\n');

  const docKind = detectDocumentKind(parsed.subject, corpus);
  const vesselImo = extractVesselImo(corpus);
  const vesselName = extractVesselName(parsed.subject, corpus);
  const { unlocode, port_name } = extractPort(parsed.subject, corpus);

  const etaUtc = extractLabeledTimestamp(corpus, [/\b(?:REVISED\s+ETA|ETA(?:\s+PORT|\s+PILOT)?|ESTIMATED\s+TIME\s+OF\s+ARRIVAL)\b/i]);
  const norTenderedUtc = extractLabeledTimestamp(corpus, [/\b(?:NOR\s+TENDERED|NOTICE\s+OF\s+READINESS\s+TENDERED|NOR\s+TIME|TENDERED\s+NOR)\b/i]);
  const allFastUtc = extractLabeledTimestamp(corpus, [/\b(?:ALL\s+FAST|ALL\s+MADE\s+FAST|BERTHED(?:\s+ALL\s+FAST)?)\b/i]);
  const opsCommencedUtc = extractLabeledTimestamp(corpus, [/\b(?:COMMENCED\s+(?:DISCHARGING|LOADING|CARGO\s+OPS|OPERATIONS)|CARGO\s+OPS\s+COMMENCED)\b/i]);
  const opsCompletedUtc = extractLabeledTimestamp(corpus, [/\b(?:COMPLETED\s+(?:DISCHARGING|LOADING|CARGO\s+OPS|OPERATIONS)|CARGO\s+OPS\s+COMPLETED)\b/i]);
  const sailedUtc = extractLabeledTimestamp(corpus, [/\b(?:SAILED|DEPARTED|VESSEL\s+SAILED|ATD|CAST\s+OFF)\b/i]);

  const agentName = extractAgentName(corpus);
  const terminalName = extractTerminalName(corpus);
  const cargo = extractCargo(corpus);
  const da = extractDaAmounts(corpus);

  const populatedSignals = [
    vesselImo,
    vesselName,
    unlocode || port_name,
    etaUtc || norTenderedUtc || allFastUtc || opsCommencedUtc || opsCompletedUtc || sailedUtc,
    agentName,
    terminalName,
    cargo.cargo_type || cargo.cargo_quantity,
    da.total_amount,
  ].filter((x) => x !== null && x !== undefined).length;

  const confidence = Math.min(0.98, round2(0.35 + populatedSignals * 0.09));
  const needsAiFallback = !vesselImo || (!unlocode && !port_name) || populatedSignals < 3;

  const snippetSource = [parsed.subject, parsed.textBody || attachmentText].filter(Boolean).join(' — ');
  const sourceSnippet = snippetSource.replace(/\s+/g, ' ').trim().slice(0, 480);

  return {
    doc_kind: docKind,
    vessel_imo: vesselImo,
    vessel_name: vesselName,
    unlocode,
    port_name,
    eta_utc: etaUtc,
    nor_tendered_utc: norTenderedUtc,
    all_fast_utc: allFastUtc,
    ops_commenced_utc: opsCommencedUtc,
    ops_completed_utc: opsCompletedUtc,
    sailed_utc: sailedUtc,
    agent_name: agentName,
    terminal_name: terminalName,
    cargo_type: cargo.cargo_type,
    cargo_quantity: cargo.cargo_quantity,
    cargo_unit: cargo.cargo_unit,
    currency: da.currency,
    total_amount: da.total_amount,
    da_lines: da.da_lines,
    source_snippet: sourceSnippet,
    confidence,
    needs_ai_fallback: needsAiFallback,
  };
}

/**
 * Local offline batch extractor for Tauri 2 local mail folders (Task 12):
 * processes `.eml` files entirely on-device with zero network calls.
 */
export async function extractFromLocalMailFolder(
  files: ReadonlyArray<{ filename: string; rawBytes: Uint8Array }>
): Promise<Array<{ filename: string; parsed: ParsedMimeEmail; extracted: ExtractedMaritimeOperation }>> {
  const results = await Promise.all(
    files.map(async (f) => {
      const parsed = await parseRawMimeEmail(f.rawBytes);
      const extracted = extractMaritimeOperationsFromEmail(parsed);
      return { filename: f.filename, parsed, extracted };
    })
  );
  return results;
}
