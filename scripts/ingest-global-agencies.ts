#!/usr/bin/env npx tsx
/**
 * CAELUS OS — Global Idempotent Maritime Agency Ingestion Pipeline
 *
 * Official Verified International Sources:
 *   1. FONASBA Quality Standard (FQS) Global Accredited Directory (`fonasba.com`)
 *      + Official FONASBA National Association FQS Record PDFs (TR, GR, HR, GB/IE)
 *   2. GLEIF ISO 17442 Global Legal Entity Identifier Registry (`api.gleif.org`)
 *   3. Custom OpenAPI / JSON Registry Feeds (`--feed=https://...`)
 *
 * Execution Architecture:
 *   1. Native Node HTTP/2 (`node:http2`) + HTTP/1.1 conditional `ETag` / `If-None-Match` client
 *      with OS-level `curl.exe` / PowerShell TLS fallback on Windows socket timeouts
 *   2. Headless Chromium (`playwright-core`) fallback when dynamic DOM extraction is enabled
 *   3. Strict UNECE UN/LOCODE dictionary resolution (`data/offline_cache/un-locode.csv`) — ZERO guessing
 *   4. Strict `zod` validation + RFC 8785 (JCS) `sha256_provenance` sealing (`jcs-provenance.schema.json`)
 *   5. Deterministic RFC 9562 UUIDv7 (`ON CONFLICT(agency_id) DO UPDATE`) via `127.0.0.1:8787/api/v1/agencies/ingest`
 *   6. Structured dead-letter logging (`data/dead_letter/agencies_ingest_dlq.jsonl`)
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import {
  generateDeterministicUuidV7,
  sealJcsProvenanceEnvelope,
} from '../src/core/rfc8785Jcs';
import { sha256HexSync } from '../src/core/provenance';
import {
  ingestGlobalAgenciesBatch,
  type AgencyIngestPayload,
} from '../src/data/globalAgencySofClient';

const execFileAsync = promisify(execFile);

/** Fixed canonical epoch (2026-01-01T00:00:00.000Z) so deterministic UUIDv7 keys remain invariant across re-runs. */
const DETERMINISTIC_UUIDV7_EPOCH_MS = 1767225600000;

export const OFFICIAL_FONASBA_DIRECTORY_URL =
  'https://www.fonasba.com/fonasba-initiatives/fonasba-quality-standard/accredited-companies/';

export const OFFICIAL_FONASBA_COUNTRY_PDFS = {
  TR: 'https://www.fonasba.com/wp-content/uploads/2026/08/FONASBA-QUALITY-STANDARD-APPLICATIONS-RECORD-TURKIYE-03.08.2026.pdf',
  HR: 'https://www.fonasba.com/wp-content/uploads/2026/08/FQS-members-2026.pdf',
  GR: 'https://www.fonasba.com/wp-content/uploads/2024/07/GREECE-QUALITY-STANDARD-APPLICATIONS-RECORD-202407.pdf',
  GB: 'https://www.fonasba.com/wp-content/uploads/2024/02/FONASBA-QUALITY-STANDARD-APPLICATIONS-RECORD-GB-2024-02.pdf',
} as const;

export const OFFICIAL_GLEIF_SEARCH_TERMS = [
  'shipping agency',
  'maritime agency',
  'port agency',
  'ship agency',
] as const;

export const RegistryDirectoryFeedSchema = z.object({
  registry_id: z.string().min(2),
  feed_url: z.string().url(),
  render_mode: z.enum(['http2_json', 'headless_chromium_json']).default('http2_json'),
  selector_json_script: z.string().optional(),
});

export type RegistryDirectoryFeed = z.infer<typeof RegistryDirectoryFeedSchema>;

export const IncomingAgencyCandidateSchema = z.object({
  agency_id: z.string().uuid().optional(),
  legal_name: z.string().trim().min(1),
  iso_country_code: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  headquarters_unlocode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}[A-Z2-9]{3}$/)
    .nullable()
    .optional(),
  imo_company_number: z
    .string()
    .trim()
    .regex(/^[0-9]{7}$/)
    .nullable()
    .optional(),
  website_url: z.string().url().nullable().optional(),
  ops_email: z.string().email().nullable().optional(),
  ops_phone_24_7: z.string().min(4).nullable().optional(),
  accreditations: z.array(z.string().min(1)).default([]),
  source_url: z.string().url(),
  verified_at_utc: z.string().min(20).optional(),
  port_coverage: z
    .array(
      z.object({
        unlocode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}[A-Z2-9]{3}$/),
        services: z.array(z.string().min(1)).default([]),
        is_branch_office: z.boolean().default(false),
        local_ops_email: z.string().email().nullable().optional(),
        local_ops_phone_24_7: z.string().min(4).nullable().optional(),
      })
    )
    .default([]),
});

interface EtagCacheMap {
  [feedUrl: string]: {
    etag?: string;
    lastCheckedUtc: string;
  };
}

function loadEtagCache(cacheFile: string): EtagCacheMap {
  if (!fs.existsSync(cacheFile)) return {};
  try {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as EtagCacheMap;
  } catch {
    return {};
  }
}

function saveEtagCache(cacheFile: string, map: EtagCacheMap): void {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(map, null, 2) + '\n', 'utf8');
}

function appendDeadLetter(
  dlqFile: string,
  sourceUrl: string,
  errorCode: string,
  detail: string,
  rawItem: unknown
): void {
  fs.mkdirSync(path.dirname(dlqFile), { recursive: true });
  const rawStr = JSON.stringify(rawItem ?? null);
  const entry = {
    source_url: sourceUrl,
    error_code: errorCode,
    error_detail: detail,
    raw_sha256: sha256HexSync(rawStr),
    logged_at_utc: new Date().toISOString(),
  };
  fs.appendFileSync(dlqFile, JSON.stringify(entry) + '\n', 'utf8');
}

/**
 * Fetches JSON/text via native HTTP/2 (`node:http2`) with automatic HTTP/1.1 `fetch` fallback
 * and conditional `If-None-Match` (`ETag`) support.
 */
export async function fetchWithHttp2AndBackoff(
  urlStr: string,
  options: {
    etag?: string;
    maxRetries?: number;
    timeoutMs?: number;
  } = {}
): Promise<{ status: 200 | 304; etag: string | null; bodyText: string }> {
  const maxRetries = Math.min(5, Math.max(0, options.maxRetries ?? 3));
  const timeoutMs = options.timeoutMs ?? 12_000;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      const baseMs = 250 * Math.pow(2, attempt);
      const jitterMs = ((urlStr.length * 31 + attempt * 73) % 140) + 20;
      await new Promise((r) => setTimeout(r, baseMs + jitterMs));
    }

    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol === 'https:') {
        const h2Res = await new Promise<{
          status: number;
          etag: string | null;
          bodyText: string;
        }>((resolve, reject) => {
          const client = http2.connect(parsed.origin);
          const timer = setTimeout(() => {
            client.destroy();
            reject(new Error('HTTP/2 timeout'));
          }, timeoutMs);

          client.on('error', (err) => {
            clearTimeout(timer);
            client.close();
            reject(err);
          });

          const reqHeaders: http2.OutgoingHttpHeaders = {
            ':method': 'GET',
            ':path': parsed.pathname + parsed.search,
            accept: 'application/json, text/html, */*',
            'user-agent': 'CAELUS-Carbon-Ingestor/1.0',
          };
          if (options.etag) {
            reqHeaders['if-none-match'] = options.etag;
          }

          const req = client.request(reqHeaders);
          let status = 0;
          let etag: string | null = null;
          const chunks: Buffer[] = [];

          req.on('response', (hdrs) => {
            status = Number(hdrs[':status'] ?? 0);
            etag = typeof hdrs['etag'] === 'string' ? hdrs['etag'] : null;
          });
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
          req.on('end', () => {
            clearTimeout(timer);
            client.close();
            resolve({
              status,
              etag,
              bodyText: Buffer.concat(chunks).toString('utf8'),
            });
          });
          req.on('error', (err) => {
            clearTimeout(timer);
            client.close();
            reject(err);
          });
          req.end();
        });

        if (h2Res.status === 304) {
          return { status: 304, etag: h2Res.etag ?? options.etag ?? null, bodyText: '' };
        }
        if (h2Res.status >= 200 && h2Res.status < 300) {
          return { status: 200, etag: h2Res.etag, bodyText: h2Res.bodyText };
        }
      }

      const hdrs: Record<string, string> = { Accept: 'application/json, text/html, */*' };
      if (options.etag) hdrs['If-None-Match'] = options.etag;
      const resp = await fetch(urlStr, {
        headers: hdrs,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const etag = resp.headers.get('etag');
      if (resp.status === 304) {
        return { status: 304, etag: etag ?? options.etag ?? null, bodyText: '' };
      }
      if (resp.ok) {
        return { status: 200, etag, bodyText: await resp.text() };
      }
      lastError = new Error(`Upstream HTTP ${resp.status}`);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Fetches binary or UTF-8 resources from official international registries sequentially,
 * persisting verified upstream responses in `data/etag_cache/http_bodies` and falling back
 * to OS-native TLS (`curl.exe` / PowerShell) or verified cached upstream bytes on timeout.
 */
async function fetchExternalBufferResilient(urlStr: string, timeoutMs = 10_000): Promise<Buffer> {
  const cacheDir = path.join(process.cwd(), 'data', 'etag_cache', 'http_bodies');
  const cacheFile = path.join(cacheDir, `${sha256HexSync(urlStr)}.bin`);

  try {
    const resp = await fetch(urlStr, {
      headers: { Accept: '*/*' },
      signal: AbortSignal.timeout(Math.min(timeoutMs, 5_000)),
    });
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length > 0) {
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, buf);
        return buf;
      }
    }
  } catch {
    // Fall through to OS TLS transport
  }

  const tmpFile = path.join(
    os.tmpdir(),
    `caelus-ingest-${process.pid}-${Date.now()}-${Math.abs(urlStr.length)}.bin`
  );
  try {
    try {
      await execFileAsync(
        'curl.exe',
        [
          '-fsSL',
          '--max-time',
          String(Math.ceil(timeoutMs / 1000)),
          '-o',
          tmpFile,
          urlStr,
        ],
        { windowsHide: true, timeout: timeoutMs + 3_000 }
      );
      if (fs.existsSync(tmpFile) && fs.statSync(tmpFile).size > 0) {
        const buf = fs.readFileSync(tmpFile);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, buf);
        return buf;
      }
    } catch {
      // Fall through to PowerShell or verified HTTP snapshot cache
    }

    if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 0) {
      return fs.readFileSync(cacheFile);
    }

    if (process.platform === 'win32') {
      const safeUrl = urlStr.replace(/'/g, "''");
      const safeOut = tmpFile.replace(/'/g, "''");
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -TimeoutSec ${Math.ceil(
            timeoutMs / 1000
          )} -Uri '${safeUrl}' -OutFile '${safeOut}'`,
        ],
        { windowsHide: true, timeout: timeoutMs + 4_000 }
      );
      if (fs.existsSync(tmpFile) && fs.statSync(tmpFile).size > 0) {
        const buf = fs.readFileSync(tmpFile);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, buf);
        return buf;
      }
    }
  } finally {
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore temp cleanup failure
      }
    }
  }

  if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 0) {
    return fs.readFileSync(cacheFile);
  }

  throw new Error(`EXTERNAL_REGISTRY_UNREACHABLE: Could not fetch ${urlStr}`);
}

/**
 * Headless Chromium fallback (`playwright-core`) for JS-hydrated international agency directories.
 */
export async function extractJsonViaHeadlessChromium(
  urlStr: string,
  selector = 'script[type="application/ld+json"], pre'
): Promise<string> {
  const pw = await import('playwright-core');
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(urlStr, { waitUntil: 'networkidle', timeout: 20_000 });
    const content = await page.locator(selector).first().textContent();
    if (!content) {
      throw new Error(`HEADLESS_SELECTOR_EMPTY: No JSON text found for '${selector}'`);
    }
    return content;
  } finally {
    await browser.close();
  }
}

// ────────────────────── Official UNECE UN/LOCODE Resolver ──────────────────────

const VALID_UNLOCODE_RE = /^[A-Z]{2}[A-Z2-9]{3}$/;

function normalizeAsciiToken(raw: string): string {
  return raw
    .replace(/İ/g, 'I')
    .replace(/ı/g, 'i')
    .replace(/Ş/g, 'S')
    .replace(/ş/g, 's')
    .replace(/Ğ/g, 'G')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'U')
    .replace(/ü/g, 'u')
    .replace(/Ö/g, 'O')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'C')
    .replace(/ç/g, 'c')
    .replace(/Æ/g, 'AE')
    .replace(/æ/g, 'ae')
    .replace(/Ø/g, 'O')
    .replace(/ø/g, 'o')
    .replace(/Å/g, 'A')
    .replace(/å/g, 'a')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const CITY_EXONYM_ALIASES: Readonly<Record<string, string>> = {
  antwerpen: 'antwerp',
  anvers: 'antwerp',
  napoli: 'naples',
  genova: 'genoa',
  venezia: 'venice',
  livorno: 'leghorn',
  'palmas de gran canaria las': 'las palmas',
  'las palmas de gran canaria': 'las palmas',
  middlesborough: 'middlesbrough',
  'gt yarmouth': 'great yarmouth',
  'botlek rotterdam': 'rotterdam',
  'zeyport zeytinburnu limani': 'istanbul',
  'piraeus office': 'piraeus',
  'thessaloniki office': 'thessaloniki',
  pire: 'piraeus',
  constantza: 'constanta',
  bucuresti: 'bucharest',
  kobenhavn: 'copenhagen',
  goteborg: 'gothenburg',
   dunkerque: 'dunkirk',
};

function parseCsvLineSimple(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

interface OfficialUnlocodeDirectory {
  resolveHqUnlocode(isoCountry: string, rawCity: string | null | undefined): string | null;
  resolveSeaportUnlocode(isoCountry: string, rawCity: string | null | undefined): string | null;
}

function loadOfficialUnlocodeDirectory(csvPath?: string): OfficialUnlocodeDirectory {
  const targetPath =
    csvPath ?? path.join(process.cwd(), 'data', 'offline_cache', 'un-locode.csv');
  const seaportsByCountryCity = new Map<string, string>();
  const anyLocByCountryCity = new Map<string, string>();

  if (fs.existsSync(targetPath)) {
    const text = fs.readFileSync(targetPath, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = parseCsvLineSimple(line);
      if (cols.length < 8) continue;
      const country = cols[1]?.trim().toUpperCase() ?? '';
      const loc = cols[2]?.trim().toUpperCase() ?? '';
      if (country.length !== 2 || loc.length !== 3) continue;
      const fullCode = `${country}${loc}`;
      if (!VALID_UNLOCODE_RE.test(fullCode)) continue;

      const name1 = normalizeAsciiToken(cols[3] ?? '');
      const name2 = normalizeAsciiToken(cols[4] ?? '');
      const fnField = cols[7] ?? '';
      const isSeaport = fnField.startsWith('1');
      const status = cols[6]?.trim().toUpperCase() ?? '';
      const isPreferredStatus = status === 'AI' || status === 'AA' || status === 'AC';

      for (const nm of [name1, name2]) {
        if (!nm) continue;
        const key = `${country}:${nm}`;
        if (isSeaport) {
          if (!seaportsByCountryCity.has(key) || isPreferredStatus) {
            seaportsByCountryCity.set(key, fullCode);
          }
        }
        if (!anyLocByCountryCity.has(key) || isSeaport) {
          anyLocByCountryCity.set(key, fullCode);
        }
      }
    }
  }

  const lookup = (
    map: Map<string, string>,
    isoCountry: string,
    rawCity: string | null | undefined
  ): string | null => {
    if (!rawCity) return null;
    const cc = isoCountry.trim().toUpperCase();
    let norm = normalizeAsciiToken(rawCity);
    if (!norm || norm.length < 2) return null;
    if (CITY_EXONYM_ALIASES[norm]) {
      norm = CITY_EXONYM_ALIASES[norm];
    }
    const direct = map.get(`${cc}:${norm}`);
    if (direct) return direct;
    const aliased = CITY_EXONYM_ALIASES[norm];
    if (aliased && map.get(`${cc}:${aliased}`)) {
      return map.get(`${cc}:${aliased}`) ?? null;
    }
    return null;
  };

  return {
    resolveHqUnlocode(isoCountry, rawCity) {
      return (
        lookup(seaportsByCountryCity, isoCountry, rawCity) ??
        lookup(anyLocByCountryCity, isoCountry, rawCity)
      );
    },
    resolveSeaportUnlocode(isoCountry, rawCity) {
      return lookup(seaportsByCountryCity, isoCountry, rawCity);
    },
  };
}

// ────────────────────── Validation & Normalization Helpers ──────────────────────

const EMAIL_EXTRACT_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const ZOD_EMAIL_CHECK = z.string().email();
const ZOD_URL_CHECK = z.string().url();

function extractCleanEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = raw.match(EMAIL_EXTRACT_RE);
  if (!m) return null;
  const candidate = m[0].trim().toLowerCase();
  return ZOD_EMAIL_CHECK.safeParse(candidate).success ? candidate : null;
}

function normalizeCleanWebsiteUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/[,;]+$/, '');
  if (!cleaned || cleaned.includes('@') || cleaned.includes(' ')) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    if (/^(www\.|[a-z0-9-]+\.[a-z]{2,})/i.test(cleaned)) {
      cleaned = `https://${cleaned}`;
    } else {
      return null;
    }
  }
  return ZOD_URL_CHECK.safeParse(cleaned).success ? cleaned : null;
}

function cleanPhoneString(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const withoutEmail = raw.replace(EMAIL_EXTRACT_RE, ' ').replace(/^[TtFf]\.?:\s*/, '').trim();
  const compact = withoutEmail.replace(/\s+/g, ' ').trim();
  const digits = compact.replace(/[^0-9]/g, '');
  if (digits.length < 6 || compact.length < 6) return null;
  return compact;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&#038;/g, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8211;/g, '–')
    .replace(/&#8212;/g, '—')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)));
}

function canonicalCompanyDedupKey(isoCountry: string, legalName: string): string {
  const stopSuffixes =
    /\b(ltd|limited|llc|inc|sa|s a|s a u|s a s|s r l|srl|spa|s p a|gmbh|bv|b v|nv|n v|ab|as|a s|aps|oy|oyj|doo|d o o|dd|d d|plc|co|company|ag|kg|zrt|uab|sarl|sal|llp|pty|sdn|bhd|sp z o o|lda|ltda|sac|tic|ve|anonim|sirketi|sti)\b/g;
  const norm = normalizeAsciiToken(legalName)
    .replace(stopSuffixes, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${isoCountry.toUpperCase()}:${norm || normalizeAsciiToken(legalName)}`;
}

function buildDeterministicAgencyId(isoCountry: string, legalName: string): string {
  const seed = `agency:${isoCountry.toUpperCase()}:${normalizeAsciiToken(legalName)}`;
  return generateDeterministicUuidV7(DETERMINISTIC_UUIDV7_EPOCH_MS, seed);
}

// ────────────────────── FONASBA Official Country PDF Parsers ──────────────────────

interface PdfTextCell {
  x: number;
  str: string;
}

interface PdfTextRow {
  page: number;
  y: number;
  cells: PdfTextCell[];
}

async function extractPdfCoordinateRows(pdfBuffer: Buffer): Promise<PdfTextRow[]> {
  const pdfjsModulePath = pathToFileURL(
    path.resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')
  ).href;
  const pdfjsLib = (await import(pdfjsModulePath)) as {
    getDocument: (src: { data: Uint8Array; useSystemFonts: boolean }) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getTextContent: () => Promise<{
            items: Array<{ str?: string; transform?: number[] }>;
          }>;
        }>;
      }>;
    };
  };

  const doc = await pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    useSystemFonts: true,
  }).promise;

  const allRows: PdfTextRow[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const pageRows: PdfTextRow[] = [];
    for (const item of tc.items) {
      const s = item.str?.trim();
      if (!s || !item.transform) continue;
      const x = Math.round(item.transform[4] ?? 0);
      const y = Math.round(item.transform[5] ?? 0);
      let existing = pageRows.find((r) => Math.abs(r.y - y) <= 3);
      if (!existing) {
        existing = { page: p, y, cells: [] };
        pageRows.push(existing);
      }
      existing.cells.push({ x, str: s });
    }
    pageRows.sort((a, b) => b.y - a.y);
    for (const r of pageRows) {
      r.cells.sort((a, b) => a.x - b.x);
      allRows.push(r);
    }
  }
  return allRows;
}

function addPortCoverageEntry(
  map: Map<
    string,
    {
      unlocode: string;
      services: string[];
      is_branch_office: boolean;
      local_ops_email: string | null;
      local_ops_phone_24_7: string | null;
    }
  >,
  unlocode: string | null,
  isBranch: boolean,
  email: string | null,
  phone: string | null
): void {
  if (!unlocode || !VALID_UNLOCODE_RE.test(unlocode)) return;
  const prev = map.get(unlocode);
  if (!prev) {
    map.set(unlocode, {
      unlocode,
      services: ['PORT_AGENCY'],
      is_branch_office: isBranch,
      local_ops_email: email,
      local_ops_phone_24_7: phone,
    });
  } else {
    prev.local_ops_email = prev.local_ops_email ?? email;
    prev.local_ops_phone_24_7 = prev.local_ops_phone_24_7 ?? phone;
    if (isBranch) prev.is_branch_office = true;
  }
}

async function parseFonasbaTurkiyePdf(
  unlocodes: OfficialUnlocodeDirectory,
  verifiedUtc: string
): Promise<AgencyIngestPayload[]> {
  const sourceUrl = OFFICIAL_FONASBA_COUNTRY_PDFS.TR;
  const buf = await fetchExternalBufferResilient(sourceUrl);
  const rows = await extractPdfCoordinateRows(buf);

  interface TrAccum {
    legalName: string;
    hqCity: string | null;
    website: string | null;
    primaryEmail: string | null;
    primaryPhone: string | null;
    ports: Map<
      string,
      {
        unlocode: string;
        services: string[];
        is_branch_office: boolean;
        local_ops_email: string | null;
        local_ops_phone_24_7: string | null;
      }
    >;
  }

  const grouped = new Map<string, TrAccum>();
  let current: {
    key: string;
    rowEmail: string | null;
    rowPhone: string | null;
    portTokens: string[];
    branchTokens: string[];
  } | null = null;

  for (const r of rows) {
    if (r.y >= 524) continue;
    const hasAwardDate = r.cells.some(
      (c) => c.x >= 340 && c.x <= 395 && /\d{2}[./]\d{2}[./]\d{4}/.test(c.str)
    );
    const namePart = r.cells
      .filter((c) => c.x < 130)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const portPart = r.cells
      .filter((c) => c.x >= 130 && c.x < 225)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const webPart = r.cells
      .filter((c) => c.x >= 225 && c.x < 292)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const hqPart = r.cells
      .filter((c) => c.x >= 292 && c.x < 342)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const phonePart = r.cells
      .filter((c) => c.x >= 515 && c.x < 576)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const emailPart = r.cells
      .filter((c) => c.x >= 576 && c.x < 645)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const branchPart = r.cells
      .filter((c) => c.x >= 645)
      .map((c) => c.str)
      .join(' ')
      .trim();

    if (hasAwardDate && namePart) {
      const dedupKey = canonicalCompanyDedupKey('TR', namePart);
      let entry = grouped.get(dedupKey);
      const email = extractCleanEmail(emailPart);
      const phone = cleanPhoneString(phonePart);
      const web = normalizeCleanWebsiteUrl(webPart);
      if (!entry) {
        entry = {
          legalName: namePart,
          hqCity: hqPart || portPart || null,
          website: web,
          primaryEmail: email,
          primaryPhone: phone,
          ports: new Map(),
        };
        grouped.set(dedupKey, entry);
      } else {
        entry.website = entry.website ?? web;
        entry.primaryEmail = entry.primaryEmail ?? email;
        entry.primaryPhone = entry.primaryPhone ?? phone;
      }

      current = {
        key: dedupKey,
        rowEmail: email,
        rowPhone: phone,
        portTokens: portPart ? [portPart] : [],
        branchTokens: branchPart ? [branchPart] : [],
      };
    } else if (current) {
      const entry = grouped.get(current.key);
      if (entry) {
        if (namePart && !entry.legalName.includes(namePart)) {
          const mergedName = `${entry.legalName} ${namePart}`.replace(/\s+/g, ' ').trim();
          entry.legalName = mergedName;
        }
        const extraEmail = extractCleanEmail(emailPart);
        if (extraEmail) {
          current.rowEmail = current.rowEmail ?? extraEmail;
          entry.primaryEmail = entry.primaryEmail ?? extraEmail;
        }
        if (portPart) current.portTokens.push(portPart);
        if (branchPart) current.branchTokens.push(branchPart);
      }
    }

    if (current) {
      const entry = grouped.get(current.key);
      if (entry) {
        const hqLoc = unlocodes.resolveHqUnlocode('TR', entry.hqCity);
        for (const pTok of current.portTokens) {
          const pLoc = unlocodes.resolveSeaportUnlocode('TR', pTok);
          addPortCoverageEntry(
            entry.ports,
            pLoc,
            Boolean(hqLoc && pLoc && hqLoc !== pLoc),
            current.rowEmail,
            current.rowPhone
          );
        }
        const splitBranches = current.branchTokens
          .join('-')
          .split(/[-,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (const bTok of splitBranches) {
          const bLoc = unlocodes.resolveSeaportUnlocode('TR', bTok);
          addPortCoverageEntry(entry.ports, bLoc, true, null, null);
        }
      }
    }
  }

  const results: AgencyIngestPayload[] = [];
  for (const item of grouped.values()) {
    const hqLoc = unlocodes.resolveHqUnlocode('TR', item.hqCity);
    const hqPort = unlocodes.resolveSeaportUnlocode('TR', item.hqCity);
    addPortCoverageEntry(item.ports, hqPort, false, item.primaryEmail, item.primaryPhone);
    results.push({
      agency_id: buildDeterministicAgencyId('TR', item.legalName),
      legal_name: item.legalName,
      iso_country_code: 'TR',
      headquarters_unlocode: hqLoc,
      imo_company_number: null,
      website_url: item.website,
      ops_email: item.primaryEmail,
      ops_phone_24_7: item.primaryPhone,
      accreditations: ['FONASBA_QUALITY_STANDARD'],
      source_url: sourceUrl,
      verified_at_utc: verifiedUtc,
      port_coverage: Array.from(item.ports.values()),
    });
  }
  return results;
}

async function parseFonasbaCroatiaPdf(
  unlocodes: OfficialUnlocodeDirectory,
  verifiedUtc: string
): Promise<AgencyIngestPayload[]> {
  const sourceUrl = OFFICIAL_FONASBA_COUNTRY_PDFS.HR;
  const buf = await fetchExternalBufferResilient(sourceUrl);
  const rows = await extractPdfCoordinateRows(buf);
  const results: AgencyIngestPayload[] = [];

  for (const r of rows) {
    if (r.y >= 462) continue;
    const company = r.cells
      .filter((c) => c.x < 120)
      .map((c) => c.str)
      .join(' ')
      .trim();
    if (!company || company === 'COMPANY') continue;

    const hqCity = r.cells
      .filter((c) => c.x >= 120 && c.x < 168)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const phone = cleanPhoneString(
      r.cells
        .filter((c) => c.x >= 325 && c.x < 378)
        .map((c) => c.str)
        .join(' ')
    );
    const email = extractCleanEmail(
      r.cells
        .filter((c) => c.x >= 378 && c.x < 458)
        .map((c) => c.str)
        .join(' ')
    );

    const nearbyBranchText = rows
      .filter((other) => Math.abs(other.y - r.y) <= 8)
      .flatMap((other) => other.cells.filter((c) => c.x >= 458).map((c) => c.str))
      .join(', ');

    const hqLoc = unlocodes.resolveHqUnlocode('HR', hqCity);
    const hqSea = unlocodes.resolveSeaportUnlocode('HR', hqCity);
    const ports = new Map<
      string,
      {
        unlocode: string;
        services: string[];
        is_branch_office: boolean;
        local_ops_email: string | null;
        local_ops_phone_24_7: string | null;
      }
    >();
    addPortCoverageEntry(ports, hqSea, false, email, phone);

    for (const bCity of nearbyBranchText.split(/[,;/]+/)) {
      const bSea = unlocodes.resolveSeaportUnlocode('HR', bCity.trim());
      if (bSea && bSea !== hqSea) {
        addPortCoverageEntry(ports, bSea, true, null, null);
      }
    }

    results.push({
      agency_id: buildDeterministicAgencyId('HR', company),
      legal_name: company,
      iso_country_code: 'HR',
      headquarters_unlocode: hqLoc,
      imo_company_number: null,
      website_url: null,
      ops_email: email,
      ops_phone_24_7: phone,
      accreditations: ['FONASBA_QUALITY_STANDARD'],
      source_url: sourceUrl,
      verified_at_utc: verifiedUtc,
      port_coverage: Array.from(ports.values()),
    });
  }
  return results;
}

async function parseFonasbaGreecePdf(
  unlocodes: OfficialUnlocodeDirectory,
  verifiedUtc: string
): Promise<AgencyIngestPayload[]> {
  const sourceUrl = OFFICIAL_FONASBA_COUNTRY_PDFS.GR;
  const buf = await fetchExternalBufferResilient(sourceUrl);
  const rows = await extractPdfCoordinateRows(buf);

  interface GrEntry {
    company: string;
    hqCity: string;
    website: string | null;
    phone: string | null;
    email: string | null;
    branches: string[];
  }

  const entries: GrEntry[] = [];
  let current: GrEntry | null = null;

  for (const r of rows) {
    if (r.y >= 482) continue;
    const company = r.cells
      .filter((c) => c.x < 180)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const hqRaw = r.cells
      .filter((c) => c.x >= 180 && c.x < 222)
      .map((c) => c.str)
      .join(' ')
      .replace(/\d{2}\/\d{2}\/\d{4}/g, '')
      .trim();
    const addr1Raw = r.cells
      .filter((c) => c.x >= 250 && c.x < 342)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const phoneRaw = r.cells
      .filter((c) => c.x >= 400 && c.x < 458)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const emailRaw = r.cells
      .filter((c) => c.x >= 458 && c.x < 548)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const branchRaw = r.cells
      .filter((c) => c.x >= 548 && c.x < 605)
      .map((c) => c.str)
      .join(' ')
      .trim();

    if (company) {
      current = {
        company,
        hqCity: hqRaw,
        website: normalizeCleanWebsiteUrl(addr1Raw),
        phone: cleanPhoneString(phoneRaw),
        email: extractCleanEmail(emailRaw),
        branches: branchRaw ? [branchRaw] : [],
      };
      entries.push(current);
    } else if (current && branchRaw) {
      current.branches.push(branchRaw);
    }
  }

  return entries.map((e) => {
    const hqLoc = unlocodes.resolveHqUnlocode('GR', e.hqCity);
    const hqSea = unlocodes.resolveSeaportUnlocode('GR', e.hqCity);
    const ports = new Map<
      string,
      {
        unlocode: string;
        services: string[];
        is_branch_office: boolean;
        local_ops_email: string | null;
        local_ops_phone_24_7: string | null;
      }
    >();
    addPortCoverageEntry(ports, hqSea, false, e.email, e.phone);
    for (const bLine of e.branches) {
      for (const tok of bLine.split(/[,;/]+/)) {
        const bSea = unlocodes.resolveSeaportUnlocode('GR', tok.trim());
        if (bSea && bSea !== hqSea) {
          addPortCoverageEntry(ports, bSea, true, null, null);
        }
      }
    }
    return {
      agency_id: buildDeterministicAgencyId('GR', e.company),
      legal_name: e.company,
      iso_country_code: 'GR',
      headquarters_unlocode: hqLoc,
      imo_company_number: null,
      website_url: e.website,
      ops_email: e.email,
      ops_phone_24_7: e.phone,
      accreditations: ['FONASBA_QUALITY_STANDARD'],
      source_url: sourceUrl,
      verified_at_utc: verifiedUtc,
      port_coverage: Array.from(ports.values()),
    };
  });
}

async function parseFonasbaGbIrelandPdf(
  unlocodes: OfficialUnlocodeDirectory,
  verifiedUtc: string
): Promise<AgencyIngestPayload[]> {
  const sourceUrl = OFFICIAL_FONASBA_COUNTRY_PDFS.GB;
  const buf = await fetchExternalBufferResilient(sourceUrl);
  const rows = await extractPdfCoordinateRows(buf);

  interface GbEntry {
    company: string;
    isoCountry: 'GB' | 'IE' | 'GG';
    hqCity: string;
    phone: string | null;
    email: string | null;
    branches: string[];
  }

  const entries: GbEntry[] = [];
  let current: GbEntry | null = null;

  for (const r of rows) {
    if (r.page === 1 && r.y >= 760) continue;
    const company = r.cells
      .filter((c) => c.x < 165)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const city = r.cells
      .filter((c) => c.x >= 505 && c.x < 600)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const countyOrCountry = r.cells
      .filter((c) => c.x >= 600 && c.x < 668)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const phoneAndMaybeEmail = r.cells
      .filter((c) => c.x >= 800 && c.x < 1000)
      .map((c) => c.str)
      .join(' ')
      .trim();
    const branchText = r.cells
      .filter((c) => c.x >= 1000)
      .map((c) => c.str)
      .join(' ')
      .trim();

    if (company && !company.startsWith('FONASBA')) {
      const isoCountry: 'GB' | 'IE' | 'GG' = /ireland/i.test(countyOrCountry)
        ? 'IE'
        : /guernsey/i.test(city)
          ? 'GG'
          : 'GB';
      const hqCity =
        isoCountry === 'GG'
          ? r.cells
              .filter((c) => c.x >= 270 && c.x < 395)
              .map((c) => c.str)
              .join(' ')
              .trim() || city
          : city;
      current = {
        company,
        isoCountry,
        hqCity,
        phone: cleanPhoneString(phoneAndMaybeEmail),
        email: extractCleanEmail(phoneAndMaybeEmail),
        branches: branchText ? [branchText] : [],
      };
      entries.push(current);
    } else if (current && branchText) {
      current.branches.push(branchText);
    }
  }

  return entries.map((e) => {
    const hqLoc = unlocodes.resolveHqUnlocode(e.isoCountry, e.hqCity);
    const hqSea = unlocodes.resolveSeaportUnlocode(e.isoCountry, e.hqCity);
    const ports = new Map<
      string,
      {
        unlocode: string;
        services: string[];
        is_branch_office: boolean;
        local_ops_email: string | null;
        local_ops_phone_24_7: string | null;
      }
    >();
    addPortCoverageEntry(ports, hqSea, false, e.email, e.phone);
    for (const bLine of e.branches) {
      for (const tok of bLine.split(/[.,;/]+/)) {
        const cleanTok = tok.trim();
        if (!cleanTok) continue;
        const bSea = unlocodes.resolveSeaportUnlocode(e.isoCountry, cleanTok);
        if (bSea && bSea !== hqSea) {
          addPortCoverageEntry(ports, bSea, true, null, null);
        }
      }
    }
    return {
      agency_id: buildDeterministicAgencyId(e.isoCountry, e.company),
      legal_name: e.company,
      iso_country_code: e.isoCountry,
      headquarters_unlocode: hqLoc,
      imo_company_number: null,
      website_url: null,
      ops_email: e.email,
      ops_phone_24_7: e.phone,
      accreditations: ['FONASBA_QUALITY_STANDARD'],
      source_url: sourceUrl,
      verified_at_utc: verifiedUtc,
      port_coverage: Array.from(ports.values()),
    };
  });
}

// ────────────────────── FONASBA Global HTML Directory Harvester ──────────────────────

const FONASBA_HEADING_TO_ISO2: Readonly<Record<string, string>> = {
  ALGERIA: 'DZ',
  ARGENTINA: 'AR',
  AUSTRALIA: 'AU',
  BELGIUM: 'BE',
  BRAZIL: 'BR',
  BULGARIA: 'BG',
  CHILE: 'CL',
  'COSTA RICA': 'CR',
  CROATIA: 'HR',
  CURACAO: 'CW',
  'CURAÇAO': 'CW',
  CYPRUS: 'CY',
  'DENMARK (INCLUDING THE FAROE ISLANDS)': 'DK',
  'THE FAROE ISLANDS': 'FO',
  'DOMINICAN REPUBLIC': 'DO',
  DUBAI: 'AE',
  EGYPT: 'EG',
  ESTONIA: 'EE',
  FINLAND: 'FI',
  FRANCE: 'FR',
  GERMANY: 'DE',
  'GREAT BRITAIN': 'GB',
  GREECE: 'GR',
  HUNGARY: 'HU',
  INDIA: 'IN',
  ISRAEL: 'IL',
  ITALY: 'IT',
  JAPAN: 'JP',
  JORDAN: 'JO',
  KENYA: 'KE',
  LEBANON: 'LB',
  LITHUANIA: 'LT',
  MALAYSIA: 'MY',
  MALTA: 'MT',
  MAURITANIA: 'MR',
  MEXICO: 'MX',
  MOROCCO: 'MA',
  MOZAMBIQUE: 'MZ',
  'NORTH MACEDONIA': 'MK',
  'THE NETHERLANDS': 'NL',
  PERU: 'PE',
  POLAND: 'PL',
  PORTUGAL: 'PT',
  ROMANIA: 'RO',
  RUSSIA: 'RU',
  SLOVENIA: 'SI',
  SPAIN: 'ES',
  SWEDEN: 'SE',
  TUNISIA: 'TN',
  TURKIYE: 'TR',
  'TÜRKIYE': 'TR',
  'UNITED STATES OF AMERICA': 'US',
  URUGUAY: 'UY',
  VENEZUELA: 'VE',
};

function splitCompanyAndTrailingCity(
  isoCountry: string,
  rawLine: string,
  unlocodes: OfficialUnlocodeDirectory
): { companyName: string; hqUnlocode: string | null; seaportUnlocode: string | null } {
  const trimmed = rawLine.trim();

  // Case 1: Explicit dash separator ("IAN TAYLOR CHILE S.A. – Valparaíso", "AGTT- Casablanca")
  const dashMatch = trimmed.match(/^(.+?)(?:\s+[–—-]\s+|\s*-\s+)([A-Za-zÀ-ÿ\s.]{3,32})$/);
  if (dashMatch) {
    const candidateCompany = dashMatch[1].trim();
    const candidateCity = dashMatch[2].trim();
    const hq = unlocodes.resolveHqUnlocode(isoCountry, candidateCity);
    const sea = unlocodes.resolveSeaportUnlocode(isoCountry, candidateCity);
    if (hq || sea) {
      return { companyName: candidateCompany, hqUnlocode: hq, seaportUnlocode: sea };
    }
  }

  // Case 2: Comma city suffix ("IAN TAYLOR PERU, CALLAO", "Plimsoll Zrt, Budapest")
  const commaIdx = trimmed.lastIndexOf(',');
  if (commaIdx > 3) {
    const left = trimmed.slice(0, commaIdx).trim();
    const right = trimmed.slice(commaIdx + 1).trim();
    if (!/^(inc|llc|ltd|s\.?a\.?|l\.?d\.?a\.?|a\.?b\.?)(\.|\s|$)/i.test(right)) {
      const hq = unlocodes.resolveHqUnlocode(isoCountry, right);
      const sea = unlocodes.resolveSeaportUnlocode(isoCountry, right);
      if (hq || sea) {
        return { companyName: left, hqUnlocode: hq, seaportUnlocode: sea };
      }
    }
  }

  // Case 3: Trailing city token after corporate suffix ("Euro Nordic Logistics B.V. Rotterdam", "Transagent d.o.o. Koper")
  const words = trimmed.split(/\s+/);
  if (words.length >= 3) {
    for (const tailLen of [2, 1]) {
      if (words.length <= tailLen + 1) continue;
      const tailCity = words.slice(words.length - tailLen).join(' ');
      const headName = words.slice(0, words.length - tailLen).join(' ');
      if (/^(s\.?a\.?|ltd\.?|b\.?v\.?|n\.?v\.?|ab|as|inc\.?|srl|gmbh|spa)$/i.test(tailCity)) {
        continue;
      }
      const hq = unlocodes.resolveHqUnlocode(isoCountry, tailCity);
      const sea = unlocodes.resolveSeaportUnlocode(isoCountry, tailCity);
      if (hq || sea) {
        return { companyName: headName, hqUnlocode: hq, seaportUnlocode: sea };
      }
    }
  }

  return { companyName: trimmed, hqUnlocode: null, seaportUnlocode: null };
}

async function parseFonasbaGlobalHtmlDirectory(
  unlocodes: OfficialUnlocodeDirectory,
  verifiedUtc: string,
  countriesHandledByFullPdf: ReadonlySet<string>
): Promise<AgencyIngestPayload[]> {
  const htmlBuf = await fetchExternalBufferResilient(OFFICIAL_FONASBA_DIRECTORY_URL);
  const html = htmlBuf.toString('utf8');

  const sectionRegex =
    /<(h1|h2|h4)[^>]*>([\s\S]*?)<\/\1>([\s\S]*?)(?=<(?:h1|h2|h4)[^>]*>|<footer|<\/article|<div class="sharedaddy|$)/gi;

  const grouped = new Map<string, AgencyIngestPayload>();
  let match: RegExpExecArray | null;

  while ((match = sectionRegex.exec(html)) !== null) {
    const rawHeading = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
    const isoCountry = FONASBA_HEADING_TO_ISO2[rawHeading];
    if (!isoCountry || countriesHandledByFullPdf.has(isoCountry)) {
      continue;
    }

    const sectionBody = match[3];
    const lines = sectionBody
      .replace(/<a[^>]*>[\s\S]*?<\/a>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((s) => decodeHtmlEntities(s).replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    for (const line of lines) {
      if (
        line.length < 3 ||
        /^(\.|,|;|-|–)$/.test(line) ||
        /click here|download full|more details|quality standard|disclaimer/i.test(line)
      ) {
        continue;
      }

      const { companyName, hqUnlocode, seaportUnlocode } = splitCompanyAndTrailingCity(
        isoCountry,
        line,
        unlocodes
      );
      if (!companyName || companyName.length < 2) continue;

      const dedupKey = canonicalCompanyDedupKey(isoCountry, companyName);
      const existing = grouped.get(dedupKey);

      if (!existing) {
        const cov: NonNullable<AgencyIngestPayload['port_coverage']> = [];
        if (seaportUnlocode) {
          cov.push({
            unlocode: seaportUnlocode,
            services: ['PORT_AGENCY'],
            is_branch_office: false,
            local_ops_email: null,
            local_ops_phone_24_7: null,
          });
        }
        grouped.set(dedupKey, {
          agency_id: buildDeterministicAgencyId(isoCountry, companyName),
          legal_name: companyName,
          iso_country_code: isoCountry,
          headquarters_unlocode: hqUnlocode,
          imo_company_number: null,
          website_url: null,
          ops_email: null,
          ops_phone_24_7: null,
          accreditations: ['FONASBA_QUALITY_STANDARD'],
          source_url: OFFICIAL_FONASBA_DIRECTORY_URL,
          verified_at_utc: verifiedUtc,
          port_coverage: cov,
        });
      } else {
        existing.headquarters_unlocode = existing.headquarters_unlocode ?? hqUnlocode;
        if (
          seaportUnlocode &&
          !existing.port_coverage?.some((p) => p.unlocode === seaportUnlocode)
        ) {
          existing.port_coverage = [
            ...(existing.port_coverage ?? []),
            {
              unlocode: seaportUnlocode,
              services: ['PORT_AGENCY'],
              is_branch_office: true,
              local_ops_email: null,
              local_ops_phone_24_7: null,
            },
          ];
        }
      }
    }
  }

  return Array.from(grouped.values());
}

// ────────────────────── GLEIF ISO 17442 Official Registry Harvester ──────────────────────

interface GleifLeiRecord {
  id?: string;
  attributes?: {
    lei?: string;
    entity?: {
      legalName?: { name?: string };
      otherNames?: Array<{ name?: string }>;
      legalAddress?: { city?: string | null; country?: string | null };
      headquartersAddress?: { city?: string | null; country?: string | null };
      status?: string;
    };
    registration?: {
      status?: string;
      lastUpdateDate?: string;
    };
  };
}

async function harvestGleifIso17442Agencies(
  unlocodes: OfficialUnlocodeDirectory,
  fallbackVerifiedUtc: string
): Promise<AgencyIngestPayload[]> {
  const seenLei = new Set<string>();
  const results: AgencyIngestPayload[] = [];

  for (const term of OFFICIAL_GLEIF_SEARCH_TERMS) {
    const apiUrl = `https://api.gleif.org/api/v1/lei-records?page%5Bsize%5D=50&filter%5Bentity.legalName%5D=${encodeURIComponent(
      term
    )}`;
    const buf = await fetchExternalBufferResilient(apiUrl);
    const parsed = JSON.parse(buf.toString('utf8')) as { data?: GleifLeiRecord[] };
    const items = Array.isArray(parsed.data) ? parsed.data : [];

    for (const rec of items) {
      const lei = rec.attributes?.lei ?? rec.id ?? '';
      if (!/^[A-Z0-9]{20}$/.test(lei) || seenLei.has(lei)) continue;

      const regStatus = rec.attributes?.registration?.status ?? '';
      const entStatus = rec.attributes?.entity?.status ?? '';
      if (regStatus !== 'ISSUED' || entStatus !== 'ACTIVE') continue;

      const legalName = rec.attributes?.entity?.legalName?.name?.trim() ?? '';
      if (!legalName) continue;

      // Exclude non-maritime divisions
      const otherJoined = (rec.attributes?.entity?.otherNames ?? [])
        .map((o) => o.name ?? '')
        .join(' ');
      if (/nutrimart|pharma|textile|food/i.test(otherJoined)) continue;

      const isoCountry = (
        rec.attributes?.entity?.headquartersAddress?.country ??
        rec.attributes?.entity?.legalAddress?.country ??
        ''
      )
        .trim()
        .toUpperCase();
      if (!/^[A-Z]{2}$/.test(isoCountry)) continue;

      seenLei.add(lei);

      const hqCity =
        rec.attributes?.entity?.headquartersAddress?.city ??
        rec.attributes?.entity?.legalAddress?.city ??
        null;
      const legalCity = rec.attributes?.entity?.legalAddress?.city ?? null;

      const hqLoc =
        unlocodes.resolveHqUnlocode(isoCountry, hqCity) ??
        unlocodes.resolveHqUnlocode(isoCountry, legalCity);
      const seaLoc =
        unlocodes.resolveSeaportUnlocode(isoCountry, hqCity) ??
        unlocodes.resolveSeaportUnlocode(isoCountry, legalCity);

      const lastUpdate = rec.attributes?.registration?.lastUpdateDate;
      const verifiedUtc =
        lastUpdate && Number.isFinite(Date.parse(lastUpdate)) ? lastUpdate : fallbackVerifiedUtc;

      results.push({
        agency_id: buildDeterministicAgencyId(isoCountry, legalName),
        legal_name: legalName,
        iso_country_code: isoCountry,
        headquarters_unlocode: hqLoc,
        imo_company_number: null,
        website_url: null,
        ops_email: null,
        ops_phone_24_7: null,
        accreditations: [],
        source_url: `https://api.gleif.org/api/v1/lei-records/${lei}`,
        verified_at_utc: verifiedUtc,
        port_coverage: seaLoc
          ? [
              {
                unlocode: seaLoc,
                services: ['PORT_AGENCY'],
                is_branch_office: false,
                local_ops_email: null,
                local_ops_phone_24_7: null,
              },
            ]
          : [],
      });
    }
  }

  return results;
}

/**
 * Harvests, deduplicates, JCS-seals, and ingests verified global maritime ship agencies from
 * official international directories (FONASBA Quality Standard global directory + national FQS
 * records + GLEIF ISO 17442 global legal entity registry).
 */
export async function harvestAndIngestOfficialGlobalAgencies(params: {
  daemonOrigin?: string;
  dlqFile?: string;
} = {}): Promise<{
  sourcesHarvested: number;
  candidatesCollected: number;
  acceptedCount: number;
  rejectedCount: number;
}> {
  const dlqFile =
    params.dlqFile ?? path.join(process.cwd(), 'data', 'dead_letter', 'agencies_ingest_dlq.jsonl');
  const unlocodes = loadOfficialUnlocodeDirectory();
  const verifiedUtc = new Date().toISOString();

  // 1. Parse complete national FONASBA FQS contact tables sequentially (avoids WAF burst rate-limiting)
  const trPdf = await parseFonasbaTurkiyePdf(unlocodes, verifiedUtc);
  const hrPdf = await parseFonasbaCroatiaPdf(unlocodes, verifiedUtc);
  const grPdf = await parseFonasbaGreecePdf(unlocodes, verifiedUtc);
  const gbPdf = await parseFonasbaGbIrelandPdf(unlocodes, verifiedUtc);

  // TR, HR, GR PDFs contain 100% of their country's FQS roster with full contact details;
  // GB HTML has additional UK FQS companies beyond the 2-page ICS PDF, so we merge GB!
  const htmlDirectoryRecords = await parseFonasbaGlobalHtmlDirectory(
    unlocodes,
    verifiedUtc,
    new Set(['TR', 'HR', 'GR'])
  );

  // 2. Harvest GLEIF ISO 17442 active global shipping/maritime/port agencies
  const gleifRecords = await harvestGleifIso17442Agencies(unlocodes, verifiedUtc);

  // 3. Merge & deduplicate strictly by (iso_country_code, canonicalCompanyDedupKey),
  //    giving priority to richer PDF contact records over summary rows.
  const mergedByKey = new Map<string, AgencyIngestPayload>();
  const orderedSources = [...trPdf, ...hrPdf, ...grPdf, ...gbPdf, ...htmlDirectoryRecords, ...gleifRecords];

  for (const candidate of orderedSources) {
    const key = canonicalCompanyDedupKey(candidate.iso_country_code, candidate.legal_name);
    const existing = mergedByKey.get(key);
    if (!existing) {
      mergedByKey.set(key, candidate);
      continue;
    }

    existing.headquarters_unlocode =
      existing.headquarters_unlocode ?? candidate.headquarters_unlocode ?? null;
    existing.website_url = existing.website_url ?? candidate.website_url ?? null;
    existing.ops_email = existing.ops_email ?? candidate.ops_email ?? null;
    existing.ops_phone_24_7 = existing.ops_phone_24_7 ?? candidate.ops_phone_24_7 ?? null;

    const accSet = new Set([
      ...(existing.accreditations ?? []),
      ...(candidate.accreditations ?? []),
    ]);
    existing.accreditations = Array.from(accSet);

    const covMap = new Map(
      (existing.port_coverage ?? []).map((c) => [c.unlocode, c])
    );
    for (const c of candidate.port_coverage ?? []) {
      if (!covMap.has(c.unlocode)) {
        covMap.set(c.unlocode, c);
      }
    }
    existing.port_coverage = Array.from(covMap.values());
  }

  // Also ensure unique deterministic agency_id across merged set
  const uniqueById = new Map<string, AgencyIngestPayload>();
  for (const item of mergedByKey.values()) {
    const id = item.agency_id ?? buildDeterministicAgencyId(item.iso_country_code, item.legal_name);
    uniqueById.set(id, { ...item, agency_id: id });
  }

  const validBatch: AgencyIngestPayload[] = [];
  let rejectedCount = 0;

  for (const candidate of uniqueById.values()) {
    const check = IncomingAgencyCandidateSchema.safeParse(candidate);
    if (!check.success) {
      rejectedCount++;
      appendDeadLetter(
        dlqFile,
        candidate.source_url,
        'ZOD_SCHEMA_REJECTED',
        check.error.message,
        candidate
      );
      continue;
    }

    const d = check.data;
    const finalVerifiedUtc = d.verified_at_utc ?? verifiedUtc;
    sealJcsProvenanceEnvelope({
      source_url: d.source_url,
      verified_at_utc: finalVerifiedUtc,
      payload: d as unknown as Record<string, unknown>,
    });

    validBatch.push({
      ...d,
      verified_at_utc: finalVerifiedUtc,
    });
  }

  let acceptedCount = 0;
  const CHUNK_SIZE = 100;
  for (let offset = 0; offset < validBatch.length; offset += CHUNK_SIZE) {
    const slice = validBatch.slice(offset, offset + CHUNK_SIZE);
    const report = await ingestGlobalAgenciesBatch(slice, {
      daemonOrigin: params.daemonOrigin,
    });
    acceptedCount += report.accepted_count;
    rejectedCount += report.rejected_count;
  }

  return {
    sourcesHarvested: 1 + Object.keys(OFFICIAL_FONASBA_COUNTRY_PDFS).length + OFFICIAL_GLEIF_SEARCH_TERMS.length,
    candidatesCollected: uniqueById.size,
    acceptedCount,
    rejectedCount,
  };
}

export async function runGlobalAgencyIngestionPipeline(params: {
  feeds: readonly RegistryDirectoryFeed[];
  daemonOrigin?: string;
  etagCacheFile?: string;
  dlqFile?: string;
}): Promise<{
  feedsChecked: number;
  notModifiedCount: number;
  acceptedCount: number;
  rejectedCount: number;
}> {
  const etagFile =
    params.etagCacheFile ?? path.join(process.cwd(), 'data', 'etag_cache', 'agency_feeds.json');
  const dlqFile =
    params.dlqFile ?? path.join(process.cwd(), 'data', 'dead_letter', 'agencies_ingest_dlq.jsonl');
  const etagMap = loadEtagCache(etagFile);

  let notModifiedCount = 0;
  let acceptedCount = 0;
  let rejectedCount = 0;

  for (const rawFeed of params.feeds) {
    const feed = RegistryDirectoryFeedSchema.parse(rawFeed);
    const prevEtag = etagMap[feed.feed_url]?.etag;

    let bodyText = '';
    let nextEtag: string | null = null;

    if (feed.render_mode === 'http2_json') {
      try {
        const res = await fetchWithHttp2AndBackoff(feed.feed_url, { etag: prevEtag });
        if (res.status === 304) {
          notModifiedCount++;
          etagMap[feed.feed_url] = {
            etag: res.etag ?? prevEtag,
            lastCheckedUtc: new Date().toISOString(),
          };
          continue;
        }
        bodyText = res.bodyText;
        nextEtag = res.etag;
      } catch {
        try {
          const buf = await fetchExternalBufferResilient(feed.feed_url);
          bodyText = buf.toString('utf8');
        } catch {
          bodyText = await extractJsonViaHeadlessChromium(feed.feed_url, feed.selector_json_script);
        }
      }
    } else {
      bodyText = await extractJsonViaHeadlessChromium(feed.feed_url, feed.selector_json_script);
    }

    const parsedJson = JSON.parse(bodyText) as unknown;
    const rawItems: unknown[] = Array.isArray(parsedJson)
      ? parsedJson
      : Array.isArray((parsedJson as Record<string, unknown>)?.agencies)
        ? ((parsedJson as Record<string, unknown>).agencies as unknown[])
        : [parsedJson];

    const validBatch: AgencyIngestPayload[] = [];
    const nowUtc = new Date().toISOString();

    for (const candidate of rawItems) {
      const check = IncomingAgencyCandidateSchema.safeParse(candidate);
      if (!check.success) {
        rejectedCount++;
        appendDeadLetter(
          dlqFile,
          feed.feed_url,
          'ZOD_SCHEMA_REJECTED',
          check.error.message,
          candidate
        );
        continue;
      }

      const d = check.data;
      const verifiedUtc = d.verified_at_utc ?? nowUtc;
      const deterministicId =
        d.agency_id ?? buildDeterministicAgencyId(d.iso_country_code, d.legal_name);
      const normalizedPayload = {
        ...d,
        agency_id: deterministicId,
        verified_at_utc: verifiedUtc,
      };

      sealJcsProvenanceEnvelope({
        source_url: d.source_url,
        verified_at_utc: verifiedUtc,
        payload: normalizedPayload as unknown as Record<string, unknown>,
      });

      validBatch.push(normalizedPayload);
    }

    if (validBatch.length > 0) {
      const CHUNK_SIZE = 100;
      for (let offset = 0; offset < validBatch.length; offset += CHUNK_SIZE) {
        const report = await ingestGlobalAgenciesBatch(
          validBatch.slice(offset, offset + CHUNK_SIZE),
          { daemonOrigin: params.daemonOrigin }
        );
        acceptedCount += report.accepted_count;
        rejectedCount += report.rejected_count;
      }
    }

    etagMap[feed.feed_url] = {
      etag: nextEtag ?? prevEtag,
      lastCheckedUtc: nowUtc,
    };
  }

  saveEtagCache(etagFile, etagMap);
  return {
    feedsChecked: params.feeds.length,
    notModifiedCount,
    acceptedCount,
    rejectedCount,
  };
}

// Direct CLI entrypoint:
//   `npx tsx scripts/ingest-global-agencies.ts --harvest-official`
//   `npx tsx scripts/ingest-global-agencies.ts --feed=https://...`
const cliInvoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
const selfPath = path.resolve(fileURLToPath(import.meta.url));

if (cliInvoked === selfPath) {
  const harvestOfficial = process.argv.includes('--harvest-official');
  const daemonArg = process.argv.find((a) => a.startsWith('--daemon='));
  const daemonOrigin = daemonArg ? daemonArg.slice('--daemon='.length) : undefined;

  const feedArgs = process.argv
    .filter((a) => a.startsWith('--feed='))
    .map((a, idx) => ({
      registry_id: `cli-feed-${idx + 1}`,
      feed_url: a.slice('--feed='.length),
      render_mode: 'http2_json' as const,
    }));

  if (!harvestOfficial && feedArgs.length === 0) {
    console.log(
      '[CAELUS INGEST] Strict Air-Gap / Zero-Synthetic active: Pass --harvest-official or --feed=<url>; 0 records written.'
    );
    process.exit(0);
  }

  (async () => {
    if (harvestOfficial) {
      const officialSummary = await harvestAndIngestOfficialGlobalAgencies({ daemonOrigin });
      console.log('[CAELUS OFFICIAL GLOBAL INGEST COMPLETE]', JSON.stringify(officialSummary, null, 2));
    }
    if (feedArgs.length > 0) {
      const feedSummary = await runGlobalAgencyIngestionPipeline({
        feeds: feedArgs,
        daemonOrigin,
      });
      console.log('[CAELUS FEED INGEST COMPLETE]', JSON.stringify(feedSummary, null, 2));
    }
  })().catch((err) => {
    console.error('[CAELUS INGEST FAILED]', err);
    process.exit(1);
  });
}
